// Diseño 2026-12-14 broll: B-roll en los reels. El estilo guarda la gramática (`broll`: cada cuánto y de qué fuentes) y,
// al editar cada clip, Claude elige los planos con la transcripción de esa persona; la app los resuelve: stock de Pexels
// (Pixabay o Pexels, gratis; caché en datos/broll/<banco>/), un tramo de otro bruto de la misma persona o la captura de una
// página oficial del clip (FR-043, ya buscada; sale como JPG vertical con la página entera sobre ella misma difuminada). Cada plano sale en
// 1080×1920 con un fotograma clave por segundo (HyperFrames congela vídeos con claves muy separadas) en
// <carpeta del spec>/broll/broll_<n>.mp4, y el spec lleva `broll_clip` para el motor (engine/broll.py).
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type Database from "better-sqlite3";
import { carpetaDatos } from "./base";
import { pedirJsonAClaude } from "./ia";
import { leerSecreto, simulando } from "./conexiones";
import { crearClientePexels } from "@/integraciones/pexels/cliente";
import { crearClientePixabay } from "@/integraciones/pixabay/cliente";
import { limpiarBrollClip, validarBrollEstilo, type PlanoBroll } from "./broll-reglas";
import { DUR_APOYO, numeroLibre, REF_STOCK } from "./edicion-cambios";
import { finDelGanchoEnClip } from "./graficos";
import { leerPaginas, rutaCapturaPagina } from "./paginas";

export { limpiarBrollClip, validarBrollEstilo };

const ejecutar = promisify(execFile);
const MAX_BRUTOS = 6;
const VERTICAL = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30";

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

interface Palabra {
  texto: string;
  inicio: number;
  fin: number;
}

/** Página oficial del clip con captura (FR-043), para B-roll. */
export interface CapturaCandidata {
  id: string;
  nombre: string;
  frase: string;
}

export interface BrutoCandidato {
  id: string;
  duracion: number;
  miniaturas: string[];
}

/** El prompt para Claude: transcripción con tiempos, fuentes del estilo, brutos candidatos (con sus miniaturas), capturas y ritmo. */
export function promptBroll(g: { cada_s: number; fuentes: string[] }, palabras: Palabra[], duracion: number, desde: number, brutos: BrutoCandidato[], capturas: CapturaCandidata[] = []): string {
  const usa = (f: string) => g.fuentes.includes(f);
  return [
    "Eres editor de reels verticales que retienen. Eliges planos de recurso (B-roll) de 0,8 a 4 s que cortan a la persona mientras sigue hablando (su voz y sus subtítulos siguen encima). Cada plano enseña lo que dice en ese momento.",
    `Clip de ${duracion.toFixed(1)} s. Transcripción (segundo y palabra):`,
    palabras.map((p) => `[${p.inicio.toFixed(2)}] ${p.texto}`).join(" ").slice(0, 8000),
    "",
    "Fuentes que puedes usar:",
    ...(usa("stock") ? ['- stock: vídeo de stock (Pixabay o Pexels). Pon en «buscar» 2–4 palabras en inglés de lo que se tiene que ver (p. ej. "city night skyline", "counting money", "luxury car driving").'] : []),
    ...(usa("bruto") && brutos.length
      ? ["- bruto: un tramo de otro vídeo de la misma persona. Pon «bruto_id» y «desde» (segundo del bruto). Mira sus miniaturas con Read y úsalo solo si de verdad enseña algo distinto de la persona hablando (un sitio, un objeto, una acción).", ...brutos.map((b) => `  · ${b.id} (${b.duracion.toFixed(1)} s): ${b.miniaturas.join(", ")}`)]
      : []),
    ...(usa("captura") && capturas.length
      ? ["- captura: la captura de la página oficial de algo que se nombra en el clip (sale entera, con zoom suave). Pon «captura» con su id y «t» justo cuando la persona la nombra:", ...capturas.map((c) => `  · ${c.id} · ${c.nombre}: «${c.frase}»`)]
      : []),
    "",
    "Reglas:",
    '1. Devuelve SOLO un JSON: {"broll": [{"t", "dur", "fuente", "buscar" | "bruto_id" + "desde" | "captura"}]}.',
    `2. Como mucho uno cada ${g.cada_s} s, sin que se pisen; ninguno antes del segundo ${desde.toFixed(1)} (va el gancho) ni en los 5 últimos (va el cierre).`,
    `3. «t» = el segundo en que la persona dice lo que el plano enseña. Planos cortos (1–2 s) dan ritmo. Pon unos ${Math.max(1, Math.floor((duracion - desde - 5) / g.cada_s))} planos repartidos por todo el clip.`,
    "4. Nada que no se pueda enseñar con un plano genérico o con su propio vídeo. Nunca personas famosas ni marcas concretas en «buscar».",
  ].join("\n");
}

