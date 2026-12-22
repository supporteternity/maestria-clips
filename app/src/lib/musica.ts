// Música de la marca (diseño docs/superpowers/specs/2026-12-14-f11-chat-y-musica-design.md, parte B).
// Pistas MP3, M4A o WAV (por bytes mágicos), de hasta 30 MB y de 5 s a 15 min (ffprobe), en datos/marca/musica/<id>.<ext>.
// Tabla `pista_musica` (migración 0014). Nada de aquí devuelve rutas del disco a la API: `ruta` solo sale de obtenerPista.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { lanzamientoMotor, raizProyecto } from "./motores";
import { DURACION_MAX_PISTA_S, DURACION_MIN_PISTA_S, MAXIMO_PISTA_BYTES, pistaRecomendada, type Energia, type PistaPublica } from "./musica-ui";
import { ENERGIAS } from "./replica";

export { MAXIMO_PISTA_BYTES, type PistaPublica };

const ejecutar = promisify(execFile);
export const MAXIMO_NOMBRE_PISTA = 80;

export interface FormatoAudio {
  ext: "mp3" | "m4a" | "wav";
  tipo: "audio/mpeg" | "audio/mp4" | "audio/wav";
}

/** Una pista entera (con su ruta relativa a datos), solo para el servidor: p. ej. para poner `entradas.musica`. */
export interface PistaMusica extends PistaPublica {
  ruta: string;
}

const ascii = (b: Uint8Array, desde: number, hasta: number) => Buffer.from(b.subarray(desde, hasta)).toString("latin1");

/**
 * Formato por los bytes del principio, sin mirar el nombre:
 * MP3 = «ID3» o sincronía de trama MPEG (0xFF y 3 bits altos a 1, capa distinta de 00: así un AAC suelto (ADTS) no pasa);
 * M4A = «ftyp» en el byte 4; WAV = «RIFF»…«WAVE».
 */
export function formatoAudio(b: Uint8Array): FormatoAudio | null {
  if (b.length >= 3 && ascii(b, 0, 3) === "ID3") return { ext: "mp3", tipo: "audio/mpeg" };
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0) return { ext: "mp3", tipo: "audio/mpeg" };
  if (b.length >= 8 && ascii(b, 4, 8) === "ftyp") return { ext: "m4a", tipo: "audio/mp4" };
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WAVE") return { ext: "wav", tipo: "audio/wav" };
  return null;
}

/** Tipo MIME por la extensión guardada (para servir el audio). */
export function tipoDeRuta(ruta: string): FormatoAudio["tipo"] {
  const ext = path.extname(ruta).toLowerCase();
  return ext === ".m4a" ? "audio/mp4" : ext === ".wav" ? "audio/wav" : "audio/mpeg";
}

/** Nombre visible: el del archivo sin carpetas ni extensión, sin espacios a los lados y de 80 como mucho. */
export function nombrePista(nombreArchivo: string): string {
  const base = path.basename(nombreArchivo.replace(/\\/g, "/"));
  const punto = base.lastIndexOf(".");
  const sinExt = (punto > 0 ? base.slice(0, punto) : punto === 0 ? "" : base).trim();
  return [...sinExt].slice(0, MAXIMO_NOMBRE_PISTA).join("").trim() || "Pista";
}

/** Duración con ffprobe si el archivo tiene pista de AUDIO; null si no la tiene o no se lee. */
export async function medirDuracionAudio(archivo: string): Promise<number | null> {
  try {
    const { stdout } = await ejecutar("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type:format=duration", "-of", "json", archivo], { timeout: 30_000 });
    const j = JSON.parse(stdout) as { streams?: { codec_type?: string }[]; format?: { duration?: string } };
    if (!j.streams?.some((s) => s.codec_type === "audio")) return null;
    const d = Number.parseFloat(j.format?.duration ?? "");
    return Number.isFinite(d) && d > 0 ? Math.round(d * 1000) / 1000 : null;
  } catch {
    return null;
  }
}

const COLUMNAS = "id, nombre, duracion_s, creado_en";

/** Las pistas vivas de la marca, la más nueva primero (sin ruta). */
export function listarPistas(db: Database.Database, marca_id: string): PistaPublica[] {
  return db
    .prepare(`SELECT ${COLUMNAS} FROM pista_musica WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en DESC, id DESC`)
    .all(marca_id) as PistaPublica[];
}

