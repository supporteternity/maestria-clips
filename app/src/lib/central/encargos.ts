// Trabajador de encargos (B5, V2-FR-052): lo que otra persona pide desde el central («Aprobar y publicar», «crear
// versiones») lo ejecuta la app de quien debe hacerlo, con su archivo y su clave, cuando está abierta. El central nunca
// publica. `tomar_encargos()` (A4) marca en_curso y devuelve los pendientes de la persona del JWT. Uno a la vez.
import type Database from "better-sqlite3";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { ErrorApiLocal } from "../api";
import { ahoraIso } from "../fechas";
import { registrarActividad, registrarError } from "../registro";
import { prepararPublicacion, exigirSeguidoresTrial, avisosLimites, publicar, exigirPublicarEncargo, publicacionesDelEquipo, type PublicacionDeCuenta } from "../publicaciones";
import { esArchivoDeDrive } from "../drive";
import { leerBruto, leerClip, listarBrutos, listarClips, rutaEnDatos, relativaADatos, urlHttpValida, esCarpetaDeDrive, type ClipPublico } from "../brutos";
import { colaDeLaApp } from "../trabajos";
import { carpetaTrabajo, ejecutarMotor } from "../motores";
import { nuevoId } from "../ulid";
import { opcionesDeVersiones, origenDelGancho } from "../versiones-opciones";
import { editarConEstilo } from "../editar-con-estilo";
import type { Cola } from "../cola";
import { crearClienteCentral } from "./cliente";
import { personaDelToken } from "./clientes";
import type { EncargoCentral } from "./tipos";

type Resultado = { estado: "hecho" | "fallido"; resultado: Record<string, unknown> };

const fallido = (motivo: string, codigo?: string): Resultado => ({ estado: "fallido", resultado: codigo ? { motivo, codigo } : { motivo } });

const MIN = 60_000;
/** Lo que se deja de margen al reprogramar (lo que tarda en prepararse y enviarse). */
const MARGEN_REPROGRAMAR = 2 * MIN;
/** FR-031: el mínimo entre subidas a la misma cuenta; al reprogramar, el hueco es de 31 a 45 min como en el central. */
const MINUTOS_ENTRE_SUBIDAS = 30;

/**
 * Las subidas de la cuenta que mira la regla de 30 minutos: las de este equipo publicadas o pendientes (publicada_en o,
 * si no, creado_en), los fijados enviados (P4-3) y las que el central sabe de otros equipos (`externas`, las mismas que
 * usa comprobarReglas).
 */
function subidasDeCuenta(db: Database.Database, cuentaId: string, externas: PublicacionDeCuenta[]): number[] {
  const locales = db
    .prepare(
      `SELECT COALESCE(publicada_en, creado_en) AS cuando FROM publicacion WHERE cuenta_social_id = ? AND estado IN ('pendiente','publicada') AND eliminado_en IS NULL
       UNION ALL
       SELECT COALESCE(publicada_en, actualizado_en) FROM fijado WHERE cuenta_social_id = ? AND estado IN ('en_zernio','dudoso','publicada') AND eliminado_en IS NULL`,
    )
    .all(cuentaId, cuentaId) as { cuando: string }[];
  return [...locales.map((f) => f.cuando), ...externas.map((e) => e.publicada_en)].map((c) => Date.parse(c)).filter(Number.isFinite);
}

const chocaCon = (momentos: number[], t: number) => momentos.some((m) => Math.abs(t - m) < MINUTOS_ENTRE_SUBIDAS * MIN);

/**
 * Primera hora libre de la cuenta a partir de max(desde, ahora + 2 min) (redondeada al minuto): si choca (< 30 min) con
 * una subida (subidasDeCuenta), esa subida + 31–45 min al azar, hasta que no choque.
 */
