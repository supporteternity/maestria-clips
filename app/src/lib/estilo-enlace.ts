// Estilo desde un enlace (diseño docs/superpowers/specs/2026-12-13-estilo-desde-enlace-design.md): la persona pega el
// enlace de un Reel de Instagram y la app crea un estilo en borrador que copia cómo está editado.
// Trabajo `estilo_enlace` (pesado: usa Whisper): ScrapeCreators (1 crédito) → descargar → fotogramas y audio con
// ffmpeg → transcribir en local → Claude (lee los fotogramas con Read) → validar el spec (un reintento) → fila.
// La fila del estilo solo se crea al final; si algo falla, se borra la carpeta y no queda estilo a medias.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { ahoraIso } from "./fechas";
import { leerBruto, leerClip, medirDuracion, rutaEnDatos, urlHttpValida } from "./brutos";
import { MUESTRA_MAXIMA_S, NOMBRE_MAXIMO, encolarValidacion, type EstiloPublico } from "./estilos";
import { carpetaTrabajo, ejecutarMotor, raizProyecto } from "./motores";
import { pedirJsonAClaude } from "./ia";
import { validarSpecCopiado } from "./spec-reelkit";
import { EJEMPLO_REPLICA, esErrorDeReplica, sanearReplica } from "./replica";
import { leerSecreto, simulando } from "./conexiones";
import { conIntegracion } from "./integraciones";
import { mesDe } from "./competencia";
import { nuevoId } from "./ulid";
import { contarLlamada, descontarSiNoLlego } from "./ganchos-aprenden";
import { CARPETA_POR_DEFECTO, normalizarCarpeta } from "./estilos-carpetas";
import { crearClienteScrapeCreators } from "@/integraciones/scrapecreators/cliente";

const ejecutar = promisify(execFile);

export const CREDITOS_ESTILO_ENLACE = 1; // ScrapeCreators /v1/instagram/post: 1 crédito (nunca download_media, que cuesta 10)
export const FOTOGRAMAS_MAXIMOS = 60;
export const PASO_FOTOGRAMAS_S = 0.5;
export const LISTA_MAXIMA = 30;
export const TEXTO_MAXIMO = 300;
const TIEMPO_CLAUDE_MS = 15 * 60_000; // mira hasta 60 imágenes

// ── Enlace y nombre ──

/** Enlace de un Reel, post o vídeo de instagram.com (/reel/, /p/ o /tv/ + código); la URL limpia o null. */
export function urlReelInstagram(valor: unknown): string | null {
  const url = urlHttpValida(valor);
  if (!url) return null;
  const u = new URL(url);
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (host !== "instagram.com" && !host.endsWith(".instagram.com")) return null;
  return /^\/(reel|reels|p|tv)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname) ? url : null;
}

const invalido = (mensaje: string, mensaje_en: string, campo: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo });

/** Lo que llega a la vista previa: enlace de Instagram y nombre libre. */
export function pedidoEnlaceValido(db: Database.Database, marca_id: string, cuerpo: Record<string, unknown>): { url: string; nombre: string } {
  const url = urlReelInstagram(cuerpo.url);
  if (!url) {
    throw invalido(
      "Pega el enlace de un Reel de Instagram (instagram.com/reel/…, /p/… o /tv/…).",
      "Paste the link of an Instagram Reel (instagram.com/reel/…, /p/… or /tv/…).",
      "url",
    );
  }
  const nombre = typeof cuerpo.nombre === "string" ? cuerpo.nombre.trim() : "";
  if (!nombre || nombre.length > NOMBRE_MAXIMO) throw invalido(`Escribe un nombre de 1 a ${NOMBRE_MAXIMO} caracteres.`, `Type a name of 1 to ${NOMBRE_MAXIMO} characters.`, "nombre");
  exigirNombreLibre(db, marca_id, nombre);
  return { url, nombre };
}

/** Regla 26: sin distinguir mayúsculas; los borrados no cuentan. */
export function exigirNombreLibre(db: Database.Database, marca_id: string, nombre: string): void {
  const clave = nombre.toLocaleLowerCase("es");
  const nombres = db.prepare("SELECT nombre FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL").all(marca_id) as { nombre: string }[];
  if (nombres.some((n) => n.nombre.toLocaleLowerCase("es") === clave)) {
    throw new ErrorApiLocal("nombre_repetido", `Ya tienes un estilo llamado «${nombre}». Elige otro nombre.`, 409, { mensaje_en: `You already have a style called "${nombre}". Choose another name.` });
  }
}

/** El nombre si está libre; si no, «nombre 2», «nombre 3»… (regla 26: sin distinguir mayúsculas, sin los borrados). */
export function nombreLibre(db: Database.Database, marca_id: string, base: string): string {
  const usados = new Set((db.prepare("SELECT nombre FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL").all(marca_id) as { nombre: string }[]).map((n) => n.nombre.toLocaleLowerCase("es")));
  let nombre = base;
  for (let i = 2; usados.has(nombre.toLocaleLowerCase("es")); i++) nombre = `${base} ${i}`;
  return nombre;
}

