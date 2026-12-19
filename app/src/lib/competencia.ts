// Competencia: cuentas de Instagram o TikTok a vigilar y sus reels (ScrapeCreators). Cada página y cada foto de pago
// gasta 1 crédito: se anota ANTES de pedirla (credito_gasto), con aviso al 80 % del tope mensual y confirmación extra al
// superarlo. La búsqueda va en la cola (trabajo `competencia_buscar`, diseño 2026-12-18 §3, §6 y §8).
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { leerSecreto, simulando } from "./conexiones";
import { conIntegracion } from "./integraciones";
import { nuevoId } from "./ulid";
import { ahoraIso, mesLocal } from "./fechas";
import { normalizarUsuario, usuarioValido } from "./pantallas-b";
import fs from "node:fs";
import path from "node:path";
import { medianaVistas, vecesSobre } from "./competencia-calculos";
import { ejecutarMotor } from "./motores";
import { rutaPoster } from "./posteres";
import { registrarError } from "./registro";
import type { ContextoTrabajo } from "./cola";
import { crearClienteScrapeCreators, type ReelCompetencia } from "@/integraciones/scrapecreators/cliente";
import type { Fetch } from "@/integraciones/comun/http";

export interface CuentaCompetencia {
  id: string;
  red: "instagram" | "tiktok";
  usuario: string;
  media_vistas: number | null;
  /** Cuándo terminó su última búsqueda (0036); null = sin buscar aún. */
  ultima_busqueda_en: string | null;
  /** Reels vivos con veces_sobre_media ≥ 3. */
  virales: number;
  creado_en: string;
}

export interface VideoCompetencia {
  id: string;
  cuenta_competencia_id: string;
  url: string;
  vistas: number | null;
  veces_sobre_media: number | null;
  duracion_s: number | null;
  transcripcion: string | null;
  /** Etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho): tipo puesto por Claude; null = sin etiquetar. */
  gancho_tipo: string | null;
  creado_en: string;
  // Competencia visual (0036, diseño 2026-12-18 §2.2): todo añadido, lo de arriba no cambia.
  id_externo: string | null;
  texto: string | null;
  publicado_en: string | null;
  likes: number | null;
  comentarios: number | null;
  fotograma_origen: "video" | "imagen" | null;
  /** `/api/videos-competencia/<id>/fotograma` si hay foto; null si no. */
  fotograma_url: string | null;
  red: "instagram" | "tiktok";
  usuario: string;
  /** Estilo vivo clonado de este reel, si lo hay. */
  estilo_id: string | null;
}

const CUENTA = `id, red, usuario, media_vistas, ultima_busqueda_en,
  (SELECT COUNT(*) FROM video_competencia v WHERE v.cuenta_competencia_id = cuenta_competencia.id AND v.eliminado_en IS NULL AND v.veces_sobre_media >= 3) AS virales,
  creado_en`;
/** Páginas por búsqueda (1 crédito cada una, documentación de ScrapeCreators). */
export const PAGINAS_POR_BUSQUEDA = 3;
/** Tope de fotos de pago (1 crédito por reel nuevo sin vídeo en el listado) en una búsqueda. */
export const FOTOS_PAGO_MAX = 36;
/** Lo más que puede costar una búsqueda: lo que se mira contra el tope antes de empezar. */
export const COSTE_MAX_BUSQUEDA = PAGINAS_POR_BUSQUEDA + FOTOS_PAGO_MAX;

export function listarCompetencia(db: Database.Database, marca_id: string): CuentaCompetencia[] {
  return db.prepare(`SELECT ${CUENTA} FROM cuenta_competencia WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY id`).all(marca_id) as CuentaCompetencia[];
}

export function leerCompetencia(db: Database.Database, marca_id: string, id: string): CuentaCompetencia | null {
  return (db.prepare(`SELECT ${CUENTA} FROM cuenta_competencia WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL`).get(id, marca_id) as CuentaCompetencia | undefined) ?? null;
}

