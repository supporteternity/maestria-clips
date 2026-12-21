// Lo que pasa en la base cuando termina un motor: transcripción de un bruto, clips de un recorte, versiones de un clip.
// Si algo falla aquí, el trabajo queda fallido (y con su error en Logs): no se dejan filas a medias.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { carpetaDatos } from "./base";
import { ejecutarMotor, ErrorMotorApp, carpetaTrabajo, type ResultadoMotor } from "./motores";
import { relativaADatos, guardarBruto, rutaEnDatos } from "./brutos";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import type { ContextoTrabajo } from "./cola";
import { edicionDeTrabajo, marcarEdicion, estiloDeClip } from "./ediciones";
import { alTerminarVersiones } from "./central/bandeja";
import { ORIGENES_GANCHO, type OrigenGancho } from "./ganchos-aprenden";
import { encolarParecido, guardarParecido } from "./parecido";

export type Dominio = Record<string, string>;

// ── Contrato motores → app (P16): lo que la app lee de cada motor se comprueba antes de tocar la base o los archivos.
// Una salida que no cumple termina en `resultado_invalido` (trabajo fallido, error en Logs), nunca en datos a medias.
const invalido = (mensaje: string, detalle: string): never => {
  throw new ErrorMotorApp("resultado_invalido", mensaje, detalle);
};
const esNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const esTexto = (v: unknown): v is string => typeof v === "string";
const FORMATOS_VERSION = new Set(["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"]);

/** Un archivo que el motor dice haber dejado: dentro de su carpeta y que exista. */
function archivoDelMotor(carpeta: string, relativa: unknown, que: string): string {
  if (!esTexto(relativa) || !relativa) return invalido(`El motor no dijo dónde dejó ${que}.`, JSON.stringify(relativa));
  const base = path.resolve(carpeta);
  const abs = path.resolve(base, relativa);
  if (!abs.startsWith(base + path.sep) || !fs.existsSync(abs)) return invalido(`El motor no dejó ${que} donde dijo.`, relativa);
  return abs;
}

/** transcripcion.json de «transcribir»: objeto con `palabras: [{ texto, inicio, fin }]` (puede ir vacía: Whisper no oyó nada). */
function leerTranscripcion(ruta: string): { texto?: unknown } {
  let t: unknown;
  try {
    t = JSON.parse(fs.readFileSync(ruta, "utf8"));
  } catch (e) {
    return invalido("La transcripción que devolvió el motor no es un JSON válido.", (e as Error).message);
  }
  if (!t || typeof t !== "object" || Array.isArray(t)) return invalido("La transcripción que devolvió el motor no tiene la forma esperada.", "no es un objeto");
  const palabras = (t as { palabras?: unknown }).palabras;
  if (!Array.isArray(palabras)) return invalido("La transcripción que devolvió el motor no trae las palabras.", "falta palabras");
  palabras.forEach((p, i) => {
    const w = p as { texto?: unknown; inicio?: unknown; fin?: unknown } | null;
    if (!w || !esTexto(w.texto) || !esNumero(w.inicio) || !esNumero(w.fin)) invalido("La transcripción que devolvió el motor tiene palabras sin texto o sin tiempos.", `palabra ${i}: ${JSON.stringify(p)}`);
  });
  return t as { texto?: unknown };
}

/**
 * datos.clips de «recortar»: [{ inicio, fin, puntuacion, archivo }], con fin > inicio y el vídeo en su carpeta. La
 * puntuación puede ser null (el clip T1 de `opciones.tramo`, que no se puntúa).
 */
export function leerClips(r: ResultadoMotor): { inicio: number; fin: number; puntuacion: number | null; ruta: string }[] {
  const clips = r.datos.clips;
  if (!Array.isArray(clips)) return invalido("El motor de recorte no devolvió la lista de clips.", JSON.stringify(clips) ?? "sin clips");
  return clips.map((c, i) => {
    const x = c as { inicio?: unknown; fin?: unknown; puntuacion?: unknown; archivo?: unknown } | null;
    if (!x || !esNumero(x.inicio) || !esNumero(x.fin) || !(esNumero(x.puntuacion) || x.puntuacion === null) || x.inicio < 0 || x.fin <= x.inicio) {
      return invalido("El motor de recorte devolvió un clip sin inicio, fin o puntuación válidos.", `clip ${i}: ${JSON.stringify(c)}`);
    }
    return { inicio: x.inicio, fin: x.fin, puntuacion: x.puntuacion, ruta: archivoDelMotor(r.carpeta, x.archivo, `el vídeo del clip ${i + 1}`) };
  });
}

