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
import { MUESTRA_MAXIMA_S, NOMBRE_MAXIMO, encolarValidacion, faltanParaValidar, type EstiloPublico } from "./estilos";
import { ErrorMotorApp, carpetaTrabajo, ejecutarMotor, raizProyecto } from "./motores";
import { pedirJsonAClaude } from "./ia";
import { validarSpecCopiado } from "./spec-reelkit";
import { EJEMPLO_REPLICA, EJEMPLO_REPLICA_SUELTAS, FUENTES, LETRAS_PARECIDAS, esErrorDeReplica, fichaAEstilo, letraParecida, sanearReplica, validarReplica, videoMedido, type FichaLocal } from "./replica";
import { leerSecreto, simulando } from "./conexiones";
import { apuntarGastoScrapeCreators, conIntegracion } from "./integraciones";
import { mesDe } from "./competencia";
import { nuevoId } from "./ulid";
import { contarLlamada, descontarSiNoLlego } from "./ganchos-aprenden";
import { CARPETA_POR_DEFECTO, normalizarCarpeta } from "./estilos-carpetas";
import { crearClienteScrapeCreators } from "@/integraciones/scrapecreators/cliente";
import { aplicarAjustes, cuerpoDeAjustes, leerAjustes } from "./ajustes-estilo";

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
    que_pasara: `Se pedirá el Reel ${url} a ScrapeCreators (1 crédito), se bajará el vídeo y Claude copiará cómo está editado. El estilo nace en borrador y se prueba solo en tu vídeo transcrito más reciente (sin créditos); si no tienes, eliges una muestra después.`,
    que_pasara_en: `The Reel ${url} will be fetched with ScrapeCreators (1 credit), the video will be downloaded and Claude will copy how it is edited. The style starts as a draft and is tested by itself on your most recent transcribed video (no credits); if you have none, you choose a sample later.`,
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

// ── Lo medido (motor analisis_reel; Fase 7 réplica fiel, agente A: R1, R2, R7) ──

export interface SfxEvento {
  tipo: string;
  en: string;
  frecuencia: number;
  ganancia_db: number;
}
export interface Rafaga {
  archivo: string;
  t: number;
  motivo: "corte" | "subtitulo";
  tiempos: number[];
}
/** `datos` del motor analisis_reel (contracts/motores.md, «Motor analisis_reel»). */
export interface Medido {
  duracion_s: number;
  cortes: { t: number; tipo: string; dur_s: number; flash: boolean }[];
  zooms: { t: number; escala: number }[];
  flashes: number[];
  ritmo: { plano_medio_s: number; zoom_cada_s?: number; cortes_al_ritmo: boolean; tipos_corte?: Record<string, number>; cortes_en_pulso?: number };
  audio: null | {
    referencia_db: number;
    golpes: { t: number; tipo: string; forma?: string; dur_s: number; nivel_db: number; en: string | null }[];
    sfx_eventos: SfxEvento[];
    musica: { bpm: number; energia: "baja" | "media" | "alta" | null; claridad?: number; fase_s?: number } | null;
  };
  rafagas: Rafaga[];
  /** Parte (0–1) de las palabras del subtítulo que salen resaltadas; null si no se pudo medir. */
  resaltado_frecuencia?: number | null;
  /** P8 (22-dic): brillo, contraste y saturación medios de los fotogramas (ffmpeg signalstats, 0–1); null si no se pudo. */
  imagen?: { brillo: number; contraste: number; saturacion: number } | null;
}

/** Cuántas tiras de ráfaga pide la app: cada una es una imagen más para Claude y sale del tope de fotogramas. */
export const RAFAGAS_MAXIMAS = 12;
const TIEMPO_MEDIR_MS = 10 * 60_000;
const TIPOS_SFX_DEL_SPEC = ["whoosh", "pop", "impact", "riser"] as const; // los que reelkit enciende con audio.<tipo>

const objetoPlano = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Contrato del spec (diseño 2026-12-20 réplica fiel): lo medido manda sobre lo que Claude deduce de los fotogramas.
 * `ritmo` sale entero del motor; `audio.sfx_eventos` y `audio.musica`, de lo que se oyó. Con golpes medidos, además
 * `audio.sfx: "propios"` y cada tipo encendido o apagado según suene o no. Sin audio o sin golpes, el audio de Claude
 * se queda como estaba.
 */
export function fusionarMedido(spec: Record<string, unknown>, m: Medido | null): Record<string, unknown> {
  if (!m) return spec;
  const { cortes_en_pulso: _, ...ritmo } = m.ritmo;
  // P7 (22-dic): ritmo.acelera_final lo ve Claude en los cambios de plano medidos; lo demás de ritmo, lo medido.
  const acelera = objetoPlano(spec.ritmo) ? spec.ritmo.acelera_final : undefined;
  const r: Record<string, unknown> = { ...spec, ritmo: acelera === undefined ? ritmo : { ...ritmo, acelera_final: acelera } };
  const audio: Record<string, unknown> = objetoPlano(spec.audio) ? { ...spec.audio } : {};
  const eventos = m.audio?.sfx_eventos ?? [];
  if (eventos.length) {
    audio.sfx = "propios";
    audio.sfx_eventos = eventos;
    for (const t of TIPOS_SFX_DEL_SPEC) audio[t] = eventos.some((e) => e.tipo === t || (t === "pop" && e.tipo === "click"));
  }
  const mu = m.audio?.musica;
  if (mu?.energia) {
    audio.musica = { bpm: mu.bpm, energia: mu.energia, ...(mu.claridad !== undefined && { claridad: mu.claridad }), ...(mu.fase_s !== undefined && { fase_s: mu.fase_s }) };
  }
  if (Object.keys(audio).length) r.audio = audio;
  // Va junto a resaltado_color (look.caption); el render resalta esa parte de las palabras.
  if (typeof m.resaltado_frecuencia === "number") {
    const look = objetoPlano(spec.look) ? spec.look : {};
    r.look = { ...look, caption: { ...(objetoPlano(look.caption) ? look.caption : {}), resaltado_frecuencia: m.resaltado_frecuencia } };
  }
  // P8: brillo, contraste y saturación de look.video, medidos (no a ojo); degradado, viñeta y grano siguen siendo de Claude.
  if (m.imagen) {
    const look = objetoPlano(r.look) ? r.look : {};
    r.look = { ...look, video: { ...(objetoPlano(look.video) ? look.video : {}), ...videoDelReel(spec, m.imagen) } };
  }
  return r;
}

/** Revisión A3: lo medido es el fotograma entero, con lo que el motor vuelve a dibujar aparte. Con marco «franjas», el
 * brillo y la saturación son los de la zona del vídeo (se quita la luz de las franjas); con planos en blanco y negro, la
 * saturación medida no manda. shortcut: la viñeta y el degradado aún cuentan en el brillo; calibrar con brutos reales. */
function videoDelReel(spec: Record<string, unknown>, imagen: NonNullable<Medido["imagen"]>): Partial<ReturnType<typeof videoMedido>> {
  let { brillo, saturacion } = imagen;
  const marco = spec.marco;
  if (objetoPlano(marco) && marco.tipo === "franjas" && typeof marco.alto === "number" && marco.alto > 0 && marco.alto <= 1) {
    const hex = typeof marco.color === "string" && /^#[0-9a-f]{6}$/i.test(marco.color) ? marco.color : "#000000";
    const [rr, gg, bb] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lumaFranjas = 0.299 * rr + 0.587 * gg + 0.114 * bb; // signalstats YAVG es luma BT.601
    brillo = Math.max(0, (brillo - (1 - marco.alto) * lumaFranjas) / marco.alto);
    saturacion /= marco.alto; // shortcut: supone franjas sin color (las del reel casi siempre son negras o blancas)
  }
  const v: Partial<ReturnType<typeof videoMedido>> = videoMedido({ ...imagen, brillo, saturacion });
  const look = objetoPlano(spec.look) ? spec.look : {};
  if (typeof look.planos_bn === "number" && look.planos_bn > 0) delete v.saturation;
  return v;
}