export function crearCompetencia(db: Database.Database, ids: { marca_id: string; persona_id: string }, datos: Record<string, unknown>): CuentaCompetencia {
  const red = datos.red ?? "instagram";
  if (red !== "instagram" && red !== "tiktok") throw new ErrorApiLocal("datos_invalidos", "Solo se puede vigilar Instagram o TikTok.", 400, { mensaje_en: "Only Instagram or TikTok can be watched.", campo: "red" });
  const nombreRed = red === "tiktok" ? "TikTok" : "Instagram";
  const texto = typeof datos.usuario === "string" ? datos.usuario : "";
  const usuario = normalizarUsuario(texto);
  if (!usuarioValido(texto, red)) throw new ErrorApiLocal("usuario_invalido", `Escribe el usuario de ${nombreRed} o pega el enlace de su perfil (letras, números, punto o guion bajo).`, 400, {
    mensaje_en: `Type the ${nombreRed} username or paste its profile link (letters, numbers, dot or underscore).`,
    campo: "usuario",
  });
  if (db.prepare("SELECT 1 FROM cuenta_competencia WHERE marca_id = ? AND red = ? AND usuario = ? AND eliminado_en IS NULL").get(ids.marca_id, red, usuario)) {
    throw new ErrorApiLocal("ya_existe", `@${usuario} ya está en tu competencia.`, 409, { mensaje_en: `@${usuario} is already on your competitors list.` });
  }
  const id = nuevoId();
  const ahora = ahoraIso();
  db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, red, usuario, ahora, ahora);
  return db.prepare(`SELECT ${CUENTA} FROM cuenta_competencia WHERE id = ?`).get(id) as CuentaCompetencia;
}

/** Dejar de vigilar: borrado lógico de la cuenta y de sus vídeos, juntos. Los estilos clonados de sus reels se quedan. */
export function borrarCompetencia(db: Database.Database, marca_id: string, id: string): { ok: true } {
  // Con la búsqueda leyendo páginas, seguiría guardando vídeos y pagando fotos de una cuenta ya borrada. En cola no hace
  // falta: ejecutarBusqueda la vuelve a leer al empezar (cuenta_borrada, sin gastar).
  const enCurso = db
    .prepare(
      `SELECT 1 FROM trabajo WHERE estado = 'en_curso' AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'competencia_buscar'
         AND json_extract(entrada_json, '$.dominio.cuenta_competencia_id') = ? LIMIT 1`,
    )
    .get(marca_id, id);
  if (enCurso) {
    throw new ErrorApiLocal("busqueda_en_curso", "Se están buscando vídeos de esta cuenta. Espera a que termine para borrarla.", 409, {
      mensaje_en: "Videos from this account are being searched. Wait for it to finish before deleting it.",
    });
  }
  const ahora = ahoraIso();
  db.transaction(() => {
    const r = db.prepare("UPDATE cuenta_competencia SET eliminado_en = ?, actualizado_en = ? WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").run(ahora, ahora, id, marca_id);
    if (r.changes === 0) throw new ErrorApiLocal("no_encontrado", "No existe esa cuenta de la competencia.", 404, { mensaje_en: "That competitor account doesn't exist." });
    db.prepare("UPDATE video_competencia SET eliminado_en = ?, actualizado_en = ? WHERE cuenta_competencia_id = ? AND marca_id = ? AND eliminado_en IS NULL").run(ahora, ahora, id, marca_id);
  })();
  return { ok: true };
}

/**
 * Qué pasará al buscar (regla 32: `que_pasara` y `que_pasara_en`; diseño 2026-12-18 §3.4): hasta 3 páginas más 1 crédito
 * por cada reel nuevo sin vídeo en el listado (como mucho 36), y lo normal según la última búsqueda.
 */
export function quePasaraBusqueda(usuario: string, estimado: number = PAGINAS_POR_BUSQUEDA): { que_pasara: string; que_pasara_en: string } {
  const primera = estimado === PAGINAS_POR_BUSQUEDA;
  return {
    que_pasara:
      `Se leerán hasta ${PAGINAS_POR_BUSQUEDA} páginas de vídeos de @${usuario} con ScrapeCreators y se marcarán los más virales. ` +
      `Cada reel nuevo que no traiga su vídeo cuesta 1 crédito más para sacar la foto del gancho: de ${PAGINAS_POR_BUSQUEDA} a ${PAGINAS_POR_BUSQUEDA + FOTOS_PAGO_MAX} créditos en total. ` +
      (primera ? `Lo normal: ${PAGINAS_POR_BUSQUEDA}.` : `La última vez fueron ${estimado}.`),
    que_pasara_en:
      `Up to ${PAGINAS_POR_BUSQUEDA} pages of videos from @${usuario} will be read with ScrapeCreators and the most viral ones will be marked. ` +
      `Each new reel that comes without its video costs 1 more credit to get the hook frame: ${PAGINAS_POR_BUSQUEDA} to ${PAGINAS_POR_BUSQUEDA + FOTOS_PAGO_MAX} credits in total. ` +
      (primera ? `Usually: ${PAGINAS_POR_BUSQUEDA}.` : `Last time it was ${estimado}.`),
  };
}