/** Lo que se mide de una pista: bpm (null sin pulso claro) y energía baja/media/alta (null si el motor no la da). */
export interface RitmoPista {
  bpm: number | null;
  energia: Energia | null;
}
const energiaOk = (v: unknown): Energia | null => ((ENERGIAS as readonly unknown[]).includes(v) ? (v as Energia) : null);

/**
 * Fase 7 · R3: bpm y energía de una pista con motores/reelkit/ritmo.py (ffmpeg + numpy). `undefined` si no se pudo
 * medir (sin Python, archivo ilegible): así se vuelve a intentar; bpm null si se midió y no tiene pulso claro.
 */
export async function medirRitmo(absoluta: string): Promise<RitmoPista | undefined> {
  try {
    const script = path.join(raizProyecto(), "motores", "reelkit", "ritmo.py");
    const { stdout } = await ejecutar(lanzamientoMotor().programa, [script, absoluta], { timeout: 60_000, windowsHide: true });
    const r = JSON.parse(stdout) as { bpm?: unknown; energia?: unknown };
    const bpm = typeof r.bpm === "number" && Number.isFinite(r.bpm) && r.bpm > 0 ? r.bpm : null;
    return { bpm, energia: energiaOk(r.energia) };
  } catch {
    return undefined;
  }
}

/** El ritmo de la pista, medido una sola vez: se guarda junto al archivo en `<archivo>.bpm.json`. Una caché de antes
 * (solo bpm) vale tal cual, con energía null. */
export async function ritmoDePista(absoluta: string, medir: (a: string) => Promise<RitmoPista | undefined> = medirRitmo): Promise<RitmoPista> {
  const cache = `${absoluta}.bpm.json`;
  const guardado = ritmoGuardado(absoluta);
  if (guardado) return guardado;
  const r = await medir(absoluta);
  if (r === undefined) return { bpm: null, energia: null };
  try {
    fs.writeFileSync(cache, JSON.stringify(r));
  } catch {
    // shortcut: sin poder escribir junto a la pista, se vuelve a medir en la próxima lista
  }
  return r;
}

/** El ritmo ya medido de una pista (su `<archivo>.bpm.json`), o null si aún no se midió. */
function ritmoGuardado(absoluta: string): RitmoPista | null {
  try {
    const c = JSON.parse(fs.readFileSync(`${absoluta}.bpm.json`, "utf8")) as { bpm?: unknown; energia?: unknown };
    if (c.bpm === null || typeof c.bpm === "number") return { bpm: c.bpm, energia: energiaOk(c.energia) };
  } catch {
    // sin medir todavía
  }
  return null;
}

/**
 * Réplica idéntica P5 (22-dic): la pista de la marca para un estilo «texto y música», que no puede salir sin música. La de
 * ritmo más parecido a audio.musica (pistaRecomendada, solo con lo ya medido: aquí no se mide nada) o, sin medidas, la
 * más reciente. null si la marca no tiene pistas.
 */
export function pistaParaTextoYMusica(db: Database.Database, marca_id: string, musica: unknown): string | null {
  const filas = db.prepare("SELECT id, ruta FROM pista_musica WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en DESC, id DESC").all(marca_id) as { id: string; ruta: string }[];
  const m = musica && typeof musica === "object" ? (musica as { bpm?: unknown; energia?: unknown }) : {};
  const pistas = filas.map((f) => ({ id: f.id, ...(ritmoGuardado(path.join(carpetaDatos(), f.ruta)) ?? { bpm: null, energia: null }) }));
  const bpm = typeof m.bpm === "number" ? m.bpm : null;
  return pistaRecomendada(bpm, pistas, energiaOk(m.energia))?.id ?? filas[0]?.id ?? null;
}

/** Las pistas vivas de la marca con su bpm y energía (GET /api/marca/musica). Mide, de una en una, las que no lo tienen. */
export async function listarPistasConBpm(db: Database.Database, marca_id: string, medir?: (a: string) => Promise<RitmoPista | undefined>): Promise<PistaPublica[]> {
  const rutas = new Map(
    (db.prepare("SELECT id, ruta FROM pista_musica WHERE marca_id = ? AND eliminado_en IS NULL").all(marca_id) as { id: string; ruta: string }[]).map((f) => [f.id, f.ruta]),
  );
  const out: PistaPublica[] = [];
  for (const p of listarPistas(db, marca_id)) {
    const ruta = rutas.get(p.id);
    out.push({ ...p, ...(ruta ? await ritmoDePista(path.join(carpetaDatos(), ruta), medir) : { bpm: null, energia: null }) });
  }
  return out;
}