export async function duracionDe(archivo: string): Promise<number | null> {
  try {
    const { stdout } = await ejecutar("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", archivo], { timeout: 30_000 });
    const d = Number(stdout.trim());
    return Number.isFinite(d) && d > 0 ? d : null;
  } catch {
    return null;
  }
}

/** Miniaturas de un bruto (4, cacheadas en brutos/<id>/miniaturas/) para que Claude vea qué enseña. */
async function miniaturas(id: string, video: string, duracion: number): Promise<string[]> {
  const dir = path.join(carpetaDatos(), "brutos", id, "miniaturas");
  fs.mkdirSync(dir, { recursive: true });
  const out: string[] = [];
  for (const [i, f] of [0.12, 0.37, 0.62, 0.87].entries()) {
    const t = +(duracion * f).toFixed(1);
    const archivo = path.join(dir, `m_${i}_${t.toFixed(1)}s.jpg`);
    if (!fs.existsSync(archivo)) {
      try {
        await ejecutar("ffmpeg", ["-v", "error", "-y", "-ss", String(t), "-i", video, "-frames:v", "1", "-vf", "scale=360:-2", archivo], { timeout: 60_000 });
      } catch {
        continue;
      }
    }
    if (fs.existsSync(archivo)) out.push(archivo);
  }
  return out;
}

export interface BrutoPropio {
  id: string;
  ruta: string;
  duracion_s: number | null;
}
/** Brutos propios de la persona, los más recientes primero. Derechos: un bruto `url`/`youtube` puede ser de otro creador
 * (p. ej. un reel de la competencia), así que no entra en un render (igual que la muestra). */
export function brutosPropios(db: Database.Database, ids: { marca_id: string; persona_id: string }): BrutoPropio[] {
  return db
    .prepare("SELECT id, ruta, duracion_s FROM bruto WHERE marca_id = ? AND persona_id = ? AND eliminado_en IS NULL AND ruta IS NOT NULL AND origen IN ('archivo','grabacion') ORDER BY creado_en DESC")
    .all(ids.marca_id, ids.persona_id) as BrutoPropio[];
}

/** Otros brutos propios de la persona con vídeo (los más recientes), sin el del clip. */
async function brutosCandidatos(db: Database.Database, ids: { marca_id: string; persona_id: string }, excluir: string | null): Promise<(BrutoCandidato & { video: string })[]> {
  const filas = brutosPropios(db, ids).slice(0, MAX_BRUTOS + 1);
  const out: (BrutoCandidato & { video: string })[] = [];
  for (const f of filas) {
    if (f.id === excluir || out.length >= MAX_BRUTOS) continue;
    const video = path.join(carpetaDatos(), f.ruta);
    if (!fs.existsSync(video)) continue;
    const duracion = numero(f.duracion_s) && f.duracion_s > 0 ? f.duracion_s : await duracionDe(video);
    if (!duracion || duracion < 2) continue;
    out.push({ id: f.id, duracion, video, miniaturas: await miniaturas(f.id, video, duracion) });
  }
  return out;
}