/** Lo que costará de verdad, a ojo: las páginas más las fotos pagadas en la última búsqueda hecha de esa cuenta. */
export function costeEstimadoBusqueda(db: Database.Database, marca_id: string, cuenta_id: string): number {
  const f = db
    .prepare(
      `SELECT json_extract(resultado_json, '$.fotos_pagadas') n FROM trabajo WHERE marca_id = ? AND tipo = 'competencia_buscar' AND estado = 'hecho'
         AND eliminado_en IS NULL AND json_extract(entrada_json, '$.dominio.cuenta_competencia_id') = ? ORDER BY id DESC LIMIT 1`,
    )
    .get(marca_id, cuenta_id) as { n: number | null } | undefined;
  return PAGINAS_POR_BUSQUEDA + (f?.n ?? 0);
}

/** Id del trabajo `competencia_buscar` de esa cuenta que está en cola o en curso; null si no hay. */
export function busquedaEnCurso(db: Database.Database, marca_id: string, cuenta_id: string): string | null {
  const f = db
    .prepare(
      `SELECT id FROM trabajo WHERE estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'competencia_buscar'
         AND json_extract(entrada_json, '$.dominio.cuenta_competencia_id') = ? LIMIT 1`,
    )
    .get(marca_id, cuenta_id) as { id: string } | undefined;
  return f?.id ?? null;
}

/** Mes de créditos en la hora de Mazatlán (informe 17, punto 3). */
export function mesDe(fecha: Date): string {
  return mesLocal(fecha);
}

export function creditosDelMes(db: Database.Database, marca_id: string, ahora: Date = new Date()): number {
  const f = db.prepare("SELECT COALESCE(SUM(creditos), 0) n FROM credito_gasto WHERE marca_id = ? AND servicio = 'scrapecreators' AND mes = ? AND eliminado_en IS NULL").get(marca_id, mesDe(ahora)) as { n: number };
  return f.n;
}

export interface EstadoTope {
  usados: number;
  tope: number | null;
  /** Créditos que quedan este mes (tope − usados, nunca negativo); null sin tope. */
  quedan: number | null;
  avisos: string[];
  /** Regla 41: los mismos avisos, en el mismo orden y con los mismos datos, en inglés. */
  avisos_en: string[];
  /** Con esta búsqueda se alcanza o se pasa el tope (FR-012: «al alcanzarlo»): pide una confirmación extra. */
  supera: boolean;
}

export function estadoTope(db: Database.Database, marca_id: string, coste: number, ahora: Date = new Date()): EstadoTope {
  const usados = creditosDelMes(db, marca_id, ahora);
  const tope = (db.prepare("SELECT tope_creditos_mes t FROM marca WHERE id = ?").get(marca_id) as { t: number | null } | undefined)?.t ?? null;
  const avisos: string[] = [];
  const avisos_en: string[] = [];
  let supera = false;
  if (tope !== null) {
    if (usados + coste >= tope) {
      supera = true;
      avisos.push(`Con esta búsqueda alcanzarías o superarías tu tope de este mes (${usados} de ${tope} créditos usados). Hace falta una confirmación extra.`);
      avisos_en.push(`This search would reach or go over your limit for this month (${usados} of ${tope} credits used). An extra confirmation is needed.`);
    } else if (usados + coste >= tope * 0.8) {
      avisos.push(`Llevas ${usados} de ${tope} créditos este mes: con esta búsqueda pasas del 80 % de tu tope.`);
      avisos_en.push(`You have used ${usados} of ${tope} credits this month: this search takes you past 80 % of your limit.`);
    }
  }
  return { usados, tope, quedan: tope === null ? null : Math.max(0, tope - usados), avisos, avisos_en, supera };
}