/** datos.versiones de «versiones»: al menos una, cada una con un formato conocido, su vídeo y su huella (lista de textos).
 *  Decisión 3.6: también el gancho que el motor quemó en el vídeo y su aspecto (null si no hay o no valen). */
function leerVersiones(r: ResultadoMotor): { ruta: string; formato: string; huella_dhash: string[]; gancho: string | null; gancho_aspecto: string | null }[] {
  const versiones = r.datos.versiones;
  if (!Array.isArray(versiones) || !versiones.length) return invalido("El motor de versiones no devolvió ninguna versión.", JSON.stringify(versiones) ?? "sin versiones");
  return versiones.map((v, i) => {
    const x = v as { formato?: unknown; archivo?: unknown; huella_dhash?: unknown; gancho?: unknown; gancho_aspecto?: unknown } | null;
    if (!x || !esTexto(x.formato) || !FORMATOS_VERSION.has(x.formato) || !Array.isArray(x.huella_dhash) || !x.huella_dhash.every(esTexto)) {
      return invalido("El motor de versiones devolvió una versión sin formato o sin huella válidos.", `versión ${i}: ${JSON.stringify(v)}`);
    }
    const gancho = esTexto(x.gancho) && x.gancho.trim() && x.gancho.trim().length <= 120 ? x.gancho.trim() : null;
    const gancho_aspecto = gancho && (x.gancho_aspecto === "classic" || x.gancho_aspecto === "maestria") ? x.gancho_aspecto : gancho ? "maestria" : null;
    return { formato: x.formato, huella_dhash: x.huella_dhash as string[], gancho, gancho_aspecto, ruta: archivoDelMotor(r.carpeta, x.archivo, `el vídeo de la versión ${i + 1}`) };
  });
}
type Gancho = (db: Database.Database, ctx: ContextoTrabajo, dominio: Dominio, r: ResultadoMotor, ids: { persona_id: string }) => Promise<void>;