export function horaLibreParaEncargo(
  db: Database.Database,
  cuentaId: string,
  ahora: Date = new Date(),
  azar: () => number = Math.random,
  opciones: { desde?: Date; externas?: PublicacionDeCuenta[] } = {},
): Date {
  const momentos = subidasDeCuenta(db, cuentaId, opciones.externas ?? []);
  const alMinuto = (t: number) => Math.ceil(t / MIN) * MIN;
  let t = alMinuto(Math.max(ahora.getTime() + MARGEN_REPROGRAMAR, opciones.desde?.getTime() ?? 0));
  for (let i = 0; i <= momentos.length; i++) {
    const choca = momentos.filter((m) => Math.abs(t - m) < MINUTOS_ENTRE_SUBIDAS * MIN);
    if (!choca.length) break;
    t = alMinuto(Math.max(...choca) + (31 + azar() * 14) * MIN);
  }
  return new Date(t);
}

/** Cuándo subir algo ahora a la cuenta (P4-3, fijados): null = ya (no choca con nada); si no, la primera hora libre. */
export function horaParaSubir(db: Database.Database, cuentaId: string, externas: PublicacionDeCuenta[], ahora: Date = new Date()): Date | null {
  if (!chocaCon(subidasDeCuenta(db, cuentaId, externas), ahora.getTime())) return null;
  return horaLibreParaEncargo(db, cuentaId, ahora, Math.random, { externas });
}