export function quePasaraEnlace(url: string): { que_pasara: string; que_pasara_en: string } {
  return {
    que_pasara: `Se pedirá el Reel ${url} a ScrapeCreators (1 crédito), se bajará el vídeo y Claude copiará cómo está editado. El estilo nace en borrador: después eliges una muestra tuya y lo validas.`,
    que_pasara_en: `The Reel ${url} will be fetched with ScrapeCreators (1 credit), the video will be downloaded and Claude will copy how it is edited. The style starts as a draft: then you choose one of your samples and validate it.`,
  };
}

// ── Fotogramas y audio (ffmpeg) ──

/** Elige ≤ max tiempos: todos los cambios de plano primero y, con lo que quede, uno cada `paso` segundos repartido. */
export function elegirTiempos(duracion: number, cambios: number[], max = FOTOGRAMAS_MAXIMOS, paso = PASO_FOTOGRAMAS_S): number[] {
  const repartir = <T>(lista: T[], k: number): T[] => {
    if (k <= 0) return [];
    if (lista.length <= k) return lista;
    if (k === 1) return [lista[0]];
    return Array.from({ length: k }, (_, i) => lista[Math.round((i * (lista.length - 1)) / (k - 1))]);
  };
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const planos = [...new Set(cambios.map(r2).filter((c) => c > 0 && c < duracion))].sort((a, b) => a - b);
  const elegidos = repartir(planos, max);
  const rejilla: number[] = [];
  for (let t = 0; t < duracion - 1e-9; t = r2(t + paso)) if (!planos.some((c) => Math.abs(c - t) < 0.05)) rejilla.push(r2(t));
  return [...elegidos, ...repartir(rejilla, max - elegidos.length)].sort((a, b) => a - b);
}