/** fusionarMedido y, si lo medido no cumple el contrato (un motor viejo o un reel raro), se quita lo que no vale:
 * lo de Claude ya pasó validarSpecCopiado, así que `quitado` solo trae claves medidas. */
export function fusionarMedidoValido(spec: Record<string, unknown>, m: Medido | null): { spec: Record<string, unknown>; quitado: string[] } {
  const fusion = fusionarMedido(spec, m);
  const e: string[] = [];
  validarReplica(fusion, e);
  return e.length ? sanearReplica(fusion) : { spec: fusion, quitado: [] };
}

const lista = (xs: string[], vacio: string) => (xs.length ? xs.join(", ") : vacio);
const contar = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {})).map(([k, n]) => `${n} ${k}`).join(", ");

/** R5: si Claude puso una letra de pago o de sistema que está en LETRAS_PARECIDAS, se cambia por su libre y se apunta en
 * analisis.aproximado. Trabaja sobre la respuesta cruda de Claude (antes de validar); lo demás, igual que llegó. */
export function letraLibre(j: Record<string, unknown>): Record<string, unknown> {
  const look = objetoPlano(j.spec) && objetoPlano(j.spec.look) ? j.spec.look : null;
  if (!look) return j;
  let nuevo = look;
  const avisos: { que: string; como: string; tiempo_s: null }[] = [];
  for (const clave of ["font", "font_titulo"] as const) { // P8: también la letra de titulares (revisión A2)
    const font = look[clave];
    if (typeof font !== "string") continue;
    const libre = letraParecida(font);
    if (!libre || libre === font) continue;
    nuevo = { ...nuevo, [clave]: libre };
    // Solo cambia mayúsculas (anton → Anton): no hace falta avisar.
    if (libre.toLowerCase() !== font.trim().toLowerCase()) avisos.push({ que: `Letra ${font} → ${libre}`.slice(0, TEXTO_MAXIMO), como: "la del Reel es de pago o de sistema; se usa la libre más parecida", tiempo_s: null });
  }
  if (nuevo === look) return j;
  const spec = { ...(j.spec as Record<string, unknown>), look: nuevo };
  const a = objetoPlano(j.analisis) ? j.analisis : null;
  const analisis = a && Array.isArray(a.aproximado) && avisos.length ? { ...a, aproximado: [...a.aproximado, ...avisos] } : j.analisis;
  return { ...j, spec, analisis };
}

/** Lo medido en analisis.json: lo que se midió va a copiado; lo que no se pudo medir, a aproximado con cómo se suple. */
export function medidoEnAnalisis(m: Medido | null, motivo: string | null, analisis: Analisis, spec: Record<string, unknown> = {}): Analisis {
  const copiado = [...analisis.copiado];
  const aproximado = [...analisis.aproximado];
  if (!m) {
    aproximado.push({ que: `Ritmo, sonidos y música sin medir${motivo ? ` (${motivo})` : ""}`.slice(0, TEXTO_MAXIMO), como: "los deduce Claude mirando los fotogramas", tiempo_s: null });
  } else {
    const tipos = m.cortes.length ? ` (${contar(m.cortes.map((c) => c.tipo))})` : "";
    copiado.push({ que: `Ritmo medido: un plano cada ${m.ritmo.plano_medio_s} s${tipos}${m.ritmo.zoom_cada_s ? `, un zoom cada ${m.ritmo.zoom_cada_s} s` : ""}`.slice(0, TEXTO_MAXIMO), tiempo_s: null });
    if (m.imagen) {
      const v = videoDelReel(spec, m.imagen);
      copiado.push({ que: `Imagen medida: brillo ${v.brightness}, contraste ${v.contrast}${v.saturation === undefined ? "" : ` y saturación ${v.saturation}`} (look.video)`, tiempo_s: null });
    }
    if (!m.audio) aproximado.push({ que: "Sonidos y música: el reel no tiene audio", como: "sin efectos medidos; la música la eliges tú", tiempo_s: null });
    else {
      const golpes = m.audio.golpes.filter((g) => g.en);
      if (golpes.length) copiado.push({ que: `Efectos de sonido medidos: ${contar(golpes.map((g) => g.tipo))}, en los mismos tipos de momento (con sonidos propios de licencia libre)`.slice(0, TEXTO_MAXIMO), tiempo_s: null });
      else aproximado.push({ que: "Efectos de sonido: no se oyó ninguno claro", como: "el estilo va sin efectos medidos; Claude decide por los fotogramas", tiempo_s: null });
      if (m.audio.musica?.energia) aproximado.push({ que: `Música: ${m.audio.musica.bpm} bpm, energía ${m.audio.musica.energia}`, como: "se elige una pista propia o libre de ritmo parecido; la del reel no se copia", tiempo_s: null });
      else aproximado.push({ que: "Música: sin pulso claro que medir", como: "la pista se elige por la energía del vídeo o la de tu marca", tiempo_s: null });
    }
  }
  return { ...analisis, copiado: copiado.slice(0, LISTA_MAXIMA), aproximado: aproximado.slice(0, LISTA_MAXIMA) };
}

/** Las líneas del prompt con lo medido y las ráfagas. */
export function lineasMedido(m: Medido, carpetaRafagas: string): string[] {
  const f2 = (x: number) => x.toFixed(2);
  const lineas = [
    "- Medido en el vídeo y el audio (manda sobre lo que deduzcas de los fotogramas):",
    `  - Cortes (segundo y tipo): ${lista(m.cortes.map((c) => `${f2(c.t)} ${c.tipo}${c.flash ? " con flash" : ""}`), "ninguno")}`,
    `  - Flashes que NO son cortes: ${lista(m.flashes.map(f2), "ninguno")}`,
    `  - Zooms dentro del mismo plano: ${lista(m.zooms.map((z) => `${f2(z.t)} (×${z.escala})`), "ninguno")}`,
    `  - Ritmo: un plano cada ${m.ritmo.plano_medio_s} s${m.ritmo.zoom_cada_s ? `, un zoom cada ${m.ritmo.zoom_cada_s} s` : ""}${m.ritmo.tipos_corte ? `, tipos de corte: ${Object.entries(m.ritmo.tipos_corte).map(([k, v]) => `${k} ${Math.round(v * 100)} %`).join(", ")}` : ""}; cortes al pulso de la música: ${m.ritmo.cortes_al_ritmo ? "sí" : "no"}`,
  ];
  if (m.imagen) {
    lineas.push(`  - Imagen (media de los fotogramas, ffmpeg signalstats): brillo ${m.imagen.brillo}, contraste ${m.imagen.contraste}, saturación ${m.imagen.saturacion} → la app pone look.video brightness, contrast y saturation desde esto (sin la luz de las franjas del marco; con look.planos_bn, la saturación es tuya); tú, gradient, vignette y grain`);
  }
  if (!m.audio) lineas.push("  - Audio: el Reel no tiene sonido");
  else {
    lineas.push(`  - Golpes de sonido (segundo, tipo y momento): ${lista(m.audio.golpes.map((g) => `${f2(g.t)} ${g.tipo}${g.forma ? ` ${g.forma}` : ""}${g.en ? ` (${g.en})` : ""}`), "ninguno")}`);
    lineas.push(`  - Música: ${m.audio.musica ? `${m.audio.musica.bpm} bpm, energía ${m.audio.musica.energia}` : "sin pulso claro"}`);
  }
  if (m.rafagas.length) {
    lineas.push(`- Ráfagas en ${carpetaRafagas} (cada tira son 5 fotogramas seguidos a 12 fps, de izquierda a derecha: mira CÓMO entra cada palabra del subtítulo y cómo es cada transición; míralas con Read):`);
    for (const r of m.rafagas) lineas.push(`  ${r.archivo} — ${r.motivo === "corte" ? "corte" : "cambio de subtítulo"} en ${f2(r.t)} s (${f2(r.tiempos[0])}–${f2(r.tiempos[r.tiempos.length - 1])} s)`);
  }
  return lineas;
}