/** Publicar: las mismas dos fases que la app (vista previa y confirmar), con las reglas FR-031 en las dos. */
async function publicarEncargo(db: Database.Database, e: EncargoCentral): Promise<Resultado> {
  const d = e.datos ?? {};
  // R5 (T6): el admin de clippers y el usuario nunca publican; se para antes de llegar a Zernio.
  exigirPublicarEncargo(db, e.ejecuta, e.cliente_id);
  const version_id = typeof d.version_id === "string" ? d.version_id : "";
  const existe = db.prepare("SELECT 1 FROM version WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(version_id, e.cliente_id);
  let traida: Record<string, unknown> | null = null;
  if (!existe) {
    // 3.2: cuenta compartida de otro clipper; la versión está en su equipo y llega por el enlace de Drive del envío.
    const enlace = urlHttpValida(d.enlace_drive);
    if (!version_id || !enlace) return fallido("Esta versión no está en este equipo.", "version_no_esta");
    const r = await traerVersionDeDrive(db, e, version_id, enlace);
    if (!("traida" in r)) return r;
    traida = r.traida;
  }
  // «Aprobar y publicar» escalona las horas; si la app estaba cerrada y la hora ya pasó (o falta menos de 1 min), o si la
  // hora (pedida o «ya») choca con la regla de 30 min (P4-1, también con lo de otros equipos en el central), se
  // reprograma a la primera hora libre de la cuenta en vez de fallar. Una fecha mal escrita falla como siempre.
  let programada_para = d.programada_para;
  let reprogramada: { antes: string | null; despues: string } | null = null;
  const sinHora = programada_para === undefined || programada_para === null || programada_para === "";
  const pedida = typeof programada_para === "string" ? Date.parse(programada_para) : NaN;
  let externas: PublicacionDeCuenta[] = [];
  if (typeof d.cuenta_social_id === "string" && (sinHora || Number.isFinite(pedida))) {
    externas = (await publicacionesDelEquipo(db, d.cuenta_social_id)).externas;
    const ahora = Date.now();
    const pasada = !sinHora && pedida <= ahora + MIN;
    const t = sinHora ? ahora : pedida;
    if (pasada || chocaCon(subidasDeCuenta(db, d.cuenta_social_id, externas), t)) {
      const despues = horaLibreParaEncargo(db, d.cuenta_social_id, new Date(ahora), Math.random, { desde: new Date(pasada ? ahora : t), externas }).toISOString();
      reprogramada = { antes: sinHora ? null : (programada_para as string), despues };
      programada_para = despues;
    }
  }
  // El texto: `texto` (app: aprobar_envio y revisión) o `descripcion` (MCP remoto y CLI); null en los dos = el de la versión.
  // El tipo del central es trial o feed (aprobar_envio y MCP); en la app, el feed es «normal».
  const tipo = d.tipo === "feed" ? "normal" : d.tipo;
  const pedido = { version_id, cuenta_social_id: d.cuenta_social_id, tipo, texto: d.texto ?? d.descripcion ?? d.texto, programada_para };
  // Paso 1 (vista previa): reglas, archivo, clave, y los 200 seguidores de un Trial Reel.
  const previa = prepararPublicacion(db, e.cliente_id, pedido, new Date(), { externas });
  await exigirSeguidoresTrial(db, e.cliente_id, previa);
  await avisosLimites(previa);
  // Paso 2 (confirmar): se vuelve a preparar, como POST /api/publicaciones, y se publica.
  const preparada = prepararPublicacion(db, e.cliente_id, previa.pedido as unknown as Record<string, unknown>, new Date(), { externas });
  const hecha = await publicar(db, { marca_id: e.cliente_id, persona_id: e.ejecuta }, preparada);
  const resultado: Record<string, unknown> = { publicacion_id: hecha.id, estado: hecha.estado, zernio_post_id: hecha.zernio_post_id, url: hecha.url, avisos: hecha.avisos };
  if (reprogramada) resultado.reprogramada = reprogramada;
  if (traida) resultado.traida_de_drive = traida;
  return { estado: "hecho", resultado };
}

/**
 * 3.2 (DECISIONES-dueño-2026-12-16): trae a este equipo la versión `version_id` desde su enlace de Drive y la deja lista
 * para publicar, con el MISMO id que en el central. Camino de los brutos por enlace (trabajo `descargar`, como
 * POST /api/brutos { url }); después `limpiar` (fuera metadatos) y, si se puede, `huella` (regla de vídeo repetido).
 * Clip = el bruto entero; versión de quien ejecuta, formato base, limpia. Devuelve `traida` (va al resultado) o un fallo.
 */
async function traerVersionDeDrive(db: Database.Database, e: EncargoCentral, version_id: string, enlace: string): Promise<{ traida: Record<string, unknown> } | Resultado> {
  if (esCarpetaDeDrive(enlace)) {
    return fallido("El enlace de Drive de este envío es una carpeta: hace falta el enlace del archivo de esta versión (Compartir → Copiar enlace del vídeo).", "drive_carpeta");
  }
  // S1-1: por aquí solo un archivo de Drive (nunca yt-dlp, otra web ni la red local de este equipo).
  if (!esArchivoDeDrive(enlace)) {
    return fallido("El enlace de esta versión no es de un archivo de Google Drive: con una cuenta compartida solo se baja de ahí (Compartir → Copiar enlace del vídeo).", "drive_no_archivo");
  }
  // S1-1 (arreglos tanda 1): el SHA-256 de lo que bajó y vio quien aprobó (aprobar_envio, datos.sha256). Sin él no hay
  // forma de saber que lo de Drive es lo aprobado; la huella dHash que declara el clipper al enviar ya no cuenta.
  const esperada = typeof e.datos?.sha256 === "string" && SHA256.test(e.datos.sha256) ? e.datos.sha256 : null;
  if (!esperada) {
    return fallido("Este encargo no trae la huella (SHA-256) del vídeo aprobado: sin ella no se puede comprobar lo que se baja de Drive. Pide que lo aprueben otra vez.", "sin_huella");
  }
  // Un id que ya existe en la base (borrado o de otra marca) no se reutiliza.
  if (db.prepare("SELECT 1 FROM version WHERE id = ?").get(version_id)) return fallido("Esta versión no está en este equipo.", "version_no_esta");
  const otra = db
    .prepare(
      `SELECT v.id FROM version v JOIN clip c ON c.id = v.clip_id JOIN bruto b ON b.id = c.bruto_id
        WHERE b.marca_id = ? AND b.origen = 'url' AND b.url = ? AND v.id <> ? AND v.eliminado_en IS NULL LIMIT 1`,
    )
    .get(e.cliente_id, enlace, version_id) as { id: string } | undefined;
  if (otra) {
    return fallido(`Ese enlace de Drive ya trajo otra versión (${otra.id}): cada versión necesita el enlace de su propio archivo.`, "drive_mismo_enlace");
  }
  const cola = colaDeLaApp(db);
  const t = cola.encolar({ marca_id: e.cliente_id, persona_id: e.ejecuta, tipo: "descargar", entrada: { entradas: {}, opciones: { url: enlace }, dominio: { url: enlace, transcribir: "no" } } });
  const fin = await esperarTrabajo(cola, db, t.id);
  const bruto_id = (fin.resultado?.datos as { bruto_id?: unknown } | undefined)?.bruto_id;
  if (fin.estado !== "hecho" || typeof bruto_id !== "string") {
    const codigo = typeof fin.resultado?.codigo === "string" ? fin.resultado.codigo : "descarga_fallida";
    return { estado: "fallido", resultado: { trabajo_id: t.id, motivo: String(fin.resultado?.error ?? "No se pudo bajar el vídeo de Drive."), codigo } };
  }
  const bruto = db.prepare("SELECT ruta, duracion_s FROM bruto WHERE id = ? AND marca_id = ?").get(bruto_id, e.cliente_id) as { ruta: string; duracion_s: number | null } | undefined;
  const video = bruto ? rutaEnDatos(bruto.ruta) : null;
  if (!bruto || !video) return fallido("No encuentro el vídeo que se bajó de Drive.", "archivo_falta");
  // S1-1: los bytes bajados, antes de limpiarlos, tienen que ser EXACTAMENTE los que se aprobaron.
  if ((await sha256DeArchivo(video)) !== esperada) {
    return fallido("El vídeo del enlace de Drive no es el que se aprobó (su huella no coincide): puede que lo hayan cambiado. Pide que lo envíen otra vez a revisión.", "huella_distinta");
  }
  const limpio = await ejecutarMotor({ motor: "limpiar", trabajo_id: t.id, subcarpeta: "limpiar", marca_id: e.cliente_id, entradas: { video } });
  const ruta = limpio.archivos.find((a) => a.tipo === "video")?.ruta_absoluta ?? limpio.archivos[0]?.ruta_absoluta;
  if (!ruta) return fallido("No se pudieron quitar los metadatos del vídeo bajado de Drive.", "resultado_invalido");
  let huella: string | null = null;
  try {
    const h = await ejecutarMotor({ motor: "huella", trabajo_id: t.id, subcarpeta: "huella", marca_id: e.cliente_id, entradas: { video: ruta } });
    if (Array.isArray(h.datos.huella_dhash)) huella = JSON.stringify(h.datos.huella_dhash);
  } catch {
    // Sin huella (p. ej. un vídeo de menos de 8 s): la regla de los 4 días sigue mirando el id de la versión.
  }
  const ahora = ahoraIso();
  const clip_id = nuevoId();
  db.transaction(() => {
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)").run(
      clip_id, e.cliente_id, e.ejecuta, bruto_id, bruto.duracion_s ?? 0, bruto.ruta, ahora, ahora,
    );
    db.prepare(
      "INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', ?, ?, 1, ?, ?)",
    ).run(version_id, e.cliente_id, e.ejecuta, clip_id, huella, relativaADatos(ruta), ahora, ahora);
  })();
  return { traida: { bruto_id, url: enlace } };
}