export interface ResultadoBusqueda {
  cuenta: CuentaCompetencia;
  nuevos: number;
  actualizados: number;
  /** Páginas pedidas (cada una gastó su crédito, también la que ya no trajo nada nuevo). */
  paginas: number;
  /** Lo gastado de verdad: páginas + fotos pagadas. */
  creditos: number;
  fotos_pagadas: number;
  /** Reels que se quedaron con la portada de la red (reserva) en vez del fotograma real. */
  portadas: number;
  /** Fotos que no se pagaron porque la siguiente pasaba el tope sin confirmar_tope. */
  fotos_paradas_por_tope: number;
  superan_media: number;
  virales: number;
  /** Fotos hechas en esta búsqueda (fotograma real o portada). */
  fotogramas: number;
  /** Falló una página después de la 1: lo de antes se quedó guardado. */
  incompleta: boolean;
}

export interface OpcionesBusqueda {
  fetch?: Fetch;
  simular?: boolean;
  ahora?: Date;
  /** El usuario confirmó pasar el tope: las fotos de pago no se paran en él. */
  confirmarTope?: boolean;
  avisar?: (progreso: number, paso: string) => void;
  /** Carpeta del trabajo para el motor de fotogramas (sin él, una nueva). */
  trabajo_id?: string;
}

const MENSAJES_EN: Record<string, string> = {
  sin_conexion: "No internet connection: could not reach ScrapeCreators. Check your connection and press Try again.",
  sin_creditos: "ScrapeCreators has no credits left. Top up the account or wait until next month.",
  respuesta_inesperada: "ScrapeCreators returned no videos that can be read from this account. Check that it exists and is public; the details are in Logs.",
  sin_clave: "The ScrapeCreators key is missing. Add it in Settings → Connections.",
};

/** Regla 41: el mismo error con su mensaje en inglés (si no lo traía). */
function conIngles(e: unknown): unknown {
  if (e instanceof ErrorApiLocal && !e.mensaje_en) e.mensaje_en = MENSAJES_EN[e.codigo] ?? "The search failed. The details are in Logs.";
  return e;
}

export function exigirClaveScrapeCreators(db: Database.Database, marca_id: string, simular = simulando()): void {
  if (!simular && !leerSecreto(db, marca_id, "scrapecreators")) {
    throw new ErrorApiLocal("sin_clave", "Falta la clave de ScrapeCreators. Añádela en Ajustes → Conexiones.", 400, { mensaje_en: MENSAJES_EN.sin_clave });
  }
}

type Reel = ReelCompetencia & { url: string };

/**
 * Búsqueda honda (diseño 2026-12-18 §3.1): hasta 3 páginas (TikTok: 1 de referencia `latest` y 2 de `popular`), guardadas
 * cada una en su transacción; luego la mediana y el recálculo de toda la cuenta, las fotos de pago de los reels nuevos
 * sin vídeo y una llamada al motor de fotogramas. Un fallo en la página 1 es el error del trabajo.
 */