/**
 * Corre el motor analisis_reel dentro del trabajo y copia a referencia/ sus tiras (rafagas/) y su JSON. Si falla, el
 * análisis sigue como antes (cambios de plano de ffmpeg y lo que vea Claude): el crédito ya está gastado. Cancelar o
 * quedarse sin disco sí paran el trabajo.
 */
async function medirReel(ctx: Contexto, marca_id: string, reel: string, transcripcion: string | null, referencia: string): Promise<{ medido: Medido | null; motivo: string | null }> {
  try {
    const r = await ejecutarMotor({
      motor: "analisis_reel",
      trabajo_id: ctx.trabajo_id,
      marca_id,
      entradas: transcripcion ? { video: reel, transcripcion } : { video: reel },
      opciones: { rafagas_max: RAFAGAS_MAXIMAS },
      subcarpeta: "analisis_reel",
      tiempoMaximoMs: TIEMPO_MEDIR_MS,
    });
    const medido = r.datos as unknown as Medido;
    const carpetaRafagas = path.join(referencia, "rafagas");
    fs.mkdirSync(carpetaRafagas, { recursive: true });
    for (const a of r.archivos) {
      if (a.tipo === "imagen") fs.copyFileSync(a.ruta_absoluta, path.join(carpetaRafagas, path.basename(a.ruta)));
      if (a.tipo === "json") fs.copyFileSync(a.ruta_absoluta, path.join(referencia, "analisis_reel.json"));
    }
    medido.rafagas = (medido.rafagas ?? []).filter((x) => fs.existsSync(path.join(carpetaRafagas, x.archivo)));
    return { medido, motivo: null };
  } catch (e) {
    if (e instanceof ErrorMotorApp && (e.codigo === "cancelado" || e.codigo === "sin_espacio")) throw e;
    return { medido: null, motivo: e instanceof Error ? e.message : String(e) };
  }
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
  /** Lo medido por analisis_reel (null o ausente si no se pudo medir). */
  medido?: Medido | null;
  carpetaRafagas?: string;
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
    ...(d.medido
      ? lineasMedido(d.medido, d.carpetaRafagas ?? "")
      : [`- Golpes de sonido agudo en los cambios de plano (posibles whooshes): ${d.golpes === null || d.golpes === undefined ? "el Reel no tiene audio" : d.golpes.length ? d.golpes.map((c) => c.toFixed(2)).join(", ") : "ninguno"}`]),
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
    "2. spec, con el vocabulario de spec.md y solo estas claves arriba: _nota, brand, captions, presenter, scenes, cta, audio, look, transitions, hook, graficos, rotulo, marco, formato, broll, ritmo (solo acelera_final) (sin teaser).",
    "   - El objetivo es REPLICAR la edición lo más fiel posible con «Replicating a copied style» de spec.md: mira bien los fotogramas.",
    "   - brand: accent, good, bad, ink (#rrggbb) con los colores que se ven en el Reel (la marca de cada persona los cambia al editar).",
    "   - captions: max_words (1–6) = cuántas palabras salen a la vez; highlight y green solo con palabras genéricas; sin force_times.",
    // P8 (22-dic): la lista entera aquí (spec.md traía solo las 13 primeras: «TikTok Sans → Inter» del Estilo 10).
    `   - look.font y look.font_titulo: una de ${FUENTES.join(", ")}.`,
    `   - look: font (la de la lista más parecida a la del Reel; si la del Reel es de pago o de sistema, pon la libre de esta tabla y apúntalo en aproximado como «letra X → Y»: ${Object.entries(LETRAS_PARECIDAS).map(([pago, libre]) => `${pago} → ${libre}`).join(", ")}), ` +
    "caption (tamaño, grosor, mayúsculas, color (white, ink o el #RRGGBB exacto del Reel), resaltado_color (#RRGGBB de las palabras clave, si van de otro color), cómo se marcan las palabras clave, contorno, sombra, altura y, si el subtítulo va en dos líneas de distinto tamaño, lines 2; anim según cómo entran las palabras: pop, rise, type, none, barrido = cada palabra se descubre con un barrido de izquierda a derecha, golpe = cada palabra entra de golpe desde un lado distinto, pildora = el grupo en una píldora clara y la palabra dicha se oscurece, resalte = una caja de color barre detrás de la palabra dicha, maquina = letra a letra con cursor, crece = la palabra dicha crece y las clave van más grandes, rebote = cada palabra entra con un rebote elástico desde abajo, enfoque = cada palabra pasa de borrosa a nítida) y video (degradado, viñeta, grano; contraste, saturación y brillo solo si no hay imagen medida).",
    "   - presenter: auto { every, zoom } con el ritmo de los cortes y zooms del Reel (y presenter.zooms, ver abajo) y, si la cámara se mueve hasta el zoom en vez de saltar, camara: punch_in (movimiento rápido), paneo (lento) o inclinacion (acercar con un giro leve) en presenter.camara. Sin cuts ni face (son de otro vídeo).",
    "   - transitions: las que se ven entre planos (zoom_blur = desenfoque con zoom, flash = fogonazo de luz, whip = barrido, glitch, shake, wipe = franja de color que barre el corte, whip_pan = paneo rápido muy desenfocado, zoom_through = zoom que atraviesa el plano, zoom_punch = golpe de zoom hacia dentro con desenfoque radial, flash_blanco = sube a blanco y baja al plano nuevo, desenfoque_mov = el plano sale de lado torcido y borroso y entra el otro, fundido_negro = el plano baja a negro y el siguiente sube desde negro: fotogramas casi negros justo en el corte), intro si el Reel empieza con una, y every.",
    // Réplica idéntica (22-dic): P2, P4, P6 y P7. Cada clave solo si los fotogramas la enseñan; si no, no la pongas.
    "   - look.entrada_negro_s (0–1,5 s) si el primer fotograma es negro y la imagen aparece poco a poco; look.salida_negro_s (0–2 s) si el Reel acaba bajando a negro. Los textos siguen por encima del negro.",
    "   - look.planos_bn (0–1): la fracción de planos en blanco y negro si el Reel alterna planos en color y en blanco y negro; look.oscurecer_antes_corte: true si cada plano se oscurece justo antes de cortar. Si todo el Reel va en blanco y negro, mejor look.video.saturation 0.",
    "   - look.caption.italic: true si el subtítulo va en cursiva; captions.upper_clave: true si solo la palabra resaltada va en MAYÚSCULAS (si va todo en mayúsculas, look.caption.upper).",
    // P8 (22-dic, fidelidad visual): cada clave solo si los fotogramas la enseñan.
    "   - look.font_titulo: la letra del rótulo, el gancho y el cierre si no es la del subtítulo (si es la misma, no la pongas).",
    "   - look.caption.weight: el grosor del subtítulo (400 fino, 500, 600, 700, 800 o 900 muy grueso); look.caption.weight_clave: el de la palabra clave si va más gruesa (o más fina) que el resto. size desde 24 px.",
    '   - look.caption.mezcla: "diferencia" si el texto blanco se invierte con lo que tiene detrás (negro sobre zonas claras, el color contrario sobre colores). Si no, no la pongas.',
    '   - look.caption.anim "fundido": cada palabra aparece fundiéndose (sin moverse); con look.caption.fundido_s (0,05–0,4 s), lo que tarda en verse entera.',
    "   - rotulo y hook: fondo_color (#RRGGBB de la caja, si va en caja), contorno (px de 0 a 12, si las letras llevan borde) y contorno_color (#RRGGBB del borde); hook.sombra (ninguna, suave o dura) y rotulo.sombra ninguna si las letras no llevan sombra.",
    "   - presenter.zooms: [{ en_frac (0–1, en qué parte del vídeo), zoom (1–1,5) }] si el Reel hace un zoom puntual una o pocas veces (no repetido): uno por zoom que se vea (míralo en los zooms medidos). Si hace zoom cada pocos segundos, eso es presenter.auto.",
    "   - brand.accent: null si el Reel no tiene ningún color de acento (todo el texto de un color, sin cajas ni palabras de otro color). No te inventes uno con los colores de la escena.",
    "   - ritmo.acelera_final (0–1): si en el último tercio los planos duran bastante menos que antes (mira los cambios de plano medidos), cuánto más cortos: 0,5 = la mitad. Si no se acelera, no lo pongas.",
    '   - cta.activo: false si el Reel no enseña ninguna llamada a la acción (ni «comenta», ni caja, ni texto final que pida algo): así el vídeo no lleva cierre. Si la enseña, no pongas la clave.',
    '   - hook: si el Reel abre con un título grande con sus primeras palabras, words, dur, style e y (style "caption" si el título tiene el mismo aspecto que el subtítulo de dos líneas; anim "desenfoque" si el título se va hacia arriba desenfocándose; anim "prisma" si entra enfocándose con franjas roja y azul a los lados). Si no, no pongas la clave hook.',
    "   - look.progress: false salvo que el Reel tenga una barra de progreso arriba.",
    "   - graficos: si el Reel pone gráficos animados sobre la persona, { cada_s (cada cuántos segundos sale uno, 4–15), tipos } con los tipos más parecidos: nota (tarjeta con la frase clave), dato (número que cuenta), lista (puntos con check a pantalla completa), golpe (una palabra a pantalla completa), icono (icono o emoji que salta), versus (✗ una cosa / ✓ otra), objeto3d (objeto 3D que salta: carpeta, monedas, trofeo, cohete, bombilla, check, cruz, regalo, corazón, rayo, reloj, maletín, estrella, flecha, candado, megáfono, diana o casa; úsalo si el Reel tiene iconos u objetos en 3D). Sus textos NO van en el spec: al editar cada clip se escriben con lo que dice esa persona.",
    '   - broll: si el Reel corta a planos de recurso (sitios, objetos, acciones) mientras la persona habla, { cada_s (cada cuántos segundos, 3–20), fuentes: ["stock", "bruto", "captura"] } (captura = la página oficial de lo que se nombra, si el clip la tiene). Los planos concretos NO van en el spec: al editar cada clip se eligen con lo que dice esa persona.',

    '   - rotulo: si en los fotogramas hay un texto que se queda quieto en pantalla, aparte de lo que se dice (un título fijo arriba que no cambia palabra a palabra), { texto: "gancho" (el gancho del vídeo de cada persona) o "primera_frase" (lo primero que dice), desde_s, hasta: "final", "cierre" o segundos, y, size, lineas (1–4), color, fondo: ninguno, caja (rótulo dentro de un recuadro) o franja (banda de lado a lado), sombra: ninguna, suave o dura, upper, italic, salida_s (si se desvanece al irse) }. Su texto NUNCA es el del Reel: lo pone el clip de cada persona. Mientras se ve, el gancho (hook) no sale. Si el texto cambia con la voz, eso son subtítulos, no rotulo.',
    '   - marco: si el vídeo no ocupa toda la pantalla y va en una banda con franjas lisas arriba y abajo (vídeo casi cuadrado), { tipo: "franjas", alto: la fracción de la altura que ocupa el vídeo (0,4–0,9; 1:1 = 0,5625), color: el #RRGGBB de las franjas }. Si el vídeo llena la pantalla, no pongas marco.',
    '   - formato: "texto_musica" solo si el Reel no tiene voz (nadie habla: solo música y un texto en pantalla). Entonces no hay subtítulos, rotulo es obligatorio y la música también (la elige la app con lo medido). Si alguien habla, no pongas formato.',
    '   - audio.voz: solo con formato "texto_musica": "silenciar" (por defecto, sin la voz del clip) o "mantener" (la voz baja al 30 % debajo de la música).',
    '   - cta.style: "texto" si el Reel no enseña una caja de comentario en pantalla; "box" si la enseña; "sting" si es texto y la palabra cae a su tamaño con un destello.',
    "   - Nada del Reel que sea contenido (frases, títulos con su texto, gráficos, planos de B-roll) entra en el spec: el spec se usará con clips de otras personas.",
    `   - Ejemplo de las claves de réplica (cambia los valores según el Reel; usa SOLO estos nombres y valores permitidos, sin inventar otros): ${JSON.stringify(EJEMPLO_REPLICA)}; y estas, dentro de captions, cta y ritmo: ${JSON.stringify(EJEMPLO_REPLICA_SUELTAS)}`,
    "   - scenes: [] siempre (las escenas llevan tiempos y textos del vídeo original).",
    '   - cta: keyword "PALABRA" (la pone la persona al editar), label, desde_el_final (1–15 s), box_at, type_at, punch_at, dm_at (0–15 s), dm_text, style.',
    '   - audio: sfx_gain (0–1,5) y, si hay golpes de sonido en los cortes o el Reel suena editado, sfx: "propios" con whoosh, pop, impact y riser (true/false). Sin music ni audio.extra.',
    '3. analisis: puntos {"que": texto corto en español, "tiempo_s": segundo del Reel o null si es de todo el vídeo}.',
    '   En aproximado añade "como" (cómo lo hace reelkit); en no_copiado añade "por_que".',
    "   Lo que el vocabulario replica va a copiado; lo que replica a medias (otra letra parecida, otra transición) a aproximado con «como»; lo que no sabe hacer (gráficos con texto del original, música, el sonido exacto del Reel…) a no_copiado.",
    "   El B-roll se replica como gramática: el ritmo y las fuentes del B-roll (broll.cada_s y broll.fuentes) van a aproximado con «como»; los planos concretos de B-roll del Reel van a no_copiado (son de otro vídeo).",
    "4. No inventes: si los fotogramas no lo muestran, no lo afirmes. Como mucho 30 puntos por lista.",
    ...(d.medido
      ? [
          "5. ritmo, audio.sfx_eventos y audio.musica los pone la app con lo medido: no los escribas (salvo ritmo.acelera_final). Usa lo medido para decidir transitions (zoom → zoom_blur o zoom_through, barrido → whip o whip_pan, con flash → flash), presenter.auto (every parecido a cada cuánto hay un zoom), audio (sfx_gain) y, con las ráfagas, look.caption.anim y hook.",
        ]
      : []),
  ].join("\n");
}