const SHA256 = /^[0-9a-f]{64}$/;

/** S1-1: el SHA-256 (hex) de un archivo, leído por trozos. */
export function sha256DeArchivo(ruta: string): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const h = createHash("sha256");
    fs.createReadStream(ruta).on("data", (d) => h.update(d)).on("error", rechazar).on("end", () => resolver(h.digest("hex")));
  });
}

/**
 * S1-1: lo que hace quien aprueba un envío a la cuenta compartida de otro clipper: baja `enlace` con el motor `descargar`
 * (el mismo que trae la versión en traerVersionDeDrive) a una carpeta de trabajo temporal, saca el SHA-256 de los bytes y
 * borra la carpeta. Lanza si la bajada falla.
 */
export async function sha256DeDrive(enlace: string, marca_id: string): Promise<string> {
  const trabajo_id = nuevoId();
  try {
    const r = await ejecutarMotor({ motor: "descargar", trabajo_id, marca_id, entradas: {}, opciones: { url: enlace }, subcarpeta: "descargar" });
    const video = r.archivos.find((a) => a.tipo === "video");
    if (!video) throw new Error("La descarga no devolvió ningún vídeo.");
    return await sha256DeArchivo(video.ruta_absoluta);
  } finally {
    fs.rmSync(carpetaTrabajo(trabajo_id), { recursive: true, force: true });
  }
}