export async function buscarReels(db: Database.Database, ids: { marca_id: string; persona_id: string }, cuenta: CuentaCompetencia, opciones: OpcionesBusqueda = {}): Promise<ResultadoBusqueda> {
  const simular = opciones.simular ?? simulando();
  const ahora = opciones.ahora ?? new Date();
  const avisar = opciones.avisar ?? (() => {});
  exigirClaveScrapeCreators(db, ids.marca_id, simular);
  let gastos = 0;
  const cliente = crearClienteScrapeCreators({
    clave: () => leerSecreto(db, ids.marca_id, "scrapecreators"),
    simular,
    fetch: opciones.fetch,
    // Se apunta ANTES de pedir: si la petición falla a medias, el gasto queda anotado (lo prudente).
    antesDeGastar: (g) => {
      const t = ahoraIso();
      db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, referencia, creado_en, actualizado_en) VALUES (?, ?, ?, 'scrapecreators', ?, ?, ?, ?, ?)").run(
        nuevoId(), ids.marca_id, ids.persona_id, g.creditos, mesDe(ahora), g.referencia, t, t,
      );
      gastos += g.creditos;
    },
  });
  const tiktok = cuenta.red === "tiktok";

  // 1. Páginas.
  const vistos = new Map<string, { id: string; reel: Reel; nuevo: boolean }>();
  let referencia: Reel[] | null = null;
  let paginas = 0;
  let incompleta = false;
  let cursor: string | undefined;
  for (let n = 1; n <= PAGINAS_POR_BUSQUEDA; n++) {
    avisar(((n - 1) / PAGINAS_POR_BUSQUEDA) * 0.6, `leyendo vídeos (${n} de ${PAGINAS_POR_BUSQUEDA})`);
    let r: { reels: ReelCompetencia[]; siguiente: string | null };
    try {
      r = await conIntegracion(db, ids, "competencia.buscar", () =>
        tiktok ? cliente.videosDeTikTok({ usuario: cuenta.usuario, orden: n === 1 ? "latest" : "popular", siguiente: cursor }) : cliente.reelsDeUsuario({ usuario: cuenta.usuario, siguiente: cursor }),
      );
    } catch (e) {
      if (n === 1) throw conIngles(e);
      // Una página posterior sin reels legibles es el fin; otro fallo deja lo de antes y lo dice.
      if ((e as { codigo?: unknown }).codigo !== "respuesta_inesperada") incompleta = true;
      break;
    }
    paginas++;
    const legibles = r.reels.filter((x): x is Reel => !!x.url);
    if (tiktok && n === 1) referencia = legibles;
    const nuevosAqui = legibles.filter((x) => !vistos.has(x.url));
    db.transaction(() => {
      for (const x of nuevosAqui) vistos.set(x.url, guardarReel(db, ids, cuenta.id, x));
    })();
    if (!nuevosAqui.length && !(tiktok && n === 1)) break;
    // TikTok: la referencia (latest) no corta los populares; la 2 va sin cursor y la 3 con el de la 2.
    if (tiktok && n === 1) {
      cursor = undefined;
      continue;
    }
    if (!r.siguiente) break;
    cursor = r.siguiente;
  }

  // 2. Mediana (Instagram: todos los vivos de la cuenta; TikTok: la página de referencia) y recálculo de toda la cuenta.
  avisar(0.6, "ordenando por viralidad");
  const vivos = db.prepare("SELECT id, vistas, publicado_en FROM video_competencia WHERE cuenta_competencia_id = ? AND eliminado_en IS NULL").all(cuenta.id) as { id: string; vistas: number | null; publicado_en: string | null }[];
  // TikTok sin referencia (página latest vacía): se queda la media anterior en vez de borrarla.
  const media = tiktok && !referencia?.length ? cuenta.media_vistas : medianaVistas(tiktok ? referencia! : vivos, ahora);
  const t = ahoraIso();
  db.transaction(() => {
    db.prepare("UPDATE cuenta_competencia SET media_vistas = ?, actualizado_en = ? WHERE id = ?").run(media, t, cuenta.id);
    const poner = db.prepare("UPDATE video_competencia SET veces_sobre_media = ? WHERE id = ?");
    for (const v of vivos) poner.run(vecesSobre(v.vistas, media), v.id);
  })();

  // 3. Fotos de pago: reels nuevos de esta búsqueda sin vídeo en el listado, de más a menos vistas, como mucho 36.
  const videoPagado = new Map<string, string>();
  const sinVideo = [...vistos.values()].filter((x) => x.nuevo && !x.reel.video_url).sort((a, b) => (b.reel.vistas ?? 0) - (a.reel.vistas ?? 0)).slice(0, FOTOS_PAGO_MAX);
  let fotos_pagadas = 0;
  let fotos_paradas_por_tope = 0;
  const tope = (db.prepare("SELECT tope_creditos_mes t FROM marca WHERE id = ?").get(ids.marca_id) as { t: number | null } | undefined)?.t ?? null;
  for (const [i, x] of sinVideo.entries()) {
    avisar(0.7 + (i / sinVideo.length) * 0.2, `sacando las fotos de los ganchos (${i + 1} de ${sinVideo.length})`);
    if (!opciones.confirmarTope && tope !== null && creditosDelMes(db, ids.marca_id, ahora) + 1 > tope) {
      fotos_paradas_por_tope = sinVideo.length - i;
      break;
    }
    const gastosAntes = gastos;
    try {
      const url = await conIntegracion(db, ids, "competencia.foto", async () => (tiktok ? (await cliente.videoDeTikTok({ url: x.reel.url })).videoUrl : (await cliente.post({ url: x.reel.url })).videoUrl));
      if (url) videoPagado.set(x.id, url);
    } catch {
      // Un reel que falla no tumba al resto: se queda con la portada (ya en Logs).
    }
    // Solo cuenta si el cliente llegó a anotar el gasto (antesDeGastar): un rechazo previo no cobra.
    if (gastos > gastosAntes) {
      fotos_pagadas++;
      db.prepare("UPDATE video_competencia SET creditos_gastados = COALESCE(creditos_gastados, 0) + ? WHERE id = ?").run(gastos - gastosAntes, x.id);
    }
  }

  // 4. Fotogramas: una llamada al motor para los de esta búsqueda que aún no tienen el fotograma real.
  const conFoto = new Set((db.prepare("SELECT id FROM video_competencia WHERE cuenta_competencia_id = ? AND fotograma_origen = 'video'").all(cuenta.id) as { id: string }[]).map((f) => f.id));
  const items = [...vistos.values()]
    .filter((x) => !conFoto.has(x.id))
    .map((x) => ({ id: x.id, video_url: videoPagado.get(x.id) ?? x.reel.video_url, imagen_url: x.reel.imagen_url }))
    .filter((x) => x.video_url || x.imagen_url);
  const fotos = await sacarFotogramas(db, ids.marca_id, opciones.trabajo_id ?? nuevoId(), items);

  db.prepare("UPDATE cuenta_competencia SET ultima_busqueda_en = ? WHERE id = ?").run(ahora.toISOString(), cuenta.id);
  const cuentaFinal = leerCompetencia(db, ids.marca_id, cuenta.id);
  if (!cuentaFinal) throw new ErrorApiLocal("cuenta_borrada", "Ya no existe esa cuenta de la competencia.", 404, { mensaje_en: "That competitor account no longer exists." });
  const lista = [...vistos.values()];
  return {
    cuenta: cuentaFinal,
    nuevos: lista.filter((x) => x.nuevo).length,
    actualizados: lista.filter((x) => !x.nuevo).length,
    paginas,
    creditos: gastos,
    fotos_pagadas,
    portadas: fotos.imagen,
    fotos_paradas_por_tope,
    superan_media: (db.prepare("SELECT COUNT(*) n FROM video_competencia WHERE cuenta_competencia_id = ? AND eliminado_en IS NULL AND veces_sobre_media > 1").get(cuenta.id) as { n: number }).n,
    virales: cuentaFinal.virales,
    fotogramas: fotos.video + fotos.imagen,
    incompleta,
  };
}