/**
 * R9 (front fácil): si el spec trae broll, analisis.json dice que su gramática (cada cuántos segundos y qué fuentes) se
 * replica aunque Claude no lo pusiera; los planos concretos del original siguen en no_copiado.
 */
export function brollEnAnalisis(spec: Record<string, unknown>, analisis: Analisis): Analisis {
  const b = spec.broll && typeof spec.broll === "object" && !Array.isArray(spec.broll) ? (spec.broll as { cada_s?: unknown; fuentes?: unknown }) : null;
  if (!b || [...analisis.copiado, ...analisis.aproximado].some((p) => /b-?roll/i.test(p.que))) return analisis;
  const fuentes = Array.isArray(b.fuentes) && b.fuentes.length ? ` (${b.fuentes.join(", ")})` : "";
  const cada = typeof b.cada_s === "number" ? ` cada ${b.cada_s} s` : "";
  return {
    ...analisis,
    aproximado: [...analisis.aproximado, { que: `B-roll${cada}${fuentes}`, como: "los planos se eligen al editar cada clip con lo que dice esa persona; los del Reel no se copian", tiempo_s: null }],
  };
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
  /** Volver a analizar un estilo que ya existe desde su reel guardado (sin ScrapeCreators ni descarga). */
  reanalizar?: true;
  /** B2 · CLIP-17: «Desde un vídeo mío». El estilo sale de un bruto propio con el motor estilo_local (sin créditos ni Claude). */
  bruto_id?: string;
}

