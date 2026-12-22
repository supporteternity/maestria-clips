// Vídeos en bruto y sus clips. Los archivos viven en datos/brutos/<id>/ (rutas relativas a datos/ en la base).
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { espacioLibre, AVISO_ARCHIVO_GRANDE_BYTES } from "./sistema";

const ejecutar = promisify(execFile);
const EXTENSIONES = new Set([".mp4", ".mov", ".m4v", ".mkv", ".webm"]);
const MAXIMO_EN_CARPETA = 200;

export interface BrutoPublico {
  id: string;
  origen: "archivo" | "youtube" | "url" | "grabacion";
  ruta: string | null;
  url: string | null;
  /** Nombre real del archivo subido (null en lo descargado por enlace y en lo subido antes de la migración 0006). */
  nombre: string | null;
  duracion_s: number | null;
  bytes: number | null;
  transcripcion_ruta: string | null;
  /** FR-016 (migración 0019): el guion del que salió (null si no se dijo al subirlo). */
  guion_id: string | null;
  /** FR-016: el tema de ese guion si sigue vivo (null sin guion o si se borró); lo enseña la tarjeta del bruto. */
  guion_tema: string | null;
  creado_en: string;
}

export interface ClipPublico {
  id: string;
  bruto_id: string;
  inicio_s: number;
  fin_s: number;
  puntuacion: number | null;
  ruta: string | null;
  creado_en: string;
}

const COLUMNAS_BRUTO =
  "id, origen, ruta, url, nombre, duracion_s, bytes, transcripcion_ruta, guion_id, " +
  "(SELECT g.tema FROM guion g WHERE g.id = bruto.guion_id AND g.eliminado_en IS NULL) AS guion_tema, creado_en";

/**
 * FR-016: el `guion_id` opcional de POST /api/brutos. Sin él (o null), null; si viene, tiene que ser un guion no borrado
 * de la marca, o 400 `datos_invalidos` con `campo: "guion_id"` (antes de copiar nada o de encolar la descarga).
 */