function esperarTrabajo(cola: Cola, db: Database.Database, id: string): Promise<{ estado: string; resultado: Record<string, unknown> | null }> {
  return new Promise((resolver) => {
    let quitar: () => void = () => {};
    const mirar = () => {
      const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(id) as { estado: string; resultado_json: string | null } | undefined;
      if (!t || (t.estado !== "hecho" && t.estado !== "fallido")) return;
      quitar();
      resolver({ estado: t.estado, resultado: t.resultado_json ? (JSON.parse(t.resultado_json) as Record<string, unknown>) : null });
    };
    quitar = cola.escuchar(id, mirar);
    mirar();
  });
}

/**
 * El clip de un encargo del MCP: `bruto` es el id de un clip, el id de un bruto o el nombre de archivo de un bruto de este
 * equipo. Un bruto vale si tiene un solo clip (el motor de versiones trabaja sobre un clip); si no, falla y dice qué hacer.
 */
function clipDelBruto(db: Database.Database, cliente: string, bruto: string): ClipPublico | Resultado {
  const clip = leerClip(db, cliente, bruto);
  if (clip) return clip;
  const nombre = bruto.toLowerCase();
  const brutos = leerBruto(db, cliente, bruto) ? [bruto] : listarBrutos(db, cliente).filter((b) => b.nombre?.toLowerCase() === nombre).map((b) => b.id);
  if (!brutos.length) return fallido(`El bruto «${bruto}» no está en este equipo.`, "bruto_no_esta");
  if (brutos.length > 1) return fallido(`Hay ${brutos.length} brutos llamados «${bruto}» en este equipo: usa su id (${brutos.join(", ")}).`, "bruto_ambiguo");
  const clips = listarClips(db, cliente, brutos[0]);
  if (!clips.length) return fallido(`El bruto «${bruto}» aún no tiene clips: recórtalo primero en la app.`, "bruto_sin_clips");
  if (clips.length > 1) return fallido(`El bruto «${bruto}» tiene ${clips.length} clips: di cuál con su id (${clips.map((c) => c.id).join(", ")}).`, "clip_ambiguo");
  return clips[0];
}

/** El motor de versiones hace siempre 5 (motores/versiones): `cuantas` va de 1 a 5 y dice con cuántas se queda. */
export const VERSIONES_DEL_MOTOR = 5;

/** Un estilo VALIDADO de este equipo por id o por nombre (sin mayúsculas ni espacios de más). */
function estiloDelEncargo(db: Database.Database, cliente: string, pedido: string): { id: string } | Resultado {
  const filas = db.prepare("SELECT id, nombre, estado FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL").all(cliente) as { id: string; nombre: string; estado: string }[];
  const buscado = pedido.trim().toLowerCase();
  const porId = filas.find((f) => f.id === pedido.trim());
  const encontrados = porId ? [porId] : filas.filter((f) => f.nombre.trim().toLowerCase() === buscado);
  if (!encontrados.length) return fallido(`El estilo «${pedido}» no está en este equipo.`, "estilo_no_esta");
  const validados = encontrados.filter((f) => f.estado === "validado");
  if (!validados.length) return fallido(`El estilo «${pedido}» todavía no está validado. Valídalo en Estilos antes de usarlo.`, "estilo_no_validado");
  if (validados.length > 1) return fallido(`Hay ${validados.length} estilos validados llamados «${pedido}»: usa su id (${validados.map((f) => f.id).join(", ")}).`, "estilo_ambiguo");
  return { id: validados[0].id };
}