interface Contexto {
  trabajo_id: string;
  marca_id: string;
  avisar(progreso: number, paso: string): void;
}

/** El reel original guardado en la carpeta del estilo. */
export const rutaReelGuardado = (carpetaEstilo: string) => path.join(carpetaEstilo, "referencia", "reel.mp4");

const sinReel = () =>
  new ErrorApiLocal("sin_reel", "Este estilo no tiene guardado el reel original: no se puede volver a analizar gratis.", 409, {
    mensaje_en: "This style doesn't have the original reel saved: it can't be analysed again for free.",
  });

/** Al volver a analizar, lo que la persona puso en el panel de ajustes y el interruptor de modo pasan al spec nuevo. */
export function conAjustesGuardados(dir: string, spec: Record<string, unknown>): Record<string, unknown> {
  let viejo: Record<string, unknown>;
  try {
    viejo = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8")) as Record<string, unknown>;
  } catch {
    return spec;
  }
  const a = leerAjustes(viejo);
  const pedido: Record<string, unknown> = { ...cuerpoDeAjustes(a), modo: a.modo };
  // Sin tamaño guardado, leerAjustes da el de por defecto: manda el del análisis nuevo.
  const caption = (viejo.look as { caption?: { size?: unknown } } | undefined)?.caption;
  if (typeof caption?.size !== "number") delete pedido.tam_subtitulos;
  // Igual con el cierre: solo un cta.activo false guardado (la persona lo apagó) pisa al que detecta el análisis nuevo.
  if ((viejo.cta as { activo?: unknown } | undefined)?.activo !== false) delete pedido.con_cierre;
  // C2 (auditoría 22-dic): lo mismo con anim, cierre y gancho; sin la clave en el viejo, leerAjustes da el de por defecto.
  if ((caption as { anim?: unknown } | undefined)?.anim === undefined) delete pedido.anim_subtitulo;
  if ((viejo.cta as { style?: unknown } | undefined)?.style === undefined) delete pedido.cierre;
  if ((viejo.hook as { anim?: unknown } | undefined)?.anim === undefined) delete pedido.gancho;
  // «destacar» puede no estar entre los gráficos del spec nuevo: entonces se pasa lo demás.
  const r = aplicarAjustes(spec, pedido);
  if (r.ok) return r.spec;
  const sinDestacar = aplicarAjustes(spec, { ...pedido, destacar: null });
  return sinDestacar.ok ? sinDestacar.spec : { ...spec, modo: a.modo };
}

/**
 * Pasos 1–2: ScrapeCreators (el enlace directo al vídeo; el gasto se anota ANTES de pedir, como Competencia) y bajarlo
 * con el motor descargar a `reel`. Devuelve la canción del reel.
 */
async function bajarReel(db: Database.Database, ids: { marca_id: string; persona_id: string }, url: string, red: string | null, ctx: Contexto, reel: string): Promise<string | null> {
  ctx.avisar(0.05, "pidiendo el reel");
  const simular = simulando();
  if (!simular && !leerSecreto(db, ids.marca_id, "scrapecreators")) throw new ErrorApiLocal("sin_clave", "Falta la clave de ScrapeCreators. Añádela en Ajustes → Conexiones.", 400, { mensaje_en: "The ScrapeCreators key is missing. Add it in Settings → Connections." });
  const cliente = crearClienteScrapeCreators({
    clave: () => leerSecreto(db, ids.marca_id, "scrapecreators"),
    simular,
    antesDeGastar: (g) => apuntarGastoScrapeCreators(db, ids, g.creditos, `estilo_enlace ${g.referencia}`),
  });
  const post = await conIntegracion<{ videoUrl: string | null; cancion: string | null }>(db, ids, "estilos.enlace", () => (red === "tiktok" ? cliente.videoDeTikTok({ url }) : cliente.post({ url })));
  if (!post.videoUrl) throw new ErrorApiLocal("reel_sin_video", "Ese enlace no es un vídeo (puede ser una foto o un carrusel). Pega el enlace de un Reel.", 409, { mensaje_en: "That link is not a video (it may be a photo or a carousel). Paste the link of a Reel." });

  ctx.avisar(0.15, "descargando");
  const bajada = await ejecutarMotor({ motor: "descargar", trabajo_id: ctx.trabajo_id, marca_id: ids.marca_id, entradas: {}, opciones: { url: post.videoUrl }, subcarpeta: "descargar" });
  const video = bajada.archivos.find((a) => a.tipo === "video");
  if (!video) throw new ErrorApiLocal("resultado_invalido", "La descarga no devolvió ningún vídeo.", 502, { mensaje_en: "The download did not return any video." });
  try {
    fs.renameSync(video.ruta_absoluta, reel);
  } catch {
    fs.copyFileSync(video.ruta_absoluta, reel);
  }
  return post.cancion;
}

/**
 * POST /api/estilos/:id/reanalizar: la entrada del trabajo `estilo_enlace` para volver a analizar un estilo copiado de un
 * reel desde su reel guardado (0 créditos). 404 si no existe; 409 sin_reel sin enlace o sin reel; 409 analizando.
 */
export function pedidoReanalizar(db: Database.Database, marca_id: string, estilo_id: string): EntradaEnlace {
  const fila = db.prepare("SELECT nombre, carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(estilo_id, marca_id) as { nombre: string; carpeta: string | null } | undefined;
  if (!fila) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404, { mensaje_en: "That style doesn't exist." });
  const origen = origenDeEstilo(rutaEnDatos(fila.carpeta));
  if (!origen?.reel_guardado || !origen.url) throw sinReel();
  const enMarcha = db
    .prepare("SELECT 1 FROM trabajo WHERE marca_id = ? AND tipo = 'estilo_enlace' AND estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND json_extract(entrada_json, '$.estilo_id') = ? LIMIT 1")
    .get(marca_id, estilo_id);
  if (enMarcha) throw new ErrorApiLocal("analizando", "Este estilo ya se está analizando. Espera a que acabe.", 409, { mensaje_en: "This style is already being analysed. Wait for it to finish." });
  return { estilo_id, url: origen.url, nombre: fila.nombre, reanalizar: true, dominio: { estilo_id } };
}