const alTerminar: Record<string, Gancho> = {
  parecido: guardarParecido, // R8 (lib/parecido.ts)
  async descargar(db, ctx, d, r, ids) {
    const video = r.archivos.find((a) => a.tipo === "video");
    if (!video) throw new ErrorMotorApp("resultado_invalido", "El motor de descarga no devolvió el vídeo.");
    let bruto;
    try {
      bruto = await guardarBruto(db, { marca_id: ctx.marca_id, persona_id: ids.persona_id }, video.ruta_absoluta, d.aceptar_grande === "si", { origen: "url", url: d.url, guion_id: d.guion_id }); // FR-046 (H18); FR-016
    } catch (e) {
      // P3-3: si no se guarda por grande (más de 5 GB sin aceptar) o porque no cabe, lo bajado no sirve y ocupa mucho: fuera la
      // carpeta de ESTE trabajo (datos/trabajos/<id>), nunca nada del dueño. Al aceptar, la descarga vuelve a empezar.
      const codigo = (e as { codigo?: unknown })?.codigo;
      if (codigo === "archivo_grande" || codigo === "sin_espacio") borrarCarpetaDelTrabajo(ctx.trabajo_id, video.ruta_absoluta);
      throw e;
    }
    r.datos.bruto_id = bruto.id; // el que pidió la descarga recibe aquí el id del bruto nuevo
  },

  async transcribir(db, ctx, d, r) {
    const origen = r.archivos.find((a) => a.ruta.endsWith("transcripcion.json"));
    if (!origen) throw new ErrorMotorApp("resultado_invalido", "El motor de transcripción no devolvió la transcripción.");
    const transcripcion = leerTranscripcion(origen.ruta_absoluta);
    // La muestra de un estilo recién añadido (regla 26): la transcripción va a la carpeta del estilo, que sigue en borrador.
    if (d.estilo_id) {
      const e = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(d.estilo_id, ctx.marca_id) as { carpeta: string } | undefined;
      const carpetaEstilo = e ? rutaEnDatos(e.carpeta) : null;
      if (!carpetaEstilo) throw new ErrorMotorApp("resultado_invalido", "El estilo que se estaba transcribiendo ya no existe.");
      fs.mkdirSync(carpetaEstilo, { recursive: true });
      fs.copyFileSync(origen.ruta_absoluta, path.join(carpetaEstilo, "transcripcion.json"));
      db.prepare("UPDATE estilo SET actualizado_en = ? WHERE id = ? AND marca_id = ?").run(ahoraIso(), d.estilo_id, ctx.marca_id);
      return;
    }
    const destino = path.join(carpetaDatos(), "brutos", d.bruto_id, "transcripcion.json");
    fs.copyFileSync(origen.ruta_absoluta, destino);
    db.prepare("UPDATE bruto SET transcripcion_ruta = ?, actualizado_en = ? WHERE id = ? AND marca_id = ?").run(relativaADatos(destino), ahoraIso(), d.bruto_id, ctx.marca_id);
    // Un bruto bajado por url que es un vídeo de la competencia: su transcripción es la que necesita «estructura».
    const url = (db.prepare("SELECT url FROM bruto WHERE id = ? AND marca_id = ?").get(d.bruto_id, ctx.marca_id) as { url: string | null } | undefined)?.url;
    if (url) {
      const texto = String(transcripcion.texto ?? "").trim();
      if (texto) db.prepare("UPDATE video_competencia SET transcripcion = ?, actualizado_en = ? WHERE url = ? AND marca_id = ? AND eliminado_en IS NULL").run(texto, ahoraIso(), url, ctx.marca_id);
    }
  },

  async recortar(db, ctx, d, r, ids) {
    const clips = leerClips(r);
    const ahora = ahoraIso();
    // Mejoras 19-dic: «Vídeo completo» añade su clip y deja los que ya había.
    const completo = d.completo === "si";
    const ids_nuevos: string[] = [];
    db.transaction(() => {
      if (!completo) {
        // Una pasada nueva sustituye a los clips anteriores sin trabajo hecho (las versiones ya hechas siguen apuntando a su clip).
        // H7: el clip con una edición terminada o con una versión en una publicación no se borra: sigue en la lista.
        db.prepare(
          `UPDATE clip SET eliminado_en = ?, actualizado_en = ?
            WHERE bruto_id = ? AND marca_id = ? AND eliminado_en IS NULL
              AND NOT EXISTS (SELECT 1 FROM trabajo t WHERE t.marca_id = clip.marca_id AND t.tipo = 'reelkit' AND t.estado = 'hecho'
                               AND json_extract(t.resultado_json, '$.datos.clip_id') = clip.id)
              AND NOT EXISTS (SELECT 1 FROM version v JOIN publicacion p ON p.version_id = v.id
                               WHERE v.clip_id = clip.id AND v.marca_id = clip.marca_id AND p.eliminado_en IS NULL)`,
        ).run(ahora, ahora, d.bruto_id, ctx.marca_id);
      }
      for (const c of clips) {
        const id = nuevoId();
        ids_nuevos.push(id);
        db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
          id,
          ctx.marca_id,
          ids.persona_id,
          d.bruto_id,
          c.inicio,
          c.fin,
          c.puntuacion,
          relativaADatos(c.ruta),
          ahora,
          ahora,
        );
      }
    })();
    if (completo) r.datos.clip_id = ids_nuevos[0]; // la pantalla abre ese clip para editarlo con estilos
  },

  async reelkit(db, ctx, d, r, ids) {
    const ahora = ahoraIso();
    if (d.validar_estilo_id) {
      // H44: validado_en = cuándo EMPEZÓ esta validación (creado_en de su trabajo), no cuándo acabó. Lo que cambie en la carpeta
      // durante el render queda con fecha posterior y cuenta como no probado (ver fallaDejaRoto).
      const inicio = (db.prepare("SELECT creado_en FROM trabajo WHERE id = ?").get(ctx.trabajo_id) as { creado_en: string } | undefined)?.creado_en ?? ahora;
      db.prepare("UPDATE estilo SET estado = 'validado', validado_en = ?, actualizado_en = ? WHERE id = ? AND marca_id = ?").run(inicio, ahora, d.validar_estilo_id, ctx.marca_id);
      // Regla 49: el render de la prueba se queda en la carpeta del estilo (prueba.mp4) para enseñarlo en su ficha.
      const prueba = r.archivos.find((a) => a.tipo === "video");
      const fila = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ?").get(d.validar_estilo_id, ctx.marca_id) as { carpeta: string | null } | undefined;
      const carpeta = rutaEnDatos(fila?.carpeta ?? null);
      if (prueba && carpeta) fs.copyFileSync(prueba.ruta_absoluta, path.join(carpeta, "prueba.mp4"));
      if (prueba && carpeta) encolarParecido(db, { marca_id: ctx.marca_id, persona_id: ids.persona_id }, d.validar_estilo_id); // R8: nota de parecido
      return;
    }
    // Versiones v2 (diseño 2026-12-13 §6): la edición con nombre de este trabajo (si la hay) se cierra aquí: hecha con su clip,
    // o fallida si lo que devolvió el motor no vale (los fallos del propio motor los cierra alFallar).
    const edicion = edicionDeTrabajo(db, ctx.marca_id, ctx.trabajo_id);
    try {
      const video = r.archivos.find((a) => a.tipo === "video");
      if (!video) throw new ErrorMotorApp("resultado_invalido", "El motor de edición no devolvió el vídeo.");
      const origen = db.prepare("SELECT bruto_id, inicio_s, fin_s FROM clip WHERE id = ? AND marca_id = ?").get(d.clip_id, ctx.marca_id) as { bruto_id: string; inicio_s: number; fin_s: number } | undefined;
      if (!origen) throw new ErrorMotorApp("resultado_invalido", "El clip que se editó ya no existe.");
      // El clip editado es un clip nuevo: «versiones» lo usa sin cambios y el original no se toca. Su tramo del bruto es el
      // del recorte de la edición (estado.json; también el de un clip ampliado, F10); sin recorte, el del clip original.
      const tramo = (edicion && recorteDeEdicion(edicion.carpeta)) ?? { inicio_s: origen.inicio_s, fin_s: origen.fin_s };
      const id = nuevoId();
      db.transaction(() => {
        db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
          id, ctx.marca_id, ids.persona_id, origen.bruto_id, tramo.inicio_s, tramo.fin_s, relativaADatos(video.ruta_absoluta), ahora, ahora,
        );
        // Hueco para el control de calidad (Q1): si el motor devuelve datos.calidad, se guarda tal cual en calidad_json.
        const calidad = r.datos.calidad;
        if (edicion) marcarEdicion(db, edicion.id, { estado: "hecha", clip_id: id, ...(calidad !== undefined && calidad !== null ? { calidad } : {}) });
      })();
      r.datos.clip_id = id;
    } catch (e) {
      if (edicion) marcarEdicion(db, edicion.id, { estado: "fallida" });
      throw e;
    }
  },

  async versiones(db, ctx, d, r, ids) {
    const versiones = leerVersiones(r);
    // Cada versión pasa por «limpiar» (fuera metadatos) antes de guardarse como lista para publicar.
    const limpias: { ruta: string; formato: string; huella: string[]; gancho: string | null; gancho_aspecto: string | null }[] = [];
    for (const [i, v] of versiones.entries()) {
      ctx.avisar(0.9 + (0.1 * i) / versiones.length, `quitando metadatos de la versión ${i + 1}`);
      const l = await ejecutarMotor({
        motor: "limpiar",
        trabajo_id: ctx.trabajo_id,
        subcarpeta: `limpiar_${i + 1}`, // dentro de la carpeta de este trabajo: no quedan carpetas sueltas
        marca_id: ctx.marca_id,
        entradas: { video: v.ruta },
      });
      limpias.push({ ruta: relativaADatos(l.archivos[0].ruta_absoluta), formato: v.formato, huella: v.huella_dhash, gancho: v.gancho, gancho_aspecto: v.gancho_aspecto });
    }
    const ahora = ahoraIso();
    // Auditoría m2 (diseño 2026-12-13 §2): las versiones de un clip editado llevan el estilo de su edición (null si no lo hay).
    const estilo_id = estiloDeClip(db, ctx.marca_id, d.clip_id);
    // Decisión 3.6: de dónde salió el gancho quemado (lo decide quien encola o, con «Ganchos que aprenden», el propio trabajo).
    const origen = ORIGENES_GANCHO.includes(d.gancho_origen as OrigenGancho) ? d.gancho_origen : null;
    db.transaction(() => {
      // Una pasada nueva sustituye a las versiones anteriores del clip, salvo las que ya se publicaron o están en una publicación.
      db.prepare(
        `UPDATE version SET eliminado_en = ?, actualizado_en = ?
          WHERE clip_id = ? AND marca_id = ? AND eliminado_en IS NULL
            AND id NOT IN (SELECT version_id FROM publicacion WHERE version_id IS NOT NULL AND eliminado_en IS NULL)`,
      ).run(ahora, ahora, d.clip_id, ctx.marca_id);
      for (const l of limpias) {
        db.prepare(
          "INSERT INTO version (id, marca_id, persona_id, clip_id, estilo_id, formato, huella_dhash, ruta, limpio, gancho_pantalla, gancho_origen, gancho_aspecto, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)",
        ).run(nuevoId(), ctx.marca_id, ids.persona_id, d.clip_id, estilo_id, l.formato, JSON.stringify(l.huella), l.ruta, l.gancho, l.gancho ? origen : null, l.gancho_aspecto, ahora, ahora);
      }
    })();
    // v2 (B4): evento «editado» del clip para metas y KPIs del central (solo en modo central).
    alTerminarVersiones(db, { trabajo_id: ctx.trabajo_id, cliente_id: ctx.marca_id, persona_id: ids.persona_id, clip_id: d.clip_id });
  },
};