async function cambiosDePlano(video: string): Promise<number[]> {
  try {
    const { stderr } = await ejecutar("ffmpeg", ["-hide_banner", "-nostats", "-i", video, "-an", "-vf", "select='gt(scene,0.3)',showinfo", "-f", "null", "-"], { timeout: 300_000, maxBuffer: 64 * 1024 * 1024 });
    return [...stderr.matchAll(/pts_time:(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
  } catch {
    return [];
  }
}

async function tieneAudio(video: string): Promise<boolean> {
  try {
    const { stdout } = await ejecutar("ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=codec_type", "-of", "csv=p=0", video], { timeout: 30_000 });
    return stdout.includes("audio");
  } catch {
    return false;
  }
}

async function silencios(audio: string): Promise<[number, number][]> {
  try {
    const { stderr } = await ejecutar("ffmpeg", ["-hide_banner", "-nostats", "-i", audio, "-af", "silencedetect=noise=-35dB:d=0.3", "-f", "null", "-"], { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    const r: [number, number][] = [];
    let inicio: number | null = null;
    for (const m of stderr.matchAll(/silence_(start|end): (-?\d+(?:\.\d+)?)/g)) {
      if (m[1] === "start") inicio = Math.max(0, Number(m[2]));
      else if (inicio !== null) {
        r.push([+inicio.toFixed(2), +Number(m[2]).toFixed(2)]);
        inicio = null;
      }
    }
    return r;
  } catch {
    return [];
  }
}

/** Nivel (dB RMS) de los agudos del audio cada 50 ms: [segundo, dB]. Los whooshes son golpes de agudos. */
async function rmsAgudos(audio: string): Promise<[number, number][]> {
  try {
    const { stdout } = await ejecutar("ffmpeg", ["-hide_banner", "-nostats", "-v", "error", "-i", audio, "-af", "highpass=f=2500,asetnsamples=n=800:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-", "-f", "null", "-"], { timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
    const r: [number, number][] = [];
    let t: number | null = null;
    for (const linea of stdout.split("\n")) {
      const m = /pts_time:(\d+(?:\.\d+)?)/.exec(linea);
      if (m) t = Number(m[1]);
      const v = /RMS_level=(-?inf|-?\d+(?:\.\d+)?)/.exec(linea);
      if (v && t !== null) r.push([t, v[1].endsWith("inf") ? -Infinity : Number(v[1])]);
    }
    return r;
  } catch {
    return [];
  }
}

/** Diseño 2026-12-14 estilo-replica: los cambios de plano con un golpe de agudos (≥ 10 dB sobre la mediana) entre
 * 0,35 s antes y 0,25 s después. Claude no oye el audio: esto le dice dónde hay, casi seguro, un whoosh. */
export function golpesEnCortes(rms: [number, number][], cambios: number[]): number[] {
  const validos = rms.filter(([, db]) => Number.isFinite(db)).map(([, db]) => db).sort((a, b) => a - b);
  if (!validos.length) return [];
  const mediana = validos[Math.floor(validos.length / 2)];
  return cambios.filter((c) => {
    const pico = Math.max(-Infinity, ...rms.filter(([t, db]) => t >= c - 0.35 && t <= c + 0.25 && Number.isFinite(db)).map(([, db]) => db));
    return pico - mediana >= 10;
  });
}

/** Saca los fotogramas a referencia/fotogramas (f_<nn>_<segundos>s.jpg, 540 px de ancho) y devuelve [archivo, segundo]. */
async function sacarFotogramas(video: string, carpeta: string, tiempos: number[], duracion: number): Promise<{ archivo: string; t: number }[]> {
  fs.mkdirSync(carpeta, { recursive: true });
  const r: { archivo: string; t: number }[] = [];
  for (const [i, t] of tiempos.entries()) {
    const archivo = `f_${String(i).padStart(2, "0")}_${t.toFixed(2)}s.jpg`;
    const destino = path.join(carpeta, archivo);
    const seguro = Math.max(0, Math.min(t, duracion - 0.05));
    await ejecutar("ffmpeg", ["-v", "error", "-y", "-ss", seguro.toFixed(3), "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", destino], { timeout: 60_000 }).catch(() => undefined);
    if (fs.existsSync(destino)) r.push({ archivo, t });
  }
  return r;
}

// ── Análisis de Claude ──

export interface PuntoAnalisis {
  que: string;
  tiempo_s: number | null;
  como?: string;
  por_que?: string;
}
export interface Analisis {
  copiado: PuntoAnalisis[];
  aproximado: PuntoAnalisis[];
  no_copiado: PuntoAnalisis[];
}

/** Comprueba y limpia el `analisis` de Claude: tres listas de puntos { que, tiempo_s, como?, por_que? }. */
export function validarAnalisis(v: unknown): { ok: true; analisis: Analisis } | { ok: false; errores: string[] } {
  const e: string[] = [];
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  if (!o) return { ok: false, errores: ["«analisis» tiene que ser un objeto con copiado, aproximado y no_copiado."] };
  const r = { copiado: [], aproximado: [], no_copiado: [] } as Analisis;
  for (const lista of ["copiado", "aproximado", "no_copiado"] as const) {
    const l = o[lista];
    if (!Array.isArray(l) || l.length > LISTA_MAXIMA) {
      e.push(`«analisis.${lista}» tiene que ser una lista de hasta ${LISTA_MAXIMA} puntos.`);
      continue;
    }
    for (const [i, p] of l.entries()) {
      const q = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
      const texto = (x: unknown) => typeof x === "string" && x.trim().length > 0 && x.length <= TEXTO_MAXIMO;
      if (!texto(q.que)) e.push(`«analisis.${lista}[${i}].que» tiene que ser un texto de 1 a ${TEXTO_MAXIMO} caracteres.`);
      const t = q.tiempo_s ?? null;
      if (t !== null && !(typeof t === "number" && Number.isFinite(t) && t >= 0)) e.push(`«analisis.${lista}[${i}].tiempo_s» tiene que ser un número ≥ 0 o null.`);
      for (const k of ["como", "por_que"] as const) if (q[k] !== undefined && !texto(q[k])) e.push(`«analisis.${lista}[${i}].${k}» tiene que ser un texto de hasta ${TEXTO_MAXIMO} caracteres.`);
      const punto: PuntoAnalisis = { que: String(q.que ?? "").trim(), tiempo_s: t as number | null };
      if (typeof q.como === "string") punto.como = q.como.trim();
      if (typeof q.por_que === "string") punto.por_que = q.por_que.trim();
      r[lista].push(punto);
    }
  }
  return e.length ? { ok: false, errores: e } : { ok: true, analisis: r };
}

function leerTexto(ruta: string): string {
  try {
    return fs.readFileSync(ruta, "utf8");
  } catch {
    return "(no se encontró este archivo)";
  }
}

interface DatosReel {
  url: string;
  duracion: number;
  cambios: number[];
  silencios: [number, number][] | null;
  /** Cambios de plano con golpe de agudos (posibles whooshes); null si el Reel no tiene audio. */
  golpes?: number[] | null;
  palabras: { texto: string; inicio: number; fin: number }[];
  fotogramas: { archivo: string; t: number }[];
  carpetaFotogramas: string;
}

/** El prompt para Claude: datos del Reel, documentación de reelkit, spec de serie y las reglas del JSON. */
export function promptEnlace(d: DatosReel): string {
  const refs = path.join(raizProyecto(), "motores", "reelkit", "kit", "skill", "reel-maestria", "references");
  const serie = leerTexto(path.join(raizProyecto(), "motores", "reelkit", "estilos", "maestria", "spec.json"));
  const planos = new Set(d.cambios.map((c) => Math.round(c * 100) / 100));
  const transcripcion = d.palabras.length ? d.palabras.map((p) => `[${p.inicio.toFixed(2)}] ${p.texto}`).join(" ").slice(0, 6000) : "(sin voz: el Reel no tiene palabras habladas)";
  return [
    "Eres editor de vídeo. Copia CÓMO está editado este Reel de Instagram (su gramática de edición), no su contenido, para el editor reelkit.",
    "El estilo se usará con OTROS clips y con los colores de OTRA marca.",
    "",
    "Datos del Reel:",
    `- Enlace: ${d.url}`,
    `- Duración: ${d.duracion.toFixed(2)} s`,
    `- Cambios de plano (segundos): ${d.cambios.length ? d.cambios.map((c) => c.toFixed(2)).join(", ") : "ninguno detectado"}`,
    `- Silencios del audio (segundos): ${d.silencios === null ? "el Reel no tiene audio" : d.silencios.length ? d.silencios.map(([a, b]) => `${a}–${b}`).join(", ") : "ninguno (sonido continuo: puede haber música de fondo)"}`,
    `- Golpes de sonido agudo en los cambios de plano (posibles whooshes): ${d.golpes === null || d.golpes === undefined ? "el Reel no tiene audio" : d.golpes.length ? d.golpes.map((c) => c.toFixed(2)).join(", ") : "ninguno"}`,
    `- Lo que se dice: ${d.palabras.length ? d.palabras.map((p) => p.texto).join(" ").slice(0, 3000) : "(nada)"}`,
    `- Transcripción (segundo y palabra): ${transcripcion}`,
    `- Fotogramas en ${d.carpetaFotogramas} (míralos con la herramienta Read):`,
    ...d.fotogramas.map((f) => `  ${f.archivo} — ${f.t.toFixed(2)} s${planos.has(Math.round(f.t * 100) / 100) ? " (cambio de plano)" : ""}`),
    "",
    "Documentación de reelkit (spec.md):",
    '"""',
    leerTexto(path.join(refs, "spec.md")),
    '"""',
    "",
    "Biblia de estilo de reelkit (style.md):",
    '"""',
    leerTexto(path.join(refs, "style.md")),
    '"""',
    "",
    "Spec de serie (parte de él):",
    '"""',
    serie,
    '"""',
    "",
    "Reglas:",
    '1. Devuelve SOLO un JSON: {"spec": {…}, "analisis": {"copiado": […], "aproximado": […], "no_copiado": […]}}.',
    "2. spec, con el vocabulario de spec.md y solo estas claves arriba: _nota, brand, captions, presenter, scenes, cta, audio, look, transitions, hook, graficos, broll (sin teaser).",
    "   - El objetivo es REPLICAR la edición lo más fiel posible con «Replicating a copied style» de spec.md: mira bien los fotogramas.",
    "   - brand: accent, good, bad, ink (#rrggbb) con los colores que se ven en el Reel (la marca de cada persona los cambia al editar).",
    "   - captions: max_words (1–6) = cuántas palabras salen a la vez; highlight y green solo con palabras genéricas; sin force_times.",
    "   - look: font (la de la lista más parecida a la del Reel), caption (tamaño, grosor, mayúsculas, color, cómo se marcan las palabras clave, contorno, sombra, altura y, si el subtítulo va en dos líneas de distinto tamaño, lines 2; anim según cómo entran las palabras: pop, rise, type, none, barrido = cada palabra se descubre con un barrido de izquierda a derecha, golpe = cada palabra entra de golpe desde un lado distinto) y video (contraste, saturación, degradado, viñeta, grano).",
    "   - presenter: solo auto { every, zoom } con el ritmo de los cortes y zooms del Reel y, si la cámara se mueve hasta el zoom en vez de saltar, camara: punch_in (movimiento rápido) o paneo (lento) en presenter.camara. Sin cuts ni face (son de otro vídeo).",
    "   - transitions: las que se ven entre planos (zoom_blur = desenfoque con zoom, flash = fogonazo de luz, whip = barrido, glitch, shake, wipe = franja de color que barre el corte, whip_pan = paneo rápido muy desenfocado, zoom_through = zoom que atraviesa el plano), intro si el Reel empieza con una, y every.",
    '   - hook: si el Reel abre con un título grande con sus primeras palabras, words, dur, style e y (style "caption" si el título tiene el mismo aspecto que el subtítulo de dos líneas; anim "desenfoque" si el título se va hacia arriba desenfocándose). Si no, no pongas la clave hook.',
    "   - look.progress: false salvo que el Reel tenga una barra de progreso arriba.",
    "   - graficos: si el Reel pone gráficos animados sobre la persona, { cada_s (cada cuántos segundos sale uno, 4–15), tipos } con los tipos más parecidos: nota (tarjeta con la frase clave), dato (número que cuenta), lista (puntos con check a pantalla completa), golpe (una palabra a pantalla completa), icono (icono o emoji que salta), versus (✗ una cosa / ✓ otra), objeto3d (objeto 3D que salta: carpeta, monedas, trofeo, cohete, bombilla, check, cruz, regalo, corazón, rayo, reloj, maletín, estrella, flecha, candado, megáfono, diana o casa; úsalo si el Reel tiene iconos u objetos en 3D). Sus textos NO van en el spec: al editar cada clip se escriben con lo que dice esa persona.",
    '   - broll: si el Reel corta a planos de recurso (sitios, objetos, acciones) mientras la persona habla, { cada_s (cada cuántos segundos, 3–20), fuentes: ["stock", "bruto", "captura"] } (captura = la página oficial de lo que se nombra, si el clip la tiene). Los planos concretos NO van en el spec: al editar cada clip se eligen con lo que dice esa persona.',

    '   - cta.style: "texto" si el Reel no enseña una caja de comentario en pantalla; "box" si la enseña.',
    "   - Nada del Reel que sea contenido (frases, títulos con su texto, gráficos, B-roll) entra en el spec: el spec se usará con clips de otras personas.",
    `   - Ejemplo de las claves de réplica (cambia los valores según el Reel; usa SOLO estos nombres y valores permitidos, sin inventar otros): ${JSON.stringify(EJEMPLO_REPLICA)}`,
    "   - scenes: [] siempre (las escenas llevan tiempos y textos del vídeo original).",
    '   - cta: keyword "PALABRA" (la pone la persona al editar), label, desde_el_final (1–15 s), box_at, type_at, punch_at, dm_at (0–15 s), dm_text, style.',
    '   - audio: sfx_gain (0–1,5) y, si hay golpes de sonido en los cortes o el Reel suena editado, sfx: "propios" con whoosh, pop, impact y riser (true/false). Sin music ni audio.extra.',
    '3. analisis: puntos {"que": texto corto en español, "tiempo_s": segundo del Reel o null si es de todo el vídeo}.',
    '   En aproximado añade "como" (cómo lo hace reelkit); en no_copiado añade "por_que".',
    "   Lo que el vocabulario replica va a copiado; lo que replica a medias (otra letra parecida, otra transición) a aproximado con «como»; lo que no sabe hacer (B-roll, gráficos con texto del original, música, el sonido exacto del Reel…) a no_copiado.",
    "4. No inventes: si los fotogramas no lo muestran, no lo afirmes. Como mucho 30 puntos por lista.",
  ].join("\n");
}

// ── El trabajo ──

export interface EntradaEnlace {
  estilo_id: string;
  url: string;
  nombre: string;
  /** V2-FR-060: carpeta del menú elegida en la vista previa; sin ella, Viral. */
  carpeta_menu?: string;
  dominio?: { estilo_id: string };
  /** Diseño 2026-12-18 competencia §7.4: «Clonar edición» de un reel de Competencia (TikTok o Instagram). */
  video_competencia_id?: string;
}

interface Contexto {
  trabajo_id: string;
  marca_id: string;
  avisar(progreso: number, paso: string): void;
}

export async function analizarReel(db: Database.Database, ids: { marca_id: string; persona_id: string }, e: EntradaEnlace, ctx: Contexto): Promise<{ datos: { estilo_id: string; nombre: string } }> {
  if (!/^[0-9A-Z]{26}$/.test(e.estilo_id)) throw new ErrorApiLocal("entrada_invalida", "El trabajo no trae un estilo válido.", 400, { mensaje_en: "The job does not carry a valid style." });
  const relativa = `estilos/${e.estilo_id}`;
  const dir = path.join(carpetaDatos(), relativa);
  const referencia = path.join(dir, "referencia");
  // Clonar desde Competencia: la red sale del reel guardado (de esta marca y vivo), antes de gastar nada.
  const competencia = e.video_competencia_id
    ? (db.prepare("SELECT c.red FROM video_competencia v JOIN cuenta_competencia c ON c.id = v.cuenta_competencia_id WHERE v.id = ? AND v.marca_id = ? AND v.eliminado_en IS NULL").get(e.video_competencia_id, ids.marca_id) as { red: string } | undefined)
    : null;
  if (competencia === undefined) throw new ErrorApiLocal("no_encontrado", "Ese vídeo de la competencia ya no existe.", 404, { mensaje_en: "That competitor video no longer exists." });
  try {
    fs.mkdirSync(referencia, { recursive: true });

    // 1. ScrapeCreators: el enlace directo al vídeo. El gasto se anota ANTES de pedir (como Competencia).
    ctx.avisar(0.05, "pidiendo el reel");
    const simular = simulando();
    if (!simular && !leerSecreto(db, ids.marca_id, "scrapecreators")) throw new ErrorApiLocal("sin_clave", "Falta la clave de ScrapeCreators. Añádela en Ajustes → Conexiones.", 400, { mensaje_en: "The ScrapeCreators key is missing. Add it in Settings → Connections." });
    const cliente = crearClienteScrapeCreators({
      clave: () => leerSecreto(db, ids.marca_id, "scrapecreators"),
      simular,
      antesDeGastar: (g) => {
        const t = ahoraIso();
        db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, referencia, creado_en, actualizado_en) VALUES (?, ?, ?, 'scrapecreators', ?, ?, ?, ?, ?)").run(
          nuevoId(), ids.marca_id, ids.persona_id, g.creditos, mesDe(new Date()), `estilo_enlace ${g.referencia}`, t, t,
        );
      },
    });
    const post = await conIntegracion<{ videoUrl: string | null }>(db, ids, "estilos.enlace", () => (competencia?.red === "tiktok" ? cliente.videoDeTikTok({ url: e.url }) : cliente.post({ url: e.url })));
    if (!post.videoUrl) throw new ErrorApiLocal("reel_sin_video", "Ese enlace no es un vídeo (puede ser una foto o un carrusel). Pega el enlace de un Reel.", 409, { mensaje_en: "That link is not a video (it may be a photo or a carousel). Paste the link of a Reel." });

    // 2. Bajar el vídeo (motor descargar, dentro de este trabajo).
    ctx.avisar(0.15, "descargando");
    const bajada = await ejecutarMotor({ motor: "descargar", trabajo_id: ctx.trabajo_id, marca_id: ids.marca_id, entradas: {}, opciones: { url: post.videoUrl }, subcarpeta: "descargar" });
    const video = bajada.archivos.find((a) => a.tipo === "video");
    if (!video) throw new ErrorApiLocal("resultado_invalido", "La descarga no devolvió ningún vídeo.", 502, { mensaje_en: "The download did not return any video." });
    const reel = path.join(referencia, "reel.mp4");
    try {
      fs.renameSync(video.ruta_absoluta, reel);
    } catch {
      fs.copyFileSync(video.ruta_absoluta, reel);
    }
    const duracion = await medirDuracion(reel);
    if (duracion === null) throw new ErrorApiLocal("video_ilegible", "El vídeo del Reel no se puede leer.", 502, { mensaje_en: "The Reel's video can't be read." });

    // 3. Fotogramas (cambios de plano + cada 0,5 s, ≤ 60) y audio aparte con sus silencios.
    ctx.avisar(0.3, "sacando fotogramas");
    const cambios = await cambiosDePlano(reel);
    const carpetaFotogramas = path.join(referencia, "fotogramas");
    const fotogramas = await sacarFotogramas(reel, carpetaFotogramas, elegirTiempos(duracion, cambios), duracion);
    if (!fotogramas.length) throw new ErrorApiLocal("video_ilegible", "No se pudo sacar ningún fotograma del Reel.", 502, { mensaje_en: "No frame could be taken from the Reel." });
    const conAudio = await tieneAudio(reel);
    let huecos: [number, number][] | null = null;
    let golpes: number[] | null = null;
    if (conAudio) {
      const audio = path.join(referencia, "audio.wav");
      await ejecutar("ffmpeg", ["-v", "error", "-y", "-i", reel, "-vn", "-ac", "1", "-ar", "16000", audio], { timeout: 300_000 });
      huecos = await silencios(audio);
      golpes = golpesEnCortes(await rmsAgudos(audio), cambios);
    }

    // 4. Transcripción local (motor transcribir). Sin audio no hay nada que transcribir.
    let palabras: DatosReel["palabras"] = [];
    if (conAudio) {
      ctx.avisar(0.45, "transcribiendo");
      const tr = await ejecutarMotor({ motor: "transcribir", trabajo_id: ctx.trabajo_id, marca_id: ids.marca_id, entradas: { video: reel }, opciones: {}, subcarpeta: "transcribir" });
      const archivo = tr.archivos.find((a) => a.ruta.endsWith("transcripcion.json"));
      if (archivo) {
        fs.copyFileSync(archivo.ruta_absoluta, path.join(referencia, "transcripcion.json"));
        const p = (JSON.parse(fs.readFileSync(archivo.ruta_absoluta, "utf8")) as { palabras?: unknown }).palabras;
        if (Array.isArray(p)) palabras = p as DatosReel["palabras"];
      }
    }

    // 5. Claude mira los fotogramas (Read solo en referencia/) y devuelve spec + análisis. 6. Un reintento si no vale.
    ctx.avisar(0.6, "analizando con Claude");
    const prompt = promptEnlace({ url: e.url, duracion, cambios, silencios: huecos, golpes, palabras, fotogramas, carpetaFotogramas });
    const pedir = async (p: string) => {
      // Diseño §7.4: el clon de Competencia cuenta en el tope diario de Claude (salvo si no llegó al modelo, B4);
      // «Estilo desde un enlace» sigue como hoy.
      const gasto = competencia ? contarLlamada(db, ids, `estilo_enlace ${e.estilo_id}`, "claude_competencia") : null;
      try {
        return await pedirJsonAClaude(db, ids, "estilos.enlace", p, { herramientas: ["Read"], carpetas: [referencia], timeoutMs: TIEMPO_CLAUDE_MS });
      } catch (err) {
        if (gasto) descontarSiNoLlego(db, gasto, err);
        throw err;
      }
    };
    const comprobar = (j: Record<string, unknown>) => {
      const s = validarSpecCopiado(j.spec);
      const a = validarAnalisis(j.analisis);
      return s.ok && a.ok ? { ok: true as const, spec: s.spec, analisis: a.analisis } : { ok: false as const, errores: [...(s.ok ? [] : s.errores), ...(a.ok ? [] : a.errores)], j };
    };
    let r = comprobar(await pedir(prompt));
    if (!r.ok) {
      ctx.avisar(0.8, "comprobando el estilo");
      const primeros = r.errores;
      r = comprobar(await pedir(`${prompt}\n\nTu respuesta anterior no valía. Errores:\n${primeros.map((x) => `- ${x}`).join("\n")}\nCorrígelos y devuelve el JSON completo otra vez.`));
    }
    // Diseño 2026-12-14 estilo-replica: si solo fallan claves de réplica (opcionales), se quitan esas y se sigue: el motor
    // usa su valor por defecto. Así un detalle no tira el estilo ni el crédito gastado. Queda anotado en aproximado.
    if (!r.ok && r.errores.every(esErrorDeReplica) && r.j.spec && typeof r.j.spec === "object" && !Array.isArray(r.j.spec)) {
      const { spec, quitado } = sanearReplica(r.j.spec as Record<string, unknown>);
      const limpio = comprobar({ ...r.j, spec });
      if (limpio.ok) {
        limpio.analisis.aproximado.push({ que: `Ajustes que el editor no acepta: ${quitado.join(", ")}`.slice(0, 300), como: "se usa el valor por defecto del editor", tiempo_s: null });
        r = limpio;
      }
    }
    if (!r.ok) {
      const motivo = r.errores.slice(0, 5).join(" ");
      throw new ErrorApiLocal("estilo_no_copiado", `No se pudo copiar el estilo: Claude devolvió dos veces un estilo que el editor no acepta. Motivo: ${motivo}`.slice(0, 1500), 502, {
        mensaje_en: `The style could not be copied: Claude twice returned a style the editor doesn't accept. Reason (in Spanish): ${motivo}`.slice(0, 1500),
      });
    }

    // 7. Archivos y fila (en borrador). El nombre se mira otra vez: pudo cogerlo otro estilo mientras tanto.
    ctx.avisar(0.9, "comprobando el estilo");
    fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(r.spec, null, 2));
    fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, url: e.url, creado_en: ahoraIso(), duracion_s: +duracion.toFixed(2), ...r.analisis }, null, 2));
    // Desde Competencia, un nombre ocupado no tira el crédito gastado: se pone el siguiente libre.
    let nombre = e.nombre;
    if (competencia) nombre = nombreLibre(db, ids.marca_id, e.nombre);
    else exigirNombreLibre(db, ids.marca_id, e.nombre);
    const ahora = ahoraIso();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, carpeta_menu, video_competencia_id) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?, ?, ?)").run(
      e.estilo_id, ids.marca_id, ids.persona_id, nombre, relativa, ahora, ahora, normalizarCarpeta(e.carpeta_menu) ?? CARPETA_POR_DEFECTO, e.video_competencia_id ?? null,
    );
    if (competencia) await muestraAutomatica(db, ids, e.estilo_id);
    return { datos: { estilo_id: e.estilo_id, nombre } };
  } catch (err) {
    if (!db.prepare("SELECT 1 FROM estilo WHERE id = ?").get(e.estilo_id)) fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  } finally {
    // Derechos (diseño §9): el reel ajeno no se queda; sí los fotogramas, la transcripción y analisis.json.
    // Las carpetas de los motores también: transcribir/entrada tiene un enlace duro (o copia) del reel y descargar/ la bajada.
    if (competencia) {
      for (const a of ["reel.mp4", "audio.wav"]) fs.rmSync(path.join(referencia, a), { force: true });
      for (const m of ["descargar", "transcribir"]) fs.rmSync(path.join(carpetaTrabajo(ctx.trabajo_id), m), { recursive: true, force: true });
    }
  }
}