/** Una pista viva de la marca, con su ruta relativa a datos; null si no existe, está borrada o es de otra marca. */
export function obtenerPista(db: Database.Database, marca_id: string, id: string): PistaMusica | null {
  const fila = db
    .prepare(`SELECT ${COLUMNAS}, ruta FROM pista_musica WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL`)
    .get(id, marca_id) as PistaMusica | undefined;
  return fila ?? null;
}

const MAL_FORMATO = {
  es: "Formato no admitido: la pista tiene que ser MP3, M4A o WAV.",
  en: "Format not supported: the track must be MP3, M4A or WAV.",
};

/** Valida y guarda una pista subida. Lanza ErrorApiLocal (400/413) sin dejar nada en disco ni en la base. */
export async function guardarPista(
  db: Database.Database,
  ctx: { marca_id: string; persona_id: string },
  archivo: { nombre: string; bytes: Uint8Array },
): Promise<PistaPublica> {
  if (archivo.bytes.length > MAXIMO_PISTA_BYTES) {
    throw new ErrorApiLocal("archivo_demasiado_grande", "La pista pasa de 30 MB. Sube una más ligera.", 413, {
      mensaje_en: "The track is larger than 30 MB. Upload a lighter one.",
      campo: "archivo",
    });
  }
  const formato = formatoAudio(archivo.bytes);
  if (!formato) throw new ErrorApiLocal("datos_invalidos", MAL_FORMATO.es, 400, { mensaje_en: MAL_FORMATO.en, campo: "archivo" });

  const id = nuevoId();
  const ruta = `marca/musica/${id}.${formato.ext}`;
  const absoluta = path.join(carpetaDatos(), ruta);
  fs.mkdirSync(path.dirname(absoluta), { recursive: true });
  fs.writeFileSync(absoluta, archivo.bytes);
  const quitar = () => fs.rmSync(absoluta, { force: true });

  const duracion = await medirDuracionAudio(absoluta);
  if (duracion === null) {
    quitar();
    throw new ErrorApiLocal("audio_ilegible", "No se puede leer el audio de la pista. Expórtala de nuevo en MP3, M4A o WAV.", 400, {
      mensaje_en: "The track audio cannot be read. Export it again as MP3, M4A or WAV.",
      campo: "archivo",
    });
  }
  if (duracion < DURACION_MIN_PISTA_S || duracion > DURACION_MAX_PISTA_S) {
    quitar();
    throw new ErrorApiLocal("duracion_invalida", "La pista tiene que durar entre 5 s y 15 min.", 400, {
      mensaje_en: "The track must last between 5 s and 15 min.",
      campo: "archivo",
    });
  }
  const ahora = ahoraIso();
  try {
    db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      id, ctx.marca_id, ctx.persona_id, nombrePista(archivo.nombre), ruta, duracion, ahora, ahora,
    );
  } catch (e) {
    quitar(); // sin fila, el archivo no se queda en el disco (revisión del 14-dic)
    throw e;
  }
  asignarPorCancion(db, ctx.marca_id, id, nombrePista(archivo.nombre));
  return { id, nombre: nombrePista(archivo.nombre), duracion_s: duracion, creado_en: ahora };
}

const llano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es").replace(/\s+/g, " ").trim();

/**
 * Mejoras 19-dic (música): una pista recién subida queda elegida en los estilos sin pista cuya canción del original
 * («Canción — Artista» o solo «Canción») se llama igual, sin mirar mayúsculas ni acentos.
 */
function asignarPorCancion(db: Database.Database, marca_id: string, pista_id: string, nombre: string): void {
  const buscado = llano(nombre);
  const filas = db.prepare("SELECT id, cancion_original FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL AND pista_id IS NULL AND cancion_original IS NOT NULL").all(marca_id) as { id: string; cancion_original: string }[];
  const poner = db.prepare("UPDATE estilo SET pista_id = ?, actualizado_en = ? WHERE id = ?");
  for (const f of filas) {
    if (llano(f.cancion_original) === buscado || llano(f.cancion_original.split(" — ")[0]) === buscado) poner.run(pista_id, ahoraIso(), f.id);
  }
}

/** Borrado lógico (el archivo se queda, como los demás de la marca). false si no existe, ya está borrada o es de otra marca. */
export function borrarPista(db: Database.Database, marca_id: string, id: string): boolean {
  const ahora = ahoraIso();
  const r = db.prepare("UPDATE pista_musica SET eliminado_en = ?, actualizado_en = ? WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").run(ahora, ahora, id, marca_id);
  return r.changes === 1;
}