/**
 * F10 (ampliar un clip ±10 s): lo que hace un trabajo de reelkit ANTES de su render cuando la edición se sale del clip
 * base. Va en `entrada.recortar` del trabajo; `guardar_en` es ediciones/<id>/clip.mp4, el vídeo base de la edición.
 */
export interface PasoRecortar {
  entradas: Record<string, string>;
  opciones: { tramo: { inicio: number; fin: number } };
  guardar_en: string;
}

/**
 * Corta el tramo del bruto con el motor «recortar» (`opciones.tramo`, subcarpeta recortar/ del mismo trabajo: un solo
 * trabajo y un solo progreso) y deja el clip T1 en `guardar_en`. Devuelve su ruta: el vídeo que recibe reelkit. No toca la
 * base: el T1 no es un clip de la lista, es el vídeo base de la edición.
 */
export async function recortarTramo(ctx: ContextoTrabajo, p: PasoRecortar, alProgreso: (progreso: number, paso: string) => void): Promise<string> {
  const ediciones = path.resolve(carpetaDatos(), "ediciones");
  const destino = path.resolve(p.guardar_en);
  if (!destino.startsWith(ediciones + path.sep)) throw new ErrorMotorApp("entrada_invalida", "El clip ampliado tiene que guardarse en la carpeta de su edición.", p.guardar_en);
  const r = await ejecutarMotor({
    motor: "recortar",
    trabajo_id: ctx.trabajo_id,
    subcarpeta: "recortar",
    marca_id: ctx.marca_id,
    entradas: p.entradas,
    opciones: p.opciones,
    alProgreso: (ev) => alProgreso(ev.progreso, ev.paso),
  });
  const clips = leerClips(r);
  if (clips.length !== 1) return invalido("El motor de recorte tenía que devolver un solo clip (el tramo pedido).", `${clips.length} clips`);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.rmSync(destino, { force: true });
  try {
    fs.linkSync(clips[0].ruta, destino); // sin gastar disco: la carpeta del trabajo se puede limpiar y el enlace sigue
  } catch {
    fs.copyFileSync(clips[0].ruta, destino);
  }
  return destino;
}