/**
 * Diseño §7.4: muestra con el clip o bruto transcrito más reciente de la marca, solo de brutos propios (`archivo` o
 * `grabacion`; para un clip, el de su bruto): un bruto `url`/`youtube` puede ser de otro creador. Nunca un clip ya
 * editado (salida de una edición): saldría con doble subtítulo y su reloj no cuadra con la transcripción del bruto. Sin ninguno, o si la
 * muestra falla, el estilo se queda en borrador (el crédito ya se gastó y el estilo vale).
 */
async function muestraAutomatica(db: Database.Database, ids: { marca_id: string; persona_id: string }, estilo_id: string): Promise<void> {
  const propio = "b.origen IN ('archivo','grabacion') AND b.transcripcion_ruta IS NOT NULL AND b.eliminado_en IS NULL";
  const elegido = db
    .prepare(
      `SELECT 'clip' tipo, c.id, c.creado_en FROM clip c JOIN bruto b ON b.id = c.bruto_id WHERE c.marca_id = ? AND c.eliminado_en IS NULL AND c.ruta IS NOT NULL AND ${propio}
         AND NOT EXISTS (SELECT 1 FROM edicion e WHERE e.clip_id = c.id)
       UNION ALL SELECT 'bruto', b.id, b.creado_en FROM bruto b WHERE b.marca_id = ? AND b.ruta IS NOT NULL AND ${propio}
       ORDER BY creado_en DESC LIMIT 1`,
    )
    .get(ids.marca_id, ids.marca_id) as { tipo: "clip" | "bruto"; id: string } | undefined;
  if (!elegido) return;
  try {
    await ponerMuestra(db, ids.marca_id, estilo_id, { [`${elegido.tipo}_id`]: elegido.id });
    encolarValidacion(db, ids, estilo_id);
  } catch (e) {
    // El estilo vale igual; la ficha dice por qué no hay muestra y la persona elige otra en Estilos.
    const carpeta = rutaEnDatos((db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(estilo_id) as { carpeta: string | null } | undefined)?.carpeta ?? null);
    const mensaje = e instanceof Error ? e.message : String(e);
    if (carpeta) anotarFalloMuestra(carpeta, { mensaje, mensaje_en: (e instanceof ErrorApiLocal && e.mensaje_en) || mensaje });
  }
}