export function guionDelCuerpo(db: Database.Database, marca_id: string, valor: unknown): string | null {
  if (valor === undefined || valor === null) return null;
  const id = typeof valor === "string" ? valor.trim() : "";
  if (id && db.prepare("SELECT 1 FROM guion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id)) return id;
  throw new ErrorApiLocal("datos_invalidos", "Ese guion no existe o está borrado. Elige uno de tus guiones o sube el vídeo sin guion.", 400, {
    mensaje_en: "That script does not exist or was deleted. Choose one of your scripts or upload the video without a script.",
    campo: "guion_id",
  });
}

/** Ruta absoluta de un archivo guardado en la base (relativa a datos/). Nunca sale de datos/. */
export function rutaEnDatos(relativa: string | null): string | null {
  if (!relativa) return null;
  const datos = path.resolve(carpetaDatos());
  const absoluta = path.resolve(datos, relativa);
  return absoluta.startsWith(datos + path.sep) ? absoluta : null;
}

export function relativaADatos(absoluta: string): string {
  return path.relative(path.resolve(carpetaDatos()), path.resolve(absoluta)).split(path.sep).join("/");
}

/** Duración si el archivo tiene pista de VÍDEO (un audio suelto también tiene duración, pero no vale como bruto). */
export async function medirDuracion(archivo: string): Promise<number | null> {
  try {
    const { stdout } = await ejecutar("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_type:format=duration", "-of", "json", archivo], { timeout: 30_000 });
    const j = JSON.parse(stdout) as { streams?: { codec_type?: string }[]; format?: { duration?: string } };
    if (!j.streams?.some((s) => s.codec_type === "video")) return null;
    const d = Number.parseFloat(j.format?.duration ?? "");
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
}

const imagenMedida = new Map<string, { clave: string; s: number | null }>();

/**
 * Lo que dura la IMAGEN de un vídeo (primera pista de vídeo), con el mismo criterio que los motores
 * (`motor.duracion_imagen_s`): la de la pista, pero nunca más que la del archivo; si la pista no la dice, la del archivo.
 * Si el audio sigue tras la imagen, `bruto.duracion_s` (la del archivo) dice de más. null si ffprobe no lo lee o no hay
 * imagen. Se recuerda por archivo (ruta, tamaño y fecha): el GET del estudio no lanza ffprobe cada vez.
 */
export async function medirDuracionImagen(archivo: string): Promise<number | null> {
  let clave: string;
  try {
    const st = fs.statSync(archivo);
    clave = `${st.size}:${st.mtimeMs}`;
  } catch {
    return null;
  }
  const ya = imagenMedida.get(archivo);
  if (ya && ya.clave === clave) return ya.s;
  let s: number | null = null;
  try {
    const { stdout } = await ejecutar("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type,duration", "-of", "json", archivo], { timeout: 30_000 });
    const j = JSON.parse(stdout) as { streams?: { codec_type?: string; duration?: string }[]; format?: { duration?: string } };
    const imagen = j.streams?.find((x) => x.codec_type === "video");
    if (imagen) {
      const validas = [j.format?.duration, imagen.duration].map((v) => Number.parseFloat(v ?? "")).filter((d) => Number.isFinite(d) && d > 0);
      s = validas.length ? Math.round(Math.min(...validas) * 1000) / 1000 : null;
    }
  } catch {
    s = null;
  }
  if (imagenMedida.size > 200) imagenMedida.clear();
  imagenMedida.set(archivo, { clave, s });
  return s;
}

/** Enlace http(s) completo, sin espacios ni forma de opción; devuelve la URL limpia o null. */
export function urlHttpValida(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const url = valor.trim();
  if (!url || url.length > 2048 || /\s/.test(url) || url.startsWith("-")) return null;
  try {
    const u = new URL(url);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname ? url : null;
  } catch {
    return null;
  }
}

/** Un enlace de carpeta de Drive: el motor `descargar` baja un archivo y la carpeta no dice cuál es la versión. */
export function esCarpetaDeDrive(url: string): boolean {
  try {
    const u = new URL(url);
    return (u.hostname === "drive.google.com" || u.hostname === "docs.google.com") && /^\/drive\/(u\/\d+\/)?folders\//.test(u.pathname);
  } catch {
    return false;
  }
}

/** Copia un vídeo a datos/brutos/<id>/ y lo apunta en la base (con sus comprobaciones de disco y de que se lee como vídeo). */
export async function guardarBruto(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  origen: string,
  aceptarGrande: boolean,
  procedencia: { origen: "archivo" | "url"; url?: string; guion_id?: string | null } = { origen: "archivo" },
  /** El archivo ya está dentro de datos/ (subida por la app): se mueve en vez de copiarlo. */
  mover = false,
): Promise<BrutoPublico> {
  comprobarTamano(path.basename(origen), fs.statSync(origen).size, aceptarGrande, mover);
  const duracion = await medirDuracion(origen);
  if (duracion === null) {
    throw new ErrorApiLocal("video_ilegible", `No se puede leer «${path.basename(origen)}» como vídeo. Prueba con otro archivo o expórtalo de nuevo.`, 400, {
      mensaje_en: `"${path.basename(origen)}" cannot be read as a video. Try another file or export it again.`,
    });
  }
  const id = nuevoId();
  const destino = path.join(carpetaDatos(), "brutos", id, `original${path.extname(origen).toLowerCase()}`);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  // Copia propia (en APFS es un clon que no gasta disco): un enlace duro cambiaría si la persona re-exporta sobre su archivo.
  if (mover) fs.renameSync(origen, destino);
  else fs.copyFileSync(origen, destino, fs.constants.COPYFILE_FICLONE);
  const ahora = ahoraIso();
  // FR-016: el guion solo si sigue vivo en la marca (una descarga termina tarde y el guion pudo borrarse entretanto).
  db.prepare(
    `INSERT INTO bruto (id, marca_id, persona_id, origen, url, nombre, ruta, duracion_s, bytes, guion_id, creado_en, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT g.id FROM guion g WHERE g.id = ? AND g.marca_id = ? AND g.eliminado_en IS NULL), ?, ?)`,
  ).run(id, ids.marca_id, ids.persona_id, procedencia.origen, procedencia.url ?? null, procedencia.origen === "archivo" ? path.basename(origen) : null, relativaADatos(destino), duracion, fs.statSync(destino).size, procedencia.guion_id ?? null, ids.marca_id, ahora, ahora);
  return db.prepare(`SELECT ${COLUMNAS_BRUTO} FROM bruto WHERE id = ?`).get(id) as BrutoPublico;
}

/**
 * Disco y FR-046 (>5 GB) antes de guardar. `yaEnDisco`: los bytes ya ocupan el disco (subida recibida), no se vuelven a
 * pedir al espacio libre.
 */
function comprobarTamano(nombre: string, bytes: number, aceptarGrande: boolean, yaEnDisco = false): void {
  if (!yaEnDisco && bytes > espacioLibre()) {
    throw new ErrorApiLocal("sin_espacio", `«${nombre}» pesa ${(bytes / 1024 ** 3).toFixed(1)} GB y no cabe en el disco. Libera espacio o mueve la carpeta de datos a otro disco.`, 507);
  }
  if (bytes > AVISO_ARCHIVO_GRANDE_BYTES && !aceptarGrande) {
    // H36: en lenguaje de persona (la interfaz reenvía con `aceptar_grande` al confirmar; regla 41: también en inglés).
    const gb = (bytes / 1024 ** 3).toFixed(1);
    throw new ErrorApiLocal(
      "archivo_grande",
      `«${nombre}» pesa ${gb.replace(".", ",")} GB, más de 5 GB: tardará bastante y ocupará mucho. Si quieres guardarlo igualmente, vuelve a intentarlo aceptando el tamaño.`,
      409,
      { mensaje_en: `“${nombre}” is ${gb} GB, more than 5 GB: it will take a while and use a lot of space. If you want to save it anyway, try again accepting the size.` },
    );
  }
}

/** Sube un vídeo o una carpeta de vídeos del equipo. La descarga por enlace es otro camino: motor `descargar` (ruta /api/brutos con { url }). */
export async function subirBrutos(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  cuerpo: Record<string, unknown>,
): Promise<{ brutos: BrutoPublico[]; saltados: { nombre: string; motivo: string }[] }> {
  const archivo = cuerpo.archivo;
  const carpeta = cuerpo.carpeta;
  const dado = typeof archivo === "string" ? archivo : typeof carpeta === "string" ? carpeta : null;
  const campo = typeof archivo === "string" || typeof carpeta !== "string" ? "archivo" : "carpeta";
  if (!dado?.trim()) throw new ErrorApiLocal("datos_invalidos", "Indica el archivo o la carpeta de vídeos (ruta completa).", 400, { mensaje_en: "Choose the video file or folder (full path).", campo });
  if (!path.isAbsolute(dado)) throw new ErrorApiLocal("datos_invalidos", "Escribe la ruta completa, empezando por «/».", 400, { mensaje_en: "Type the full path, starting with \"/\".", campo });
  const procedencia = { origen: "archivo" as const, guion_id: guionDelCuerpo(db, ids.marca_id, cuerpo.guion_id) };
  const ruta = path.resolve(dado);
  let info: fs.Stats;
  try {
    info = fs.statSync(ruta);
  } catch {
    throw new ErrorApiLocal("no_encontrado", "No encuentro esa ruta en tu equipo.", 404);
  }
  if (typeof archivo === "string") {
    if (!info.isFile()) throw new ErrorApiLocal("no_encontrado", "Esa ruta no es un archivo.", 404);
    if (!EXTENSIONES.has(path.extname(ruta).toLowerCase())) {
      throw new ErrorApiLocal("formato_no_admitido", `«${path.basename(ruta)}» no es un formato de vídeo admitido (${[...EXTENSIONES].join(", ")}).`, 400, {
        mensaje_en: `"${path.basename(ruta)}" is not a supported video format (${[...EXTENSIONES].join(", ")}).`,
      });
    }
    return { brutos: [await guardarBruto(db, ids, ruta, cuerpo.aceptar_grande === true, procedencia)], saltados: [] };
  }
  if (!info.isDirectory()) throw new ErrorApiLocal("no_encontrado", "Esa ruta no es una carpeta.", 404);
  const brutos: BrutoPublico[] = [];
  const saltados: { nombre: string; motivo: string }[] = [];
  const nombres = fs.readdirSync(ruta).filter((n) => !n.startsWith(".")).sort();
  for (const nombre of nombres) {
    const completo = path.join(ruta, nombre);
    let esArchivo: boolean;
    try {
      esArchivo = fs.statSync(completo).isFile();
    } catch {
      // Un enlace roto (o algo que desapareció mientras se leía la carpeta): se salta, sin tumbar lo que ya se subió.
      saltados.push({ nombre, motivo: "No se puede leer (enlace roto o archivo que ya no está)" });
      continue;
    }
    if (!esArchivo) continue;
    if (!EXTENSIONES.has(path.extname(nombre).toLowerCase())) {
      saltados.push({ nombre, motivo: "No es un vídeo" });
      continue;
    }
    if (brutos.length >= MAXIMO_EN_CARPETA) {
      saltados.push({ nombre, motivo: `Se suben como máximo ${MAXIMO_EN_CARPETA} vídeos de una vez` });
      continue;
    }
    try {
      brutos.push(await guardarBruto(db, ids, completo, cuerpo.aceptar_grande === true, procedencia));
    } catch (e) {
      if (!(e instanceof ErrorApiLocal)) throw e;
      saltados.push({ nombre, motivo: e.message });
    }
  }
  return { brutos, saltados };
}

/** El nombre del archivo que manda el navegador, sin ruta ni caracteres de control; null si no sirve. */
export function nombreDeSubida(valor: string | null): string | null {
  const nombre = path.posix.basename((valor ?? "").replace(/\\/g, "/")).trim();
  if (!nombre || nombre.startsWith(".") || nombre.length > 200 || /[\x00-\x1f\x7f]/.test(nombre)) return null;
  return nombre;
}

/**
 * Front fácil · Fase 4a: el vídeo que se suelta en Editar llega en el cuerpo (binario). Se escribe en flujo a
 * datos/subidas/<id>/<nombre> (sin cargarlo en memoria) y se mueve a datos/brutos/<id>/ con `guardarBruto`. Si algo falla,
 * no queda nada a medias. `bytesDichos`: el Content-Length (si viene), para frenar antes de leer.
 */
export async function subirArchivo(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  cuerpo: ReadableStream<Uint8Array> | null,
  o: { nombre: string | null; bytesDichos: number | null; aceptarGrande: boolean; guion_id: unknown },
): Promise<BrutoPublico> {
  const nombre = nombreDeSubida(o.nombre);
  if (!nombre) throw new ErrorApiLocal("datos_invalidos", "Falta el nombre del archivo o no es válido.", 400, { mensaje_en: "The file name is missing or not valid.", campo: "nombre" });
  if (!EXTENSIONES.has(path.extname(nombre).toLowerCase())) {
    throw new ErrorApiLocal("formato_no_admitido", `«${nombre}» no es un formato de vídeo admitido (${[...EXTENSIONES].join(", ")}).`, 400, {
      mensaje_en: `"${nombre}" not supported video format (${[...EXTENSIONES].join(", ")}).`,
    });
  }
  const guion_id = guionDelCuerpo(db, ids.marca_id, o.guion_id);
  if (o.bytesDichos !== null) comprobarTamano(nombre, o.bytesDichos, o.aceptarGrande);
  if (!cuerpo) throw new ErrorApiLocal("datos_invalidos", "No ha llegado ningún archivo.", 400, { mensaje_en: "No file arrived.", campo: "archivo" });
  const carpeta = path.join(carpetaDatos(), "subidas", nuevoId());
  const temporal = path.join(carpeta, nombre);
  fs.mkdirSync(carpeta, { recursive: true });
  try {
    let recibidos = 0;
    const tope = Math.min(espacioLibre(), o.aceptarGrande ? Infinity : AVISO_ARCHIVO_GRANDE_BYTES);
    const contar = new Transform({
      transform(trozo: Buffer, _cod, seguir) {
        recibidos += trozo.length;
        // Sin Content-Length (o si miente), se corta en cuanto pasa del tope: el mismo aviso o «no cabe».
        if (recibidos > tope) {
          try {
            comprobarTamano(nombre, recibidos, o.aceptarGrande);
          } catch (e) {
            return seguir(e as Error);
          }
        }
        seguir(null, trozo);
      },
    });
    await pipeline(Readable.fromWeb(cuerpo as import("node:stream/web").ReadableStream<Uint8Array>), contar, fs.createWriteStream(temporal, { flags: "wx" }));
    if (recibidos === 0) throw new ErrorApiLocal("datos_invalidos", "El archivo llegó vacío.", 400, { mensaje_en: "The file arrived empty.", campo: "archivo" });
    return await guardarBruto(db, ids, temporal, o.aceptarGrande, { origen: "archivo", guion_id }, true);
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
  }
}

export function listarBrutos(db: Database.Database, marca_id: string): BrutoPublico[] {
  return db.prepare(`SELECT ${COLUMNAS_BRUTO} FROM bruto WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY id DESC`).all(marca_id) as BrutoPublico[];
}

/** `conBorrado`: también el bruto cuyo original se borró (lo que cuelga de un clip sigue necesitando su transcripción). */
export function leerBruto(db: Database.Database, marca_id: string, id: string, conBorrado = false): BrutoPublico | null {
  return (db.prepare(`SELECT ${COLUMNAS_BRUTO} FROM bruto WHERE id = ? AND marca_id = ?${conBorrado ? "" : " AND eliminado_en IS NULL"}`).get(id, marca_id) as BrutoPublico | undefined) ?? null;
}

/**
 * Mejoras 19-dic: borrar un vídeo subido borra SOLO su original (borrado suave del bruto y su archivo en disco). Clips,
 * ediciones, versiones y la transcripción se quedan. null si no existe; 409 si un trabajo suyo está en cola o en curso.
 */
export function borrarBruto(db: Database.Database, marca_id: string, id: string): BrutoPublico | null {
  const b = leerBruto(db, marca_id, id);
  if (!b) return null;
  const original = rutaEnDatos(b.ruta);
  // M7: también un trabajo que lee el original por su ruta, o una edición «ampliar» (F10: su dominio solo lleva clip_id).
  const ocupado = db
    .prepare(
      `SELECT 1 FROM trabajo WHERE marca_id = ? AND estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND json_valid(entrada_json) AND (
         json_extract(entrada_json, '$.dominio.bruto_id') = ?
         OR json_extract(entrada_json, '$.entradas.video') = ?
         OR json_extract(entrada_json, '$.recortar.entradas.video') = ?
         OR (json_extract(entrada_json, '$.recortar') IS NOT NULL
             AND json_extract(entrada_json, '$.dominio.clip_id') IN (SELECT id FROM clip WHERE marca_id = ? AND bruto_id = ?))
       ) LIMIT 1`,
    )
    .get(marca_id, id, original, original, marca_id, id);
  if (ocupado) {
    throw new ErrorApiLocal("bruto_ocupado", "Este vídeo tiene un trabajo en marcha. Espera a que acabe para borrarlo.", 409, {
      mensaje_en: "This video has a job running. Wait for it to finish before deleting it.",
    });
  }
  const ahora = ahoraIso();
  db.prepare("UPDATE bruto SET eliminado_en = ?, actualizado_en = ? WHERE id = ? AND marca_id = ?").run(ahora, ahora, id, marca_id);
  if (original) fs.rmSync(original, { force: true });
  return b;
}

export function listarClips(db: Database.Database, marca_id: string, bruto_id: string): ClipPublico[] {
  return db
    .prepare("SELECT id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en FROM clip WHERE marca_id = ? AND bruto_id = ? AND eliminado_en IS NULL ORDER BY inicio_s")
    .all(marca_id, bruto_id) as ClipPublico[];
}

/** Estado de un clip, calculado (la tabla clip no tiene columna estado): ¿tiene versiones vivas?, ¿alguna se publicó? */
export const ESTADOS_CLIP = ["sin_versiones", "con_versiones", "publicado"] as const;
export type EstadoClip = (typeof ESTADOS_CLIP)[number];

/** GET /api/clips (regla 42): clips no borrados de la marca, el más nuevo primero (los del mismo recorte, por su inicio). */
export function listarTodosLosClips(
  db: Database.Database,
  marca_id: string,
  filtro: { bruto_id?: string; estado?: EstadoClip } = {},
): (ClipPublico & { estado: EstadoClip; editado: boolean; edicion_numero: number | null })[] {
  const estado = `CASE
      WHEN EXISTS (SELECT 1 FROM version v JOIN publicacion p ON p.version_id = v.id
                   WHERE v.clip_id = c.id AND v.marca_id = c.marca_id AND p.estado = 'publicada' AND p.eliminado_en IS NULL) THEN 'publicado'
      WHEN EXISTS (SELECT 1 FROM version v WHERE v.clip_id = c.id AND v.marca_id = c.marca_id AND v.eliminado_en IS NULL) THEN 'con_versiones'
      ELSE 'sin_versiones' END`;
  const donde = ["c.marca_id = @marca_id", "c.eliminado_en IS NULL"];
  if (filtro.bruto_id !== undefined) donde.push("c.bruto_id = @bruto_id");
  const sql = `SELECT * FROM (
      SELECT c.id, c.bruto_id, c.inicio_s, c.fin_s, c.puntuacion, c.ruta, c.creado_en, ${estado} AS estado,
        EXISTS (SELECT 1 FROM edicion e WHERE e.clip_id = c.id AND e.eliminado_en IS NULL) AS editado,
        (SELECT e.numero FROM edicion e WHERE e.clip_id = c.id AND e.eliminado_en IS NULL ORDER BY e.numero LIMIT 1) AS edicion_numero
      FROM clip c WHERE ${donde.join(" AND ")}
    ) ${filtro.estado !== undefined ? "WHERE estado = @estado" : ""}
    ORDER BY creado_en DESC, inicio_s ASC, id ASC`;
  // editado: el clip es la salida de una edición (no vale como muestra de un estilo); edicion_numero, su «ed. N» (EV-2).
  return (db.prepare(sql).all({ marca_id, ...filtro }) as (ClipPublico & { estado: EstadoClip; editado: number; edicion_numero: number | null })[]).map((c) => ({ ...c, editado: c.editado === 1 }));
}

export function leerClip(db: Database.Database, marca_id: string, id: string): ClipPublico | null {
  return (
    (db.prepare("SELECT id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en FROM clip WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as ClipPublico | undefined) ??
    null
  );
}