/** El recorte (reloj del bruto) que guarda estado.json en la carpeta de una edición; null si no hay o no vale. */
function recorteDeEdicion(carpetaRelativa: string): { inicio_s: number; fin_s: number } | null {
  const carpeta = rutaEnDatos(carpetaRelativa);
  if (!carpeta) return null;
  try {
    const r = (JSON.parse(fs.readFileSync(path.join(carpeta, "estado.json"), "utf8")) as { recorte?: { inicio_s?: unknown; fin_s?: unknown } } | null)?.recorte;
    return r && esNumero(r.inicio_s) && esNumero(r.fin_s) && r.fin_s > r.inicio_s ? { inicio_s: r.inicio_s, fin_s: r.fin_s } : null;
  } catch {
    return null;
  }
}

/** Borra datos/trabajos/<trabajo_id> solo si es eso de verdad (id con forma de id, dentro de datos/trabajos) y si contiene `archivo`. */
function borrarCarpetaDelTrabajo(trabajo_id: unknown, archivo: string): void {
  if (typeof trabajo_id !== "string" || !/^[0-9A-Za-z]+$/.test(trabajo_id)) return;
  const trabajos = path.resolve(carpetaDatos(), "trabajos");
  const carpeta = path.resolve(carpetaTrabajo(trabajo_id));
  if (path.dirname(carpeta) !== trabajos || !path.resolve(archivo).startsWith(carpeta + path.sep)) return;
  fs.rmSync(carpeta, { recursive: true, force: true });
}