/** Upsert por (marca_id, url), como el índice único: un reel en colaboración que sale en dos cuentas no rompe. */
function guardarReel(db: Database.Database, ids: { marca_id: string; persona_id: string }, cuenta_id: string, x: Reel): { id: string; reel: Reel; nuevo: boolean } {
  const t = ahoraIso();
  const texto = x.texto ? x.texto.slice(0, 2000) : null;
  const existente = db.prepare("SELECT id FROM video_competencia WHERE marca_id = ? AND url = ? AND eliminado_en IS NULL").get(ids.marca_id, x.url) as { id: string } | undefined;
  if (existente) {
    db.prepare(
      `UPDATE video_competencia SET vistas = ?, duracion_s = COALESCE(?, duracion_s), id_externo = COALESCE(?, id_externo), texto = COALESCE(?, texto),
         publicado_en = COALESCE(?, publicado_en), likes = COALESCE(?, likes), comentarios = COALESCE(?, comentarios), actualizado_en = ? WHERE id = ?`,
    ).run(x.vistas, x.duracion_s, x.id_externo, texto, x.publicado_en, x.likes, x.comentarios, t, existente.id);
    return { id: existente.id, reel: x, nuevo: false };
  }
  const id = nuevoId();
  db.prepare(
    `INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, vistas, duracion_s, id_externo, texto, publicado_en, likes, comentarios, creado_en, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, ids.marca_id, ids.persona_id, cuenta_id, x.url, x.vistas, x.duracion_s, x.id_externo, texto, x.publicado_en, x.likes, x.comentarios, t, t);
  return { id, reel: x, nuevo: true };
}

/**
 * Motor `descargar` en modo `fotogramas` (contracts/motores.md): cada salida/competencia-<id>.jpg pasa a
 * datos/posteres/ (temporal + renombrar) y se anota su origen. Un fallo del motor no tumba la búsqueda.
 */
async function sacarFotogramas(db: Database.Database, marca_id: string, trabajo_id: string, items: { id: string; video_url: string | null; imagen_url: string | null }[]): Promise<{ video: number; imagen: number }> {
  const cuenta = { video: 0, imagen: 0 };
  if (!items.length) return cuenta;
  let r: Awaited<ReturnType<typeof ejecutarMotor>>;
  try {
    r = await ejecutarMotor({ motor: "descargar", trabajo_id, marca_id, subcarpeta: "fotogramas", entradas: {}, opciones: { modo: "fotogramas", items } });
  } catch (e) {
    const persona = db.prepare("SELECT persona_id FROM video_competencia WHERE id = ?").get(items[0].id) as { persona_id: string };
    registrarError(db, { marca_id, persona_id: persona.persona_id, sitio: "competencia.fotogramas", texto: (e as Error)?.message ?? String(e) });
    return cuenta;
  }
  const fotogramas = (r.datos.fotogramas ?? {}) as Record<string, unknown>;
  for (const { id } of items) {
    const origen = fotogramas[id];
    const destino = rutaPoster("competencia", id);
    const jpg = path.join(r.carpeta, "salida", `competencia-${id}.jpg`);
    if ((origen !== "video" && origen !== "imagen") || !destino || !fs.existsSync(jpg)) continue;
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    const temporal = `${destino}.${nuevoId()}.tmp`;
    fs.copyFileSync(jpg, temporal);
    fs.renameSync(temporal, destino);
    db.prepare("UPDATE video_competencia SET fotograma_origen = ? WHERE id = ?").run(origen, id);
    cuenta[origen]++;
  }
  return cuenta;
}

/** Trabajo `competencia_buscar` de la cola: la entrada la escribe POST /api/competencia/:id/buscar. */
export async function ejecutarBusqueda(db: Database.Database, ctx: ContextoTrabajo, entrada: { confirmar_tope?: boolean; dominio: { cuenta_competencia_id: string } }): Promise<ResultadoBusqueda> {
  const persona = db.prepare("SELECT persona_id FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { persona_id: string };
  const cuenta = leerCompetencia(db, ctx.marca_id, entrada.dominio.cuenta_competencia_id);
  // Código propio: `trab_err.no_encontrado` es el texto de los clips y taparía el mensaje en inglés.
  if (!cuenta) throw new ErrorApiLocal("cuenta_borrada", "Ya no existe esa cuenta de la competencia.", 404, { mensaje_en: "That competitor account no longer exists." });
  return buscarReels(db, { marca_id: ctx.marca_id, persona_id: persona.persona_id }, cuenta, { confirmarTope: entrada.confirmar_tope === true, avisar: ctx.avisar, trabajo_id: ctx.trabajo_id });
}

export function listarVideosCompetencia(db: Database.Database, marca_id: string, cuenta_id?: string): VideoCompetencia[] {
  const sql = `SELECT v.id, v.cuenta_competencia_id, v.url, v.vistas, v.veces_sobre_media, v.duracion_s, v.transcripcion, v.gancho_tipo, v.creado_en,
                       v.id_externo, v.texto, v.publicado_en, v.likes, v.comentarios, v.fotograma_origen,
                       CASE WHEN v.fotograma_origen IS NULL THEN NULL ELSE '/api/videos-competencia/' || v.id || '/fotograma' END AS fotograma_url,
                       c.red, c.usuario,
                       (SELECT e.id FROM estilo e WHERE e.marca_id = v.marca_id AND e.video_competencia_id = v.id AND e.eliminado_en IS NULL ORDER BY e.id LIMIT 1) AS estilo_id
                  FROM video_competencia v JOIN cuenta_competencia c ON c.id = v.cuenta_competencia_id
                WHERE v.marca_id = ? AND v.eliminado_en IS NULL AND c.eliminado_en IS NULL ${cuenta_id ? "AND v.cuenta_competencia_id = ?" : ""}
                ORDER BY v.veces_sobre_media IS NULL, v.veces_sobre_media DESC, v.id`;
  return (cuenta_id ? db.prepare(sql).all(marca_id, cuenta_id) : db.prepare(sql).all(marca_id)) as VideoCompetencia[];
}