/** Guarda (o quita, con null) en analisis.json por qué falló la muestra automática. Sin analisis.json no hace nada. */
function anotarFalloMuestra(carpetaEstilo: string, fallo: FalloMuestra | null): void {
  const ruta = path.join(carpetaEstilo, "analisis.json");
  try {
    const j = JSON.parse(fs.readFileSync(ruta, "utf8")) as Record<string, unknown>;
    if (fallo) j.muestra_fallo = fallo;
    else if ("muestra_fallo" in j) delete j.muestra_fallo;
    else return;
    fs.writeFileSync(ruta, JSON.stringify(j, null, 2));
  } catch {
    // Sin analisis.json (estilo que no viene de un enlace): nada que anotar.
  }
}

export interface FalloMuestra {
  mensaje: string;
  mensaje_en: string;
}

/** `origen` de GET /api/estilos: el enlace y las listas de analisis.json; null si el estilo no viene de un enlace. */
export function origenDeEstilo(carpetaEstilo: string | null): ({ url: string; muestra_fallo?: FalloMuestra } & Analisis) | null {
  if (!carpetaEstilo) return null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(carpetaEstilo, "analisis.json"), "utf8")) as Record<string, unknown>;
    const a = validarAnalisis(j);
    const url = urlReelInstagram(j.url);
    const f = j.muestra_fallo as Partial<FalloMuestra> | undefined;
    const muestra_fallo = f && typeof f.mensaje === "string" && typeof f.mensaje_en === "string" ? { mensaje: f.mensaje, mensaje_en: f.mensaje_en } : undefined;
    return url && a.ok ? { url, ...a.analisis, ...(muestra_fallo ? { muestra_fallo } : {}) } : null;
  } catch {
    return null;
  }
}