const idsVivos = (db: Database.Database, cliente: string, clip: string) =>
  (db.prepare("SELECT id FROM version WHERE marca_id = ? AND clip_id = ? AND eliminado_en IS NULL ORDER BY creado_en, id").all(cliente, clip) as { id: string }[]).map((v) => v.id);

/**
 * Crear versiones (hallazgo 12a, decisión del dueño del 16-dic): `clip_id` (la app) o `bruto` (MCP remoto y CLI: ver
 * clipDelBruto). Con `estilo`, primero lo mismo que «Editar con un estilo» en la app (editarConEstilo: estilo validado,
 * reelkit, su edición con nombre) y luego las versiones del clip EDITADO, como en la pantalla. El motor de versiones hace
 * siempre 5: `cuantas` (1–5, 5 si no se dice) dice con cuántas se queda; las demás se borran (eliminado_en). El encargo
 * queda hecho cuando acaban los dos trabajos y su resultado trae los ids (version_ids) para `publicar`.
 */
async function crearVersionesEncargo(db: Database.Database, e: EncargoCentral): Promise<Resultado> {
  const d = e.datos ?? {};
  const cuantas = d.cuantas === undefined || d.cuantas === null ? VERSIONES_DEL_MOTOR : Number(d.cuantas);
  if (!Number.isInteger(cuantas) || cuantas < 1 || cuantas > VERSIONES_DEL_MOTOR) return fallido(`«cuantas» va de 1 a ${VERSIONES_DEL_MOTOR}: el motor hace ${VERSIONES_DEL_MOTOR} versiones.`, "dato_malo");
  let clip: ClipPublico | null;
  if (typeof d.clip_id === "string") clip = leerClip(db, e.cliente_id, d.clip_id);
  else if (typeof d.bruto === "string" && d.bruto.trim()) {
    const r = clipDelBruto(db, e.cliente_id, d.bruto.trim());
    if ("estado" in r) return r;
    clip = r;
  } else clip = null;
  if (!clip) return fallido("Este clip no está en este equipo.", "clip_no_esta");
  const cola = colaDeLaApp(db);
  const resultado: Record<string, unknown> = { clip_id: clip.id };
  const pedidoEstilo = typeof d.estilo === "string" && d.estilo.trim() ? d.estilo.trim() : null;
  if (pedidoEstilo) {
    const est = estiloDelEncargo(db, e.cliente_id, pedidoEstilo);
    if ("estado" in est) return est;
    let edicion: ReturnType<typeof editarConEstilo>;
    try {
      edicion = editarConEstilo({ db, marca_id: e.cliente_id, persona_id: e.ejecuta, clip, estilo_id: est.id, palabra: typeof d.palabra === "string" ? d.palabra : undefined });
    } catch (err) {
      if (err instanceof ErrorApiLocal) return fallido(err.message, err.codigo);
      throw err;
    }
    if ("en_curso" in edicion) return fallido("Este clip ya se está editando. Espera a que acabe y vuelve a pedirlo.", "edicion_en_curso");
    Object.assign(resultado, { estilo_id: est.id, edicion_id: edicion.edicion_id, trabajo_edicion_id: edicion.trabajo_id });
    const fin = await esperarTrabajo(cola, db, edicion.trabajo_id);
    const editado = (fin.resultado?.datos as { clip_id?: unknown } | undefined)?.clip_id;
    if (fin.estado !== "hecho" || typeof editado !== "string") {
      return { estado: "fallido", resultado: { ...resultado, motivo: String(fin.resultado?.error ?? "La edición con el estilo falló."), codigo: "edicion_fallida" } };
    }
    const nuevo = leerClip(db, e.cliente_id, editado);
    if (!nuevo) return { estado: "fallido", resultado: { ...resultado, motivo: "El clip editado no está en este equipo.", codigo: "edicion_fallida" } };
    clip = nuevo;
    resultado.clip_editado_id = nuevo.id;
  }
  const video = rutaEnDatos(clip.ruta);
  if (!video) return { estado: "fallido", resultado: { ...resultado, motivo: "No encuentro el vídeo de este clip.", codigo: "archivo_falta" } };
  const titulo = typeof d.titulo === "string" && d.titulo.trim() ? d.titulo.trim().slice(0, 120) : null;
  const opciones = opcionesDeVersiones(db, e.cliente_id, clip, titulo);
  // Las de antes (publicadas o no) no se tocan ni se devuelven: solo cuentan las que hace este trabajo.
  const antes = new Set(idsVivos(db, e.cliente_id, clip.id));
  const t = cola.encolar({
    marca_id: e.cliente_id,
    persona_id: e.ejecuta,
    tipo: "versiones",
    // Decisión 3.6: el origen del gancho va en el dominio (version.gancho_origen); con «Ganchos que aprenden» lo cambia el trabajo.
    entrada: { entradas: { video }, opciones, dominio: { clip_id: clip.id, ...origenDelGancho(opciones, titulo) } },
  });
  resultado.trabajo_id = t.id;
  const fin = await esperarTrabajo(cola, db, t.id);
  if (fin.estado !== "hecho") return { estado: "fallido", resultado: { ...resultado, motivo: String(fin.resultado?.error ?? "El motor de versiones falló.") } };
  const nuevas = idsVivos(db, e.cliente_id, clip.id).filter((id) => !antes.has(id));
  const sobran = nuevas.slice(cuantas);
  if (sobran.length) {
    const ahora = ahoraIso();
    const borrar = db.prepare("UPDATE version SET eliminado_en = ?, actualizado_en = ? WHERE id = ? AND marca_id = ? AND id NOT IN (SELECT version_id FROM publicacion WHERE version_id IS NOT NULL AND eliminado_en IS NULL)");
    db.transaction(() => sobran.forEach((id) => borrar.run(ahora, ahora, id, e.cliente_id)))();
  }
  resultado.version_ids = nuevas.slice(0, cuantas);
  return { estado: "hecho", resultado };
}