/** Corta [desde, desde + dur] del vídeo y lo deja vertical, sin sonido y con un fotograma clave por segundo. */
async function vertical(origen: string, desde: number, dur: number, destino: string): Promise<void> {
  await ejecutar("ffmpeg", ["-v", "error", "-y", "-ss", String(desde), "-t", String(dur + 0.4), "-i", origen, "-an", "-vf", VERTICAL, "-g", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", destino], { timeout: 180_000 });
}

/** La captura horizontal de una página (1920×1080) en vertical: entera en el centro, sobre ella misma difuminada. */
async function verticalDeCaptura(origen: string, destino: string): Promise<void> {
  const filtro = "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:2,eq=brightness=-0.18[f];[0:v]scale=1040:-2[p];[f][p]overlay=(W-w)/2:(H-h)/2";
  await ejecutar("ffmpeg", ["-v", "error", "-y", "-i", origen, "-filter_complex", filtro, "-frames:v", "1", "-q:v", "2", destino], { timeout: 60_000 });
}

/** Páginas oficiales del clip con su captura en disco (las que se buscaron antes de editar). */
function capturasDelClip(clip_id: string | null): (CapturaCandidata & { ruta: string })[] {
  if (!clip_id) return [];
  return leerPaginas(clip_id).paginas.flatMap((p) => {
    const ruta = rutaCapturaPagina(clip_id, p.id);
    return ruta ? [{ id: p.id, nombre: p.nombre, frase: p.frase, ruta }] : [];
  });
}

/** Qué banco de stock se usa: Pixabay si está conectado, si no Pexels; en simulación, las grabadas de Pexels. */
export function bancoDeStock(db: Database.Database, marca_id: string): "pixabay" | "pexels" | null {
  if (simulando()) return "pexels";
  if (leerSecreto(db, marca_id, "pixabay")) return "pixabay";
  if (leerSecreto(db, marca_id, "pexels")) return "pexels";
  return null;
}

/** El archivo en la caché (datos/broll/<banco>/<id>.mp4) de un vídeo de stock `<banco>:<id>`, o null si no vale o no está. */
export function rutaDeStock(ref: string): string | null {
  const m = REF_STOCK.exec(ref);
  const archivo = m && path.join(carpetaDatos(), "broll", m[1], `${m[2]}.mp4`);
  return archivo && fs.existsSync(archivo) ? archivo : null;
}

export interface StockEncontrado {
  /** `<banco>:<id>`. */
  id: string;
  duracion: number;
  enlace: string;
}
/** Vídeos del banco conectado para una búsqueda en inglés; null sin banco. En simulación, los grabados. */
export async function buscarStock(db: Database.Database, marca_id: string, buscar: string): Promise<StockEncontrado[] | null> {
  const simular = simulando();
  const banco = bancoDeStock(db, marca_id);
  if (!banco) return null;
  const clave = () => leerSecreto(db, marca_id, banco);
  const cliente = banco === "pixabay" ? crearClientePixabay({ simular, clave }) : crearClientePexels({ simular, clave });
  return (await cliente.buscarVideos(buscar)).map((v) => ({ id: `${banco}:${v.id}`, duracion: v.duracion, enlace: v.enlace }));
}

/** Deja el vídeo en la caché y devuelve su archivo. En simulación, un vídeo de prueba local. */
export async function bajarStock(v: StockEncontrado): Promise<string | null> {
  const hecho = rutaDeStock(v.id);
  if (hecho) return hecho;
  const m = REF_STOCK.exec(v.id);
  if (!m) return null;
  const cache = path.join(carpetaDatos(), "broll", m[1]);
  fs.mkdirSync(cache, { recursive: true });
  const archivo = path.join(cache, `${m[2]}.mp4`);
  const temporal = `${archivo}.${process.pid}.tmp`;
  if (simulando()) {
    await ejecutar("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:duration=4:rate=30", "-pix_fmt", "yuv420p", "-f", "mp4", temporal], { timeout: 120_000 });
  } else {
    const r = await fetch(v.enlace, { signal: AbortSignal.timeout(180_000) });
    if (!r.ok) return null;
    fs.writeFileSync(temporal, Buffer.from(await r.arrayBuffer()));
  }
  fs.renameSync(temporal, archivo);
  return archivo;
}

/** El primer vídeo de stock de una búsqueda que no se haya usado ya, en la caché. */
async function videoDeStock(db: Database.Database, marca_id: string, buscar: string, usados: Set<string>): Promise<string | null> {
  const elegido = (await buscarStock(db, marca_id, buscar))?.find((v) => !usados.has(v.id));
  if (!elegido) return null;
  usados.add(elegido.id);
  return bajarStock(elegido);
}

/**
 * Una edición que parte de otra (chat de Versiones) ya trae `broll_clip`: sus archivos están en la carpeta de la
 * edición anterior (`origen`). Se vuelven a pasar al motor; solo los que existen dentro de la carpeta de datos.
 */
function entradasYaHechas(planos: unknown[]): Record<string, string> {
  const raiz = path.resolve(carpetaDatos()) + path.sep;
  const out: Record<string, string> = {};
  for (const p of planos) {
    if (!objeto(p) || typeof p.archivo !== "string" || typeof p.origen !== "string") continue;
    const m = /^assets\/broll\/(broll_\d{1,2})\.(mp4|jpg)$/.exec(p.archivo);
    const origen = path.resolve(p.origen);
    if (m && origen.startsWith(raiz) && fs.existsSync(origen)) out[m[1]] = origen;
  }
  return out;
}

/**
 * Planos cambiados o añadidos desde el chat (22 y 23-dic): llevan `bruto_id` o `stock` y `desde`, pero aún no `origen`. Se
 * cortan de ese vídeo y se guardan en la carpeta de la edición; el spec queda con su `origen` para las ediciones que salgan de esta.
 */
async function cortarCambiados(db: Database.Database, marca_id: string, rutaSpec: string, spec: Obj, planos: unknown[]): Promise<{ planos: unknown[]; aviso: string | null }> {
  let fallos = 0;
  let hechos = 0;
  const out: unknown[] = [];
  for (const p of planos) {
    const m = objeto(p) && typeof p.archivo === "string" ? /^assets\/broll\/(broll_\d{1,2}\.mp4)$/.exec(p.archivo) : null;
    if (!objeto(p) || !m || p.origen !== undefined || (typeof p.bruto_id !== "string" && typeof p.stock !== "string") || !numero(p.desde)) {
      out.push(p);
      continue;
    }
    const deStock = typeof p.stock === "string";
    const b = deStock ? undefined : db.prepare("SELECT ruta FROM bruto WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL AND ruta IS NOT NULL AND origen IN ('archivo','grabacion')").get(p.bruto_id, marca_id) as { ruta: string } | undefined;
    const destino = path.join(path.dirname(rutaSpec), "broll", m[1]);
    try {
      const video = deStock ? rutaDeStock(p.stock as string) : b && path.join(carpetaDatos(), b.ruta);
      if (!video) throw new Error("el vídeo ya no está");
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      await vertical(video, p.desde, numero(p.dur) ? p.dur : DUR_APOYO, destino);
      out.push({ ...p, origen: destino });
      hechos++;
    } catch {
      fallos++;
      out.push(p);
    }
  }
  if (hechos) fs.writeFileSync(rutaSpec, JSON.stringify({ ...spec, broll_clip: out }, null, 2));
  return { planos: out, aviso: fallos ? "No se pudo cortar el vídeo de apoyo nuevo (¿se borró el vídeo del que salía?): en ese momento se ve a la persona." : null };
}

function leerPalabras(ruta: string): Palabra[] {
  try {
    const p = (JSON.parse(fs.readFileSync(ruta, "utf8")) as { palabras?: unknown }).palabras;
    return Array.isArray(p) ? (p as Palabra[]).filter((x) => typeof x?.texto === "string" && numero(x.inicio) && numero(x.fin)) : [];
  } catch {
    return [];
  }
}

/**
 * Antes del render (trabajo reelkit): si el spec trae `broll` y aún no `broll_clip`, Claude elige los planos, la app los
 * resuelve y los deja en <carpeta del spec>/broll/. Devuelve las entradas `broll_<n>` para el motor y un aviso si no se
 * pudo (el reel sale sin B-roll; la edición no falla). Si `broll_clip` solo trae planos añadidos en el chat antes de que
 * se eligieran los del estilo (`antes_del_estilo`), los del estilo se eligen ahora, alrededor de ellos.
 */
export async function planificarBroll(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  rutaSpec: string | undefined,
  rutaTranscripcion: string | undefined,
  brutoDelClip: string | null,
  clipId: string | null = null,
): Promise<{ entradas: Record<string, string>; aviso: string | null }> {
  const nada = { entradas: {}, aviso: null };
  if (!rutaSpec) return nada;
  let spec: Obj;
  try {
    spec = JSON.parse(fs.readFileSync(rutaSpec, "utf8")) as Obj;
  } catch {
    return nada;
  }
  if (Array.isArray(spec.broll_clip)) {
    const r = await cortarCambiados(db, ids.marca_id, rutaSpec, spec, spec.broll_clip);
    const entradas = entradasYaHechas(r.planos);
    if (!r.planos.some((p) => objeto(p) && p.antes_del_estilo)) return { entradas, aviso: r.aviso };
    const estilo = await planificarDelEstilo(db, ids, rutaSpec, { ...spec, broll_clip: r.planos }, rutaTranscripcion, brutoDelClip, clipId);
    return { entradas: { ...entradas, ...estilo.entradas }, aviso: [r.aviso, estilo.aviso].filter(Boolean).join(" ") || null };
  }
  return planificarDelEstilo(db, ids, rutaSpec, spec, rutaTranscripcion, brutoDelClip, clipId);
}

/** Claude elige los planos que pide el estilo (`spec.broll`) y la app los resuelve; se suman a los que ya haya en `broll_clip`. */
async function planificarDelEstilo(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  rutaSpec: string,
  spec: Obj,
  rutaTranscripcion: string | undefined,
  brutoDelClip: string | null,
  clipId: string | null,
): Promise<{ entradas: Record<string, string>; aviso: string | null }> {
  const nada = { entradas: {}, aviso: null };
  if (!objeto(spec.broll)) return nada;
  const e: string[] = [];
  validarBrollEstilo(spec.broll, e);
  if (e.length) return nada;
  const g = spec.broll as { cada_s: number; fuentes: string[] };
  if (!rutaTranscripcion) return nada;
  const palabras = leerPalabras(rutaTranscripcion);
  if (!palabras.length) return nada;
  const duracion = Math.max(...palabras.map((p) => p.fin));
  const fuentes = g.fuentes.filter((f) => f !== "stock" || !!bancoDeStock(db, ids.marca_id));
  const brutos = fuentes.includes("bruto") ? await brutosCandidatos(db, ids, brutoDelClip) : [];
  const capturas = fuentes.includes("captura") ? capturasDelClip(clipId) : [];
  const usables = fuentes.filter((f) => (f !== "bruto" || brutos.length) && (f !== "captura" || capturas.length));
  if (!usables.length) {
    const paginas = g.fuentes.includes("captura") ? ", busca las páginas oficiales del clip" : "";
    return { entradas: {}, aviso: `El estilo lleva B-roll, pero no hay de dónde sacarlo: conecta Pixabay (gratis) en Ajustes → Conexiones${paginas} o sube más vídeos.` };
  }
  const hook = objeto(spec.hook) ? spec.hook : null;
  const desde = Math.max(1, hook ? finDelGanchoEnClip(palabras, numero(hook.dur) ? hook.dur : 2) + 0.3 : 1);
  const prompt = promptBroll({ cada_s: g.cada_s, fuentes: usables }, palabras, duracion, desde, brutos, capturas);
  const carpetas = [...new Set(brutos.flatMap((b) => (b.miniaturas[0] ? [path.dirname(b.miniaturas[0])] : [])))];
  const porId = Object.fromEntries(brutos.map((b) => [b.id, b.duracion]));

  // Ritmo mínimo (revisión del primer reel real, 14-dic): como en los gráficos, al menos la mitad de los planos pedidos.
  const objetivo = Math.max(1, Math.floor((duracion - desde - 5) / g.cada_s));
  const minimo = Math.max(1, Math.ceil(objetivo / 2));
  let lista: PlanoBroll[] = [];
  let errores: string[] = [];
  for (let intento = 0; intento < 2 && lista.length < minimo; intento++) {
    const p = intento === 0 ? prompt : `${prompt}\n\nTu respuesta anterior no valía:\n${errores.map((x) => `- ${x}`).join("\n")}\nDevuelve el JSON completo otra vez.`;
    try {
      const r = await pedirJsonAClaude(db, ids, "estilos.broll", p, carpetas.length ? { herramientas: ["Read"], carpetas } : {});
      const nuevo = limpiarBrollClip(r.broll, { fuentes: usables, brutos: porId, capturas: capturas.map((c) => c.id), duracion });
      if (nuevo.lista.length > lista.length) lista = nuevo.lista;
      errores = [...nuevo.errores, `Pusiste ${nuevo.lista.length} planos: pon al menos ${minimo} (unos ${objetivo}), repartidos por todo el clip.`];
    } catch (err) {
      errores = [err instanceof Error ? err.message : String(err)];
    }
  }
  if (!lista.length) return { entradas: {}, aviso: "No se pudo elegir el B-roll de este clip: el reel sale sin él." };

  const dir = path.join(path.dirname(rutaSpec), "broll");
  fs.mkdirSync(dir, { recursive: true });
  const usados = new Set<string>();
  const entradas: Record<string, string> = {};
  const previos = (Array.isArray(spec.broll_clip) ? spec.broll_clip : []).filter(objeto).map(({ antes_del_estilo: _, ...p }): Obj => p);
  const broll_clip: Obj[] = [];
  // Reloj del clip: un segundo del Reel son hasta 1,25 del clip (la velocidad), y entre dos planos van 0,3 s.
  const pisa = (a: Obj, b: Obj) => numero(a.t) && numero(b.t) && a.t < b.t + (numero(b.dur) ? b.dur : DUR_APOYO) * 1.25 + 0.4;
  for (const p of lista) {
    if (previos.some((x) => pisa(p, x) && pisa(x, p))) continue; // manda el que pidió la persona
    const n = numeroLibre([...previos, ...broll_clip]);
    const ext = p.fuente === "captura" ? "jpg" : "mp4";
    const destino = path.join(dir, `broll_${n}.${ext}`);
    try {
      if (p.fuente === "captura") {
        const c = capturas.find((x) => x.id === p.captura);
        if (!c) continue;
        await verticalDeCaptura(c.ruta, destino);
      } else if (p.fuente === "stock") {
        const origen = await videoDeStock(db, ids.marca_id, p.buscar as string, usados);
        if (!origen) continue;
        await vertical(origen, 0.5, p.dur, destino);
      } else {
        const b = brutos.find((x) => x.id === p.bruto_id);
        if (!b) continue;
        await vertical(b.video, p.desde as number, p.dur, destino);
      }
    } catch {
      continue; // un plano que no se puede bajar o cortar se quita; los demás siguen
    }
    entradas[`broll_${n}`] = destino;
    broll_clip.push({ t: p.t, dur: p.dur, archivo: `assets/broll/broll_${n}.${ext}`, mov: n % 2 ? "out" : "in", origen: destino });
  }
  if (!broll_clip.length) return { entradas: {}, aviso: "No se pudo bajar ni cortar ningún plano de B-roll: el reel sale sin él." };
  fs.writeFileSync(rutaSpec, JSON.stringify({ ...spec, broll_clip: [...previos, ...broll_clip] }, null, 2));
  return { entradas, aviso: null };
}