export async function analizarReel(db: Database.Database, ids: { marca_id: string; persona_id: string }, e: EntradaEnlace, ctx: Contexto): Promise<{ datos: { estilo_id: string; nombre: string } }> {
  if (!/^[0-9A-Z]{26}$/.test(e.estilo_id)) throw new ErrorApiLocal("entrada_invalida", "El trabajo no trae un estilo válido.", 400, { mensaje_en: "The job does not carry a valid style." });
  if (e.bruto_id) return analizarVideoPropio(db, ids, { ...e, bruto_id: e.bruto_id }, ctx);
  const relativa = `estilos/${e.estilo_id}`;
  const dir = path.join(carpetaDatos(), relativa);
  const referencia = path.join(dir, "referencia");
  // Clonar desde Competencia: la red sale del reel guardado (de esta marca y vivo), antes de gastar nada.
  const competencia = e.video_competencia_id
    ? (db.prepare("SELECT c.red FROM video_competencia v JOIN cuenta_competencia c ON c.id = v.cuenta_competencia_id WHERE v.id = ? AND v.marca_id = ? AND v.eliminado_en IS NULL").get(e.video_competencia_id, ids.marca_id) as { red: string } | undefined)
    : null;
  if (competencia === undefined) throw new ErrorApiLocal("no_encontrado", "Ese vídeo de la competencia ya no existe.", 404, { mensaje_en: "That competitor video no longer exists." });
  // Volver a analizar (POST /api/estilos/:id/reanalizar): el estilo ya existe y se sigue desde su reel guardado.
  const existente = e.reanalizar === true;
  const filaExistente = existente
    ? (db.prepare("SELECT video_competencia_id FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(e.estilo_id, ids.marca_id) as { video_competencia_id: string | null } | undefined)
    : null;
  if (filaExistente === undefined) {
    throw new ErrorApiLocal("no_encontrado", "Ese estilo ya no existe.", 404, { mensaje_en: "That style no longer exists." });
  }
  const reel = rutaReelGuardado(dir);
  let fallo = false;
  try {
    fs.mkdirSync(referencia, { recursive: true });
    let cancion: string | null = null;
    if (existente) {
      // Sin ScrapeCreators ni descarga (0 créditos). Fotogramas y ráfagas, de cero.
      if (!fs.existsSync(reel)) throw sinReel();
      for (const d of ["fotogramas", "rafagas"]) fs.rmSync(path.join(referencia, d), { recursive: true, force: true });
    } else cancion = await bajarReel(db, ids, e.url, competencia?.red ?? null, ctx, reel);
    const duracion = await medirDuracion(reel);
    if (duracion === null) throw new ErrorApiLocal("video_ilegible", "El vídeo del Reel no se puede leer.", 502, { mensaje_en: "The Reel's video can't be read." });

    // 3. Transcripción local (motor transcribir). Sin audio no hay nada que transcribir.
    const conAudio = await tieneAudio(reel);
    let palabras: DatosReel["palabras"] = [];
    let rutaTranscripcion: string | null = null;
    if (conAudio) {
      ctx.avisar(0.25, "transcribiendo");
      const tr = await ejecutarMotor({ motor: "transcribir", trabajo_id: ctx.trabajo_id, marca_id: ids.marca_id, entradas: { video: reel }, opciones: {}, subcarpeta: "transcribir" });
      const archivo = tr.archivos.find((a) => a.ruta.endsWith("transcripcion.json"));
      if (archivo) {
        rutaTranscripcion = path.join(referencia, "transcripcion.json");
        fs.copyFileSync(archivo.ruta_absoluta, rutaTranscripcion);
        const p = (JSON.parse(fs.readFileSync(archivo.ruta_absoluta, "utf8")) as { palabras?: unknown }).palabras;
        if (Array.isArray(p)) palabras = p as DatosReel["palabras"];
      }
    }

    // 4. Medir la edición (motor analisis_reel): cortes, zooms, golpes, pulso y ráfagas. Si falla, como antes.
    ctx.avisar(0.4, "midiendo cortes y sonidos");
    const { medido, motivo } = await medirReel(ctx, ids.marca_id, reel, rutaTranscripcion, referencia);

    // 5. Fotogramas (cortes + cada 0,5 s; con las ráfagas, ≤ 60 imágenes en total) y audio aparte con sus silencios.
    ctx.avisar(0.5, "sacando fotogramas");
    const cambios = medido ? medido.cortes.map((c) => c.t) : await cambiosDePlano(reel);
    const carpetaFotogramas = path.join(referencia, "fotogramas");
    const fotogramas = await sacarFotogramas(reel, carpetaFotogramas, elegirTiempos(duracion, cambios, FOTOGRAMAS_MAXIMOS - (medido?.rafagas.length ?? 0)), duracion);
    if (!fotogramas.length) throw new ErrorApiLocal("video_ilegible", "No se pudo sacar ningún fotograma del Reel.", 502, { mensaje_en: "No frame could be taken from the Reel." });
    let huecos: [number, number][] | null = null;
    let golpes: number[] | null = null;
    if (conAudio) {
      const audio = path.join(referencia, "audio.wav");
      await ejecutar("ffmpeg", ["-v", "error", "-y", "-i", reel, "-vn", "-ac", "1", "-ar", "16000", audio], { timeout: 300_000 });
      huecos = await silencios(audio);
      if (!medido) golpes = golpesEnCortes(await rmsAgudos(audio), cambios);
    }

    // 6. Claude mira los fotogramas y las ráfagas (Read solo en referencia/) y devuelve spec + análisis. Un reintento si no vale.
    ctx.avisar(0.6, "analizando con Claude");
    const prompt = promptEnlace({ url: e.url, duracion, cambios, silencios: huecos, golpes, palabras, fotogramas, carpetaFotogramas, medido, carpetaRafagas: path.join(referencia, "rafagas") });
    const pedir = async (p: string) => {
      // Diseño §7.4: el clon de Competencia cuenta en el tope diario de Claude (salvo si no llegó al modelo, B4);
      // «Estilo desde un enlace» sigue como hoy. Volver a analizar cuenta siempre (L6): si no, se repetiría sin límite.
      const gasto =
        competencia || filaExistente?.video_competencia_id
          ? contarLlamada(db, ids, `estilo_enlace ${e.estilo_id}`, "claude_competencia")
          : filaExistente
            ? contarLlamada(db, ids, `estilo_enlace ${e.estilo_id}`, "claude_reanalizar")
            : null;
      try {
        return await pedirJsonAClaude(db, ids, "estilos.enlace", p, { herramientas: ["Read"], carpetas: [referencia], timeoutMs: TIEMPO_CLAUDE_MS });
      } catch (err) {
        if (gasto) descontarSiNoLlego(db, gasto, err);
        throw err;
      }
    };
    const comprobar = (crudo: Record<string, unknown>) => {
      const j = letraLibre(crudo);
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

    // 7. Archivos y fila (en borrador). Lo medido entra en el spec después de validar lo de Claude (manda lo medido).
    // El nombre se mira otra vez: pudo cogerlo otro estilo mientras tanto.
    ctx.avisar(0.9, "comprobando el estilo");
    const fusion = fusionarMedidoValido(r.spec as Record<string, unknown>, medido);
    const quitado = fusion.quitado;
    const spec = existente ? conAjustesGuardados(dir, fusion.spec) : fusion.spec;
    if (quitado.length) r.analisis.aproximado.push({ que: `Medidas fuera de lo que acepta el editor: ${quitado.join(", ")}`.slice(0, TEXTO_MAXIMO), como: "se usa el valor por defecto del editor", tiempo_s: null });
    fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(spec, null, 2));
    fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, url: e.url, creado_en: ahoraIso(), duracion_s: +duracion.toFixed(2), ...medidoEnAnalisis(medido, motivo, brollEnAnalisis(spec, r.analisis), r.spec as Record<string, unknown>) }, null, 2));
    if (existente) {
      db.prepare("UPDATE estilo SET actualizado_en = ? WHERE id = ?").run(ahoraIso(), e.estilo_id);
      // Con muestra, se prueba otra vez con el spec nuevo (recalcula el parecido).
      if (!faltanParaValidar(dir).length) encolarValidacion(db, ids, e.estilo_id);
      return { datos: { estilo_id: e.estilo_id, nombre: e.nombre } };
    }
    // Desde Competencia, un nombre ocupado no tira el crédito gastado: se pone el siguiente libre.
    let nombre = e.nombre;
    if (competencia) nombre = nombreLibre(db, ids.marca_id, e.nombre);
    else exigirNombreLibre(db, ids.marca_id, e.nombre);
    const ahora = ahoraIso();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, carpeta_menu, video_competencia_id, cancion_original) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?, ?, ?, ?)").run(
      e.estilo_id, ids.marca_id, ids.persona_id, nombre, relativa, ahora, ahora, normalizarCarpeta(e.carpeta_menu) ?? CARPETA_POR_DEFECTO, e.video_competencia_id ?? null, cancion,
    );
    // Navegador 21-dic: la prueba la lanza el servidor (antes la pantalla, y se perdía al cerrar la pestaña); la pantalla
    // sigue validacion_trabajo_id. Sin vídeo propio transcrito, sin prueba: la persona elige la muestra después.
    const prueba = await muestraAutomatica(db, ids, e.estilo_id);
    return { datos: { estilo_id: e.estilo_id, nombre, ...prueba } };
  } catch (err) {
    fallo = true;
    if (!db.prepare("SELECT 1 FROM estilo WHERE id = ?").get(e.estilo_id)) fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  } finally {
    if (competencia) quitarDescargaDelTrabajo(referencia, ctx.trabajo_id, borrarReelDescargado(fallo));
  }
}