async function ejecutar(db: Database.Database, e: EncargoCentral): Promise<Resultado> {
  try {
    if (e.tipo === "publicar") return await publicarEncargo(db, e);
    if (e.tipo === "crear_versiones") return await crearVersionesEncargo(db, e);
    return fallido(`Esta app no sabe hacer encargos de tipo «${String(e.tipo)}».`, "tipo_desconocido");
  } catch (err) {
    if (err instanceof ErrorApiLocal) return fallido(err.message, err.codigo);
    return fallido((err as Error)?.message || String(err), "error_interno");
  }
}

let ocupado = false;

/**
 * F1c: resultados de encargos ya hechos que el central aún no ha aceptado (sin red). Se reenvían en la siguiente pasada
 * antes de tomar encargos nuevos. Si la app se cierra, el resultado sale de su línea de Logs (nota JSON).
 */
const resultadosPendientes = new Map<string, Resultado>();

/** Solo para pruebas: como si la app se hubiera cerrado. */
export function olvidarResultadosPendientes(): void {
  resultadosPendientes.clear();
}

/** El resultado guardado en Logs al hacer el encargo (`nota` = { estado, resultado }); null si esta app no lo hizo. */
function resultadoDeLogs(db: Database.Database, id: string): Resultado | null {
  const f = db.prepare("SELECT nota FROM actividad WHERE donde = ? AND tipo LIKE 'encargo.%' ORDER BY creado_en DESC LIMIT 1").get(`encargo ${id}`) as { nota: string | null } | undefined;
  if (!f?.nota) return null;
  try {
    const r = JSON.parse(f.nota) as Partial<Resultado>;
    if ((r.estado === "hecho" || r.estado === "fallido") && r.resultado && typeof r.resultado === "object") return { estado: r.estado, resultado: r.resultado };
  } catch {
    /* nota de otra cosa */
  }
  return null;
}