// ── Muestra elegida de tus vídeos (POST /api/estilos/:id/muestra) ──

/**
 * Pone como muestra.mp4 del estilo el vídeo de un clip o un bruto de la marca (sin subir nada), con su transcripción en
 * el reloj de la muestra. Si dura más de 15 s, los primeros 15 s. Solo estilos en borrador o rotos (uno validado ya
 * tiene la suya). Se escribe en temporales y se cambia de nombre al final: si algo falla, no queda nada a medias.
 */
export async function ponerMuestra(db: Database.Database, marca_id: string, estilo_id: string, cuerpo: Record<string, unknown>): Promise<EstiloPublico> {
  const fila = db.prepare("SELECT id, nombre, motor, estado, validado_en, creado_en, carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(estilo_id, marca_id) as
    | (EstiloPublico & { carpeta: string | null })
    | undefined;
  const carpeta = fila ? rutaEnDatos(fila.carpeta) : null;
  if (!fila || !carpeta) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404);
  if (fila.estado === "validado") throw new ErrorApiLocal("estilo_validado", "Este estilo ya está validado con su muestra.", 409, { mensaje_en: "This style is already validated with its sample." });
  const clip_id = typeof cuerpo.clip_id === "string" && cuerpo.clip_id.trim() ? cuerpo.clip_id.trim() : null;
  const bruto_id = typeof cuerpo.bruto_id === "string" && cuerpo.bruto_id.trim() ? cuerpo.bruto_id.trim() : null;
  if (!clip_id === !bruto_id) throw invalido("Elige un clip (clip_id) o un vídeo en bruto (bruto_id), solo uno.", "Choose a clip (clip_id) or a raw video (bruto_id), only one.", "clip_id");

  let video: string | null;
  let rutaTr: string | null;
  let desde = 0;
  let hasta = Infinity;
  if (clip_id) {
    const c = leerClip(db, marca_id, clip_id);
    if (!c) throw new ErrorApiLocal("no_encontrado", "No existe ese clip.", 404);
    video = rutaEnDatos(c.ruta);
    rutaTr = rutaEnDatos(leerBruto(db, marca_id, c.bruto_id)?.transcripcion_ruta ?? null);
    desde = c.inicio_s;
    hasta = c.fin_s;
  } else {
    const b = leerBruto(db, marca_id, bruto_id as string);
    if (!b) throw new ErrorApiLocal("no_encontrado", "No existe ese vídeo.", 404);
    video = rutaEnDatos(b.ruta);
    rutaTr = rutaEnDatos(b.transcripcion_ruta);
  }
  if (!rutaTr || !fs.existsSync(rutaTr)) throw new ErrorApiLocal("sin_transcripcion", "Ese vídeo todavía no está transcrito. Transcríbelo antes o elige otro.", 409, { mensaje_en: "That video is not transcribed yet. Transcribe it first or choose another one." });
  if (!video || !fs.existsSync(video)) throw new ErrorApiLocal("archivo_falta", "No encuentro el archivo de ese vídeo.", 409, { mensaje_en: "I can't find that video's file." });
  const duracion = await medirDuracion(video);
  if (duracion === null) throw new ErrorApiLocal("video_ilegible", "Ese vídeo no se puede leer.", 409, { mensaje_en: "That video can't be read." });

  const corte = Math.min(duracion, MUESTRA_MAXIMA_S);
  const palabras = ((JSON.parse(fs.readFileSync(rutaTr, "utf8")) as { palabras?: { texto: string; inicio: number; fin: number }[] }).palabras ?? [])
    .filter((p) => p.inicio >= desde && p.fin <= hasta)
    .map((p) => ({ ...p, inicio: +(p.inicio - desde).toFixed(3), fin: +(p.fin - desde).toFixed(3) }))
    .filter((p) => p.fin <= corte);

  const tmpVideo = path.join(carpeta, `muestra.${process.pid}.tmp.mp4`);
  const tmpTr = path.join(carpeta, `transcripcion.${process.pid}.tmp.json`);
  try {
    if (duracion > MUESTRA_MAXIMA_S) {
      await ejecutar("ffmpeg", ["-v", "error", "-y", "-i", video, "-t", String(MUESTRA_MAXIMA_S), "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", tmpVideo], { timeout: 600_000 });
    } else {
      fs.copyFileSync(video, tmpVideo);
    }
    fs.writeFileSync(tmpTr, JSON.stringify({ palabras }));
    fs.renameSync(tmpVideo, path.join(carpeta, "muestra.mp4"));
    fs.renameSync(tmpTr, path.join(carpeta, "transcripcion.json"));
  } finally {
    fs.rmSync(tmpVideo, { force: true });
    fs.rmSync(tmpTr, { force: true });
  }
  anotarFalloMuestra(carpeta, null); // ya tiene muestra: el aviso de la automática sobra
  db.prepare("UPDATE estilo SET actualizado_en = ? WHERE id = ?").run(ahoraIso(), estilo_id);
  const { carpeta: _c, ...publico } = fila;
  return publico;
}