// ── B2 · CLIP-17: estilo desde un vídeo mío, en local y sin créditos ──

/** El detector de cortes (analisis_reel) guarda todos los fotogramas en memoria: un estilo sale de un reel, no de 1 h. */
const VIDEO_PROPIO_MAXIMO_S = 180;

/** Un bruto de la persona (subido o grabado, no de un enlace) con su archivo; si no, el error que ve la persona. */
function videoPropio(db: Database.Database, marca_id: string, bruto_id: string): string {
  const b = leerBruto(db, marca_id, bruto_id);
  if (!b) throw new ErrorApiLocal("no_encontrado", "No existe ese vídeo.", 404, { mensaje_en: "That video doesn't exist." });
  if (b.origen !== "archivo" && b.origen !== "grabacion") {
    throw new ErrorApiLocal("video_ajeno", "Ese vídeo no es tuyo (viene de un enlace). Elige un vídeo grabado o subido por ti.", 409, { mensaje_en: "That video isn't yours (it comes from a link). Choose a video you recorded or uploaded." });
  }
  if (b.duracion_s !== null && b.duracion_s > VIDEO_PROPIO_MAXIMO_S) {
    throw new ErrorApiLocal("video_largo", `Ese vídeo dura más de ${VIDEO_PROPIO_MAXIMO_S / 60} min: elige un reel ya editado, no una grabación larga.`, 413, { mensaje_en: `That video is longer than ${VIDEO_PROPIO_MAXIMO_S / 60} min: choose an edited reel, not a long recording.` });
  }
  const ruta = rutaEnDatos(b.ruta);
  if (!ruta || !fs.existsSync(ruta)) throw new ErrorApiLocal("archivo_falta", "No encuentro el archivo de ese vídeo.", 409, { mensaje_en: "I can't find that video's file." });
  return ruta;
}

/** POST /api/estilos/local { bruto_id, nombre, carpeta? }: comprueba el pedido antes de encolar (0 créditos). */
export function pedidoVideoPropio(db: Database.Database, marca_id: string, cuerpo: Record<string, unknown>): { bruto_id: string; nombre: string } {
  const bruto_id = typeof cuerpo.bruto_id === "string" ? cuerpo.bruto_id.trim() : "";
  if (!bruto_id) throw invalido("Elige uno de tus vídeos.", "Choose one of your videos.", "bruto_id");
  const nombre = typeof cuerpo.nombre === "string" ? cuerpo.nombre.trim() : "";
  if (!nombre || nombre.length > NOMBRE_MAXIMO) throw invalido(`Escribe un nombre de 1 a ${NOMBRE_MAXIMO} caracteres.`, `Type a name of 1 to ${NOMBRE_MAXIMO} characters.`, "nombre");
  videoPropio(db, marca_id, bruto_id);
  exigirNombreLibre(db, marca_id, nombre);
  return { bruto_id, nombre };
}

/** Lo medido por estilo_local, en las listas de analisis.json (mismo formato que el enlace). */
function analisisDeFicha(f: FichaLocal, aproximado: string[]): Analisis {
  const t = f.ritmo.tipos_corte;
  const tipos = t ? ` (${Object.entries(t).map(([k, v]) => `${k} ${Math.round(v * 100)} %`).join(", ")})` : "";
  const flashes = f.flashes.length ? `; ${f.flashes.length} flash${f.flashes.length > 1 ? "es" : ""} que no cuentan como corte` : "";
  return {
    copiado: [
      { que: `Ritmo medido: un plano cada ${f.ritmo.plano_medio_s} s${tipos}${f.ritmo.zoom_cada_s ? `, un zoom cada ${f.ritmo.zoom_cada_s} s` : ""}${flashes}`.slice(0, TEXTO_MAXIMO), tiempo_s: null },
      { que: "Color medido: contraste, saturación y brillo del vídeo", tiempo_s: null },
    ],
    aproximado: aproximado.map((que) => ({ que: que.slice(0, TEXTO_MAXIMO), como: "medido en local, sin créditos", tiempo_s: null })),
    no_copiado: [
      { que: "Letra, subtítulos, sonidos y música", por_que: "sin Claude ni audio medido se quedan los del estilo de serie; cámbialos en los ajustes", tiempo_s: null },
    ],
  };
}

/**
 * Trabajo `estilo_enlace` con bruto_id: motor estilo_local sobre el vídeo propio → fichaAEstilo sobre el estilo de serie →
 * spec.json y analisis.json → fila en borrador y prueba automática, como el enlace. Sin ScrapeCreators ni Claude.
 */
async function analizarVideoPropio(db: Database.Database, ids: { marca_id: string; persona_id: string }, e: EntradaEnlace & { bruto_id: string }, ctx: Contexto): Promise<{ datos: { estilo_id: string; nombre: string } }> {
  const video = videoPropio(db, ids.marca_id, e.bruto_id);
  const relativa = `estilos/${e.estilo_id}`;
  const dir = path.join(carpetaDatos(), relativa);
  try {
    fs.mkdirSync(dir, { recursive: true });
    ctx.avisar(0.4, "midiendo cortes y color");
    const r = await ejecutarMotor({ motor: "estilo_local", trabajo_id: ctx.trabajo_id, marca_id: ids.marca_id, entradas: { video }, opciones: {}, subcarpeta: "estilo_local", tiempoMaximoMs: TIEMPO_MEDIR_MS });
    const ficha = r.datos as unknown as FichaLocal;
    ctx.avisar(0.9, "comprobando el estilo");
    const serie = JSON.parse(fs.readFileSync(path.join(raizProyecto(), "motores", "reelkit", "estilos", "maestria", "spec.json"), "utf8")) as Record<string, unknown>;
    const { spec, aproximado } = fichaAEstilo(serie, ficha);
    const s = validarSpecCopiado(spec);
    if (!s.ok) {
      throw new ErrorApiLocal("estilo_no_copiado", `No se pudo sacar el estilo del vídeo. Motivo: ${s.errores.slice(0, 5).join(" ")}`.slice(0, 1500), 502, { mensaje_en: "The style could not be taken from the video." });
    }
    fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(s.spec, null, 2));
    fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, origen: "video_propio", bruto_id: e.bruto_id, creado_en: ahoraIso(), duracion_s: ficha.duracion_s, ficha, ...analisisDeFicha(ficha, aproximado) }, null, 2));
    exigirNombreLibre(db, ids.marca_id, e.nombre); // pudo cogerlo otro estilo mientras tanto
    const ahora = ahoraIso();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, carpeta_menu) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?, ?)").run(
      e.estilo_id, ids.marca_id, ids.persona_id, e.nombre, relativa, ahora, ahora, normalizarCarpeta(e.carpeta_menu) ?? CARPETA_POR_DEFECTO,
    );
    return { datos: { estilo_id: e.estilo_id, nombre: e.nombre, ...(await muestraAutomatica(db, ids, e.estilo_id)) } };
  } catch (err) {
    if (!db.prepare("SELECT 1 FROM estilo WHERE id = ?").get(e.estilo_id)) fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  }
}