async function guardarEnCentral(central: ReturnType<typeof crearClienteCentral>, id: string, r: Resultado): Promise<void> {
  const u = await central.from("encargo").update({ estado: r.estado, resultado: r.resultado, actualizado_en: ahoraIso() }).eq("id", id);
  if (u.error) throw new Error(u.error.message || String(u.error.code ?? "error"));
}

/**
 * Encargos de esta persona que el central aún ve `en_curso`: si esta app ya los hizo (en memoria o en Logs), manda su
 * resultado. Los que esta app no ha hecho no se tocan (nunca se ejecutan dos veces). false si el central no responde.
 */
async function reenviarResultados(db: Database.Database, central: ReturnType<typeof crearClienteCentral>, yo: string): Promise<boolean> {
  let enCurso: { id: string }[];
  try {
    const r = await central.from("encargo").select("id").eq("ejecuta", yo).eq("estado", "en_curso").is("eliminado_en", null);
    if (r.error) return false;
    enCurso = (r.data ?? []) as { id: string }[];
  } catch {
    return false;
  }
  for (const { id } of enCurso) {
    const r = resultadosPendientes.get(id) ?? resultadoDeLogs(db, id);
    if (!r) continue;
    try {
      await guardarEnCentral(central, id, r);
      resultadosPendientes.delete(id);
    } catch {
      resultadosPendientes.set(id, r);
      return false; // sigue sin red: se reintenta en la siguiente pasada
    }
  }
  return true;
}

/** Toma los encargos pendientes de la persona del token y los hace uno a uno. Devuelve cuántos ha atendido. */
export async function atenderEncargos(db: Database.Database, token: string): Promise<number> {
  if (ocupado) return 0;
  ocupado = true;
  try {
    const central = crearClienteCentral(token);
    if (!(await reenviarResultados(db, central, personaDelToken(token)))) return 0;
    let encargos: EncargoCentral[];
    try {
      const r = await central.rpc("tomar_encargos");
      if (r.error) return 0;
      encargos = (r.data ?? []) as EncargoCentral[];
    } catch {
      return 0; // sin red: se vuelve a mirar en la siguiente pasada
    }
    // P4-1: por hora pedida, los que no tienen hora primero (sort es estable: a igual hora, el orden del central).
    const horaDe = (e: EncargoCentral) => (typeof e.datos?.programada_para === "string" ? Date.parse(e.datos.programada_para) || 0 : Number.MIN_SAFE_INTEGER);
    encargos.sort((a, b) => horaDe(a) - horaDe(b));
    for (const e of encargos) {
      const r = await ejecutar(db, e);
      const local = db.prepare("SELECT 1 FROM marca WHERE id = ?").get(e.cliente_id) ? e.cliente_id : null;
      if (local) {
        registrarActividad(db, {
          marca_id: local,
          persona_id: e.ejecuta,
          quien: "sistema",
          tipo: `encargo.${e.tipo}`,
          donde: `encargo ${e.id}`,
          resultado: r.estado === "hecho" ? "ok" : `fallido: ${String(r.resultado.motivo)}`,
          // F1c: el resultado entero, para reenviarlo al central si ahora no lo acepta y la app se cierra.
          nota: JSON.stringify(r),
        });
      }
      try {
        await guardarEnCentral(central, e.id, r);
      } catch (err) {
        // El encargo se hizo pero el central no se enteró: queda en_curso allí y se reenvía en la siguiente pasada (F1c).
        resultadosPendientes.set(e.id, r);
        if (local) registrarError(db, { marca_id: local, persona_id: e.ejecuta, sitio: "central.encargos", texto: `No pude guardar en el central el resultado del encargo ${e.id} (${r.estado}): ${(err as Error)?.message || String(err)}. Se reintenta al volver la red.` });
      }
    }
    return encargos.length;
  } finally {
    ocupado = false;
  }
}