/** Lo que escribe la propia validación en la carpeta del estilo (regla 49): no es un cambio del dueño. */
const SALIDAS_DE_LA_VALIDACION = new Set(["prueba.mp4"]);

/** La fecha (ms) más reciente de los archivos de la carpeta del estilo, subcarpetas incluidas. Los enlaces no se siguen. */
function ultimoCambioEnCarpeta(carpeta: string): number {
  let ultimo = 0;
  const pendientes = [carpeta];
  while (pendientes.length) {
    const dir = pendientes.pop()!;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) pendientes.push(ruta);
      else if (e.isFile() && !(dir === carpeta && SALIDAS_DE_LA_VALIDACION.has(e.name))) ultimo = Math.max(ultimo, fs.lstatSync(ruta).mtimeMs);
    }
  }
  return ultimo;
}

/**
 * H44: ¿un fallo al probar este estilo le quita lo que ya tenía? Solo si no estaba validado (primera prueba o ya roto) o si algo
 * de su carpeta (spec.json, muestra, transcripción, capturas…) cambió después de que EMPEZARA la última validación buena: eso
 * nunca se probó y no se deja usable. Un estilo validado sin cambios sigue validado: el fallo queda en el trabajo (fallido, con
 * su motivo) y en Errores.
 * validado_en va en segundos (truncados): cualquier fecha estrictamente posterior cuenta como cambio. Si algo se tocó en ese
 * mismo segundo justo antes de empezar, cuenta también: se prefiere dar por roto a dar por probado lo que no lo está.
 */
function fallaDejaRoto(fila: { estado: string; validado_en: string | null; carpeta: string | null } | undefined): boolean {
  if (!fila || fila.estado !== "validado" || !fila.validado_en) return true;
  const carpeta = rutaEnDatos(fila.carpeta);
  if (!carpeta) return true;
  try {
    if (!fs.existsSync(path.join(carpeta, "spec.json"))) return true; // sin spec.json no hay nada que siga siendo válido
    return ultimoCambioEnCarpeta(carpeta) > Date.parse(fila.validado_en);
  } catch {
    return true;
  }
}

/**
 * Lo que pasa en la base cuando un motor falla: probar un estilo y que el render falle → el estilo queda roto (salvo H44); y
 * la edición con nombre de un render de reelkit (Versiones v2) queda fallida.
 */
export function alFallar(db: Database.Database, ctx: ContextoTrabajo, tipo: string, d: Dominio): void {
  if (tipo === "reelkit") {
    const edicion = edicionDeTrabajo(db, ctx.marca_id, ctx.trabajo_id);
    if (edicion) marcarEdicion(db, edicion.id, { estado: "fallida" });
  }
  if (tipo === "reelkit" && d.validar_estilo_id) {
    const fila = db.prepare("SELECT estado, validado_en, carpeta FROM estilo WHERE id = ? AND marca_id = ?").get(d.validar_estilo_id, ctx.marca_id) as
      | { estado: string; validado_en: string | null; carpeta: string | null }
      | undefined;
    if (!fallaDejaRoto(fila)) return;
    db.prepare("UPDATE estilo SET estado = 'roto', actualizado_en = ? WHERE id = ? AND marca_id = ?").run(ahoraIso(), d.validar_estilo_id, ctx.marca_id);
  }
}

export function gancho(tipo: string): Gancho | undefined {
  return alTerminar[tipo];
}