/**
 * ¿Se borra el reel descargado (referencia/reel.mp4) al acabar? Decisión del dueño (20-dic): se guarda para comparar el
 * original con tu vídeo lado a lado (GET /api/estilos/:id/original); solo se borra si el análisis falla. Los fotogramas,
 * la transcripción y analisis.json se quedan siempre.
 */
export function borrarReelDescargado(fallo: boolean): boolean {
  return fallo;
}

/** Desde Competencia: quita el audio y las carpetas de los motores (transcribir/entrada y analisis_reel/entrada tienen un
 * enlace duro o copia del reel) y, si toca, el reel. */
function quitarDescargaDelTrabajo(referencia: string, trabajo_id: string, conReel: boolean): void {
  for (const a of conReel ? ["reel.mp4", "audio.wav"] : ["audio.wav"]) fs.rmSync(path.join(referencia, a), { force: true });
  for (const m of ["descargar", "transcribir", "analisis_reel"]) fs.rmSync(path.join(carpetaTrabajo(trabajo_id), m), { recursive: true, force: true });
}

/**
 * Diseño §7.4: muestra con el clip o bruto transcrito más reciente de la marca, solo de brutos propios (`archivo` o
 * `grabacion`; para un clip, el de su bruto): un bruto `url`/`youtube` puede ser de otro creador. Nunca un clip ya
 * editado (salida de una edición): saldría con doble subtítulo y su reloj no cuadra con la transcripción del bruto. Sin ninguno, o si la
 * muestra falla, el estilo se queda en borrador (el crédito ya se gastó y el estilo vale).
 */
async function muestraAutomatica(db: Database.Database, ids: { marca_id: string; persona_id: string }, estilo_id: string): Promise<{ validacion_trabajo_id?: string; muestra_fallo?: FalloMuestra }> {
  const propio = "b.origen IN ('archivo','grabacion') AND b.transcripcion_ruta IS NOT NULL AND b.eliminado_en IS NULL";
  const elegido = db
    .prepare(
      `SELECT 'clip' tipo, c.id, c.creado_en FROM clip c JOIN bruto b ON b.id = c.bruto_id WHERE c.marca_id = ? AND c.eliminado_en IS NULL AND c.ruta IS NOT NULL AND ${propio}
         AND NOT EXISTS (SELECT 1 FROM edicion e WHERE e.clip_id = c.id)
       UNION ALL SELECT 'bruto', b.id, b.creado_en FROM bruto b WHERE b.marca_id = ? AND b.ruta IS NOT NULL AND ${propio}
       ORDER BY creado_en DESC LIMIT 1`,
    )
    .get(ids.marca_id, ids.marca_id) as { tipo: "clip" | "bruto"; id: string } | undefined;
  if (!elegido) return {};
  try {
    await ponerMuestra(db, ids.marca_id, estilo_id, { [`${elegido.tipo}_id`]: elegido.id });
    return { validacion_trabajo_id: encolarValidacion(db, ids, estilo_id).id };
  } catch (e) {
    // El estilo vale igual; la ficha dice por qué no hay muestra y la persona elige otra en Estilos.
    const carpeta = rutaEnDatos((db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(estilo_id) as { carpeta: string | null } | undefined)?.carpeta ?? null);
    const mensaje = e instanceof Error ? e.message : String(e);
    const muestra_fallo = { mensaje, mensaje_en: (e instanceof ErrorApiLocal && e.mensaje_en) || mensaje };
    if (carpeta) anotarFalloMuestra(carpeta, muestra_fallo);
    return { muestra_fallo };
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

/**
 * `origen` de GET /api/estilos: el enlace y las listas de analisis.json; null si el estilo no viene de un enlace ni de un
 * vídeo propio (B2: `origen: "video_propio"`, sin enlace: url null).
 */
export function origenDeEstilo(carpetaEstilo: string | null): ({ url: string | null; muestra_fallo?: FalloMuestra; reel_guardado: boolean } & Analisis) | null {
  if (!carpetaEstilo) return null;
  try {
    const j = JSON.parse(fs.readFileSync(path.join(carpetaEstilo, "analisis.json"), "utf8")) as Record<string, unknown>;
    const a = validarAnalisis(j);
    const url = urlReelInstagram(j.url);
    const f = j.muestra_fallo as Partial<FalloMuestra> | undefined;
    const muestra_fallo = f && typeof f.mensaje === "string" && typeof f.mensaje_en === "string" ? { mensaje: f.mensaje, mensaje_en: f.mensaje_en } : undefined;
    const propio = j.origen === "video_propio";
    return (url || propio) && a.ok ? { url: url || null, ...a.analisis, ...(muestra_fallo ? { muestra_fallo } : {}), reel_guardado: fs.existsSync(rutaReelGuardado(carpetaEstilo)) } : null;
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
  // Como muestraAutomatica: nunca un clip ya editado (saldría con doble subtítulo y otro reloj; prueba real del 20-dic) ni un
  // vídeo de otro creador (bruto de un enlace o de YouTube).
  const ajeno = (origen: string | undefined) => {
    if (origen !== "archivo" && origen !== "grabacion") {
      throw new ErrorApiLocal("muestra_ajena", "Ese vídeo no es tuyo (viene de un enlace). Elige un vídeo grabado o subido por ti.", 409, {
        mensaje_en: "That video isn't yours (it comes from a link). Choose a video you recorded or uploaded.",
      });
    }
  };
  if (clip_id) {
    const c = leerClip(db, marca_id, clip_id);
    if (!c) throw new ErrorApiLocal("no_encontrado", "No existe ese clip.", 404);
    if (db.prepare("SELECT 1 FROM edicion WHERE clip_id = ? AND marca_id = ? AND eliminado_en IS NULL").get(clip_id, marca_id)) {
      throw new ErrorApiLocal("muestra_editada", "Ese clip ya está editado: elige el clip recortado o el vídeo en bruto.", 409, {
        mensaje_en: "That clip is already edited: choose the cut clip or the raw video.",
      });
    }
    ajeno(leerBruto(db, marca_id, c.bruto_id, true)?.origen);
    video = rutaEnDatos(c.ruta);
    rutaTr = rutaEnDatos(leerBruto(db, marca_id, c.bruto_id, true)?.transcripcion_ruta ?? null);
    desde = c.inicio_s;
    hasta = c.fin_s;
  } else {
    const b = leerBruto(db, marca_id, bruto_id as string);
    if (!b) throw new ErrorApiLocal("no_encontrado", "No existe ese vídeo.", 404);
    ajeno(b.origen);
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
