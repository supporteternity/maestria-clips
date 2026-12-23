// Plan Versiones v2 F5 (carril D), diseño 2026-12-13 versiones-chat §4 y §5: la lista CERRADA de cambios que devuelve
// Claude (o que manda la pantalla sin Claude, `POST /api/ediciones/:id/cambios`) y cómo se aplica a una edición.
// Funciones puras: sin disco ni base de datos. Todo o nada; nunca muta la entrada.
//
// Decisiones (no fijadas en el diseño):
// - `poner_par` lleva { de, a } y `quitar_par` lleva { de }; en `captions.replace` el par se identifica por `de`.
// - Palabras de `anadir`: se comparan con las del Reel sin mayúsculas pero CON acentos, y sin la puntuación de los
//   bordes (la misma `clean` de reelkit: ,.;:¿?¡!). Se guardan como aparecen en la transcripción (reelkit compara
//   `highlight` distinguiendo mayúsculas): si la palabra sale con varias formas («Último» y «último»), se guardan todas.
// - `quitar` de una palabra que no estaba en la lista no es un error (no hay nada que quitar).
// - Verde (prueba real del 14-dic): reelkit solo pinta de verde una palabra que está en `highlight` Y en `green` (`.hl.g`).
//   Por eso `anadir` a green la añade también a highlight, y `quitar` de highlight la quita también de green. `quitar` de
//   green la deja resaltada en el color de la marca.
// - Cortes: en el reloj del CLIP origen (el de `recorte_original`). Un `quitar_tramo` que cruza la unión de dos tramos
//   da UN corte (del primer al último trozo del clip): lo que queda en medio ya era silencio quitado. Ids «c<n>», con n
//   = el mayor de los cortes actuales + 1.
// - Mínimo de 8 s: se cuenta restando a `duracion_reel_s` todo lo que quitan los `quitar_tramo` del lote (lo que
//   devuelve un `recuperar_tramo` no se suma: el cálculo se queda del lado seguro). Al final del lote se estima además
//   el Reel que queda con el recorte y la velocidad nuevos: la voz de los tramos (segments) que cae dentro del recorte,
//   menos los trozos quitados en el lote, dividida por la velocidad (escalada respecto a la de la base). Lo que el
//   recorte añade fuera de los tramos montados no se cuenta (lado seguro). Solo falla si el lote deja el Reel más corto
//   que la base: una base ya corta admite los cambios que no la acortan.
// - Si cambia la palabra del cierre y el lote no trae `teaser.texto`, en `teaser.html` se cambia la palabra vieja (como
//   palabra entera) por la nueva, igual que `ponerPalabraEnAviso` de la ruta `editar`.
//
// F11 (diseño 2026-12-14 f11-chat-y-musica, parte A): claves de réplica del motor (gancho, transiciones, subtítulo,
// encuadre y efectos de sonido). Los límites salen de lib/replica.ts (se comprueban con validarReplica sobre un trozo de
// spec, así no se copian). Decisiones:
// - Un grupo que no existe se crea solo con la clave puesta; el motor pone el resto por defecto.
// - `transitions.intro` sin `kinds` crea kinds = [la misma] (el motor exige kinds). `transitions.intro: null` sin
//   transiciones no crea nada. Si al final del lote hay transiciones sin kinds, error en el último cambio de transitions.
// - `presenter.face_y` pone presenter.face = [x, y] con la x que tenga (540 si no hay cara).
// - `audio.sfx: null` quita solo `sfx`: `sfx_gain` y los interruptores (whoosh, pop…) se quedan.
// - Un grupo que queda vacío y no estaba en la base se quita (crear y quitar en el mismo lote no cambia nada).
import { relojReelAClip, type PalabraReel, type Segmentos } from "./reloj-edicion";
import { letraParecida, ponerPropio, PROPIOS, validarAudioReplica, validarReplica, valePropio, type ClavePropia } from "./replica";
import { OBJETOS_3D } from "./graficos-reglas";
import { conIdsDeGraficos, DUR_MAX, DUR_MIN, MAX_GRAFICOS, siguienteIdDeGrafico } from "./graficos-edicion";

export const MAX_CAMBIOS = 20;
export const MAX_RESPUESTA = 600;
const MAX_LISTA = 40;
const MAX_PAR = 40;

export const CLAVES_PONER = [
  "cta.keyword", "cta.label", "cta.dm_text", "cta.desde_el_final", "captions.max_words", "teaser.texto", "velocidad",
  // F11: claves de réplica del motor.
  "hook", "hook.words", "hook.dur", "hook.style", "hook.objeto",
  "transitions", "transitions.intro", "transitions.kinds", "transitions.every",
  "look.caption.size", "look.caption.y", "look.caption.anim",
  "presenter.face_y", "presenter.auto.zoom", "presenter.auto.every",
  "audio.sfx", "audio.whoosh", "audio.pop", "audio.impact", "audio.riser",
  // 22-dic: el título fijo de arriba y el logo del cierre (solo en una edición).
  "rotulo.texto", "cta.logo",
  // 23-dic: color y letra propios de la edición, y alejar el vídeo (lib/replica.ts, PROPIOS).
  "captions.color", "captions.color_resaltado", "captions.letra", "rotulo.letra", "presenter.alejar",
  // Música de la marca (diseño 2026-12-14 f11-chat-y-musica, parte B).
  "musica.pista", "musica.volumen",
] as const;
/** Las claves de F11 (réplica del motor): todas menos las 7 de antes y las 2 de la música. */
export const CLAVES_REPLICA = CLAVES_PONER.slice(7, -2);
/** El archivo que prepara el motor con la pista (motores/reelkit/ejecutar.py, entradas.musica). */
export const ARCHIVO_MUSICA = "assets/music.m4a";
export const VOLUMEN_MUSICA_POR_DEFECTO = 20;
export const CLAVES_LISTA = ["captions.highlight", "captions.green", "captions.join_next", "captions.no_break_after", "captions.break_before"] as const;
export const CLAVES_PAR = ["captions.fix", "captions.replace"] as const;
export type ClavePoner = (typeof CLAVES_PONER)[number];
export type ClaveLista = (typeof CLAVES_LISTA)[number];
export type ClavePar = (typeof CLAVES_PAR)[number];

export type Cambio =
  | { op: "poner"; clave: string; valor: ValorPoner }
  | { op: "anadir" | "quitar"; clave: string; valores: string[] }
  | { op: "poner_par"; clave: string; de: string; a: string }
  | { op: "quitar_par"; clave: string; de: string }
  | { op: "quitar_tramo"; desde_s: number; hasta_s: number }
  | { op: "recuperar_tramo"; id: string }
  | { op: "recorte"; inicio_s: number; fin_s: number }
  // 22 y 23-dic: planos de apoyo (B-roll). `buscar_apoyo` solo lo manda el chat: la app lo sustituye por los otros.
  | ({ op: "cambiar_apoyo"; id: string } & FuenteApoyo)
  | ({ op: "anadir_apoyo"; t_s: number; dur_s: number } & FuenteApoyo)
  | { op: "quitar_apoyo"; id: string }
  | { op: "buscar_apoyo"; pide: string }
  // 23-dic: objetos 3D e imágenes en cualquier momento, y quitar cualquier gráfico. `t_s` en el reloj del Reel.
  | { op: "anadir_objeto"; t_s: number; dur_s: number; objeto: string; texto?: string | null }
  | { op: "anadir_imagen"; t_s: number; dur_s: number; imagen: string; texto?: string | null }
  | { op: "quitar_grafico"; id: string };

/** De dónde sale un plano de apoyo: un trozo de un vídeo propio o un vídeo de stock ya bajado (`<banco>:<id>`). */
export type FuenteApoyo = { bruto_id: string; desde_s: number; stock?: undefined } | { stock: string; desde_s?: number; bruto_id?: undefined };
/** Nunca una URL ni una ruta: solo el banco y el número del vídeo. */
export const REF_STOCK = /^(pixabay|pexels):(\d{1,15})$/;
/** Los planos que lee el motor (broll.py). */
export const MAX_APOYOS = 30;

/** Valor de «poner»: texto o número; en las claves de F11 también null (quitar), true/false o una lista de textos. */
export type ValorPoner = string | number | boolean | null | string[];

export interface NoSePuede {
  que: string;
  por_que: string;
  alternativa?: string;
}
export interface RespuestaChat {
  respuesta: string;
  cambios: Cambio[];
  no_se_puede: NoSePuede[];
}

export interface Corte {
  id: string;
  desde_clip: number;
  hasta_clip: number;
}
export interface Recorte {
  inicio_s: number;
  fin_s: number;
}
export interface EstadoEdicion {
  spec: Record<string, unknown>;
  cortes: Corte[];
  recorte: Recorte;
  velocidad: number;
}
export interface ContextoCambios {
  /** segments.json de la edición base: convierte `quitar_tramo` del reloj del Reel al del clip. */
  segments: Segmentos;
  /** Palabras del Reel de la edición base (basta `w`): las de `anadir` tienen que estar aquí. */
  palabras: readonly (Partial<PalabraReel> & { w: string })[];
  recorte_original: Recorte;
  duracion_bruto_s: number;
  duracion_reel_s: number;
  /** Segundo del bruto donde empieza el reloj del clip de `segments` (el clip base). Por defecto, el inicio del original. */
  inicio_reloj_s?: number;
  /** Pistas de música de la marca (no borradas). Sin ellas, `musica.pista` no se puede poner. */
  pistas?: readonly { id: string; nombre: string }[];
  /** Brutos propios de la persona: los únicos de los que puede salir un plano de apoyo. */
  brutos?: readonly { id: string; duracion: number }[];
  /** Vídeos de stock que ya están bajados (`<banco>:<id>`): los únicos que se pueden poner. */
  stock?: readonly { id: string; duracion: number }[];
  /** Imágenes que se pueden poner (lib/imagenes-edicion.ts): lista cerrada de la app. */
  imagenes?: readonly { id: string }[];
}
/** Un motivo en los dos idiomas de la app: `motivo` (español) y `motivo_en` (inglés). La pantalla enseña el del idioma activo. */
export interface Motivo {
  motivo: string;
  motivo_en: string;
}
export interface ErrorCambio extends Motivo {
  indice: number;
}
const mot = (motivo: string, motivo_en: string): Motivo => ({ motivo, motivo_en });
/** `graficos_nuevos`: id de cada gráfico que añade el lote → índice de su cambio. */
export type ResultadoCambios = { ok: true; resultado: EstadoEdicion; cambiado: boolean; graficos_nuevos: Map<string, number> } | { ok: false; errores: ErrorCambio[] };

const EPS = 1e-6;
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const texto = (v: unknown): v is string => typeof v === "string";
const CONTROL = /[\u0000-\u001f\u007f]/;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

// ------------------------------------------------------------------ forma (lo que mira leerRespuestaChat)

const CAMPOS: Record<Cambio["op"], Record<string, (v: unknown) => boolean>> = {
  poner: { clave: texto, valor: (v) => texto(v) || numero(v) || typeof v === "boolean" || v === null || (Array.isArray(v) && v.length <= 10 && v.every(texto)) },
  anadir: { clave: texto, valores: (v) => Array.isArray(v) && v.every(texto) },
  quitar: { clave: texto, valores: (v) => Array.isArray(v) && v.every(texto) },
  poner_par: { clave: texto, de: texto, a: texto },
  quitar_par: { clave: texto, de: texto },
  quitar_tramo: { desde_s: numero, hasta_s: numero },
  recuperar_tramo: { id: texto },
  recorte: { inicio_s: numero, fin_s: numero },
  cambiar_apoyo: { id: texto, bruto_id: texto, desde_s: numero },
  anadir_apoyo: { t_s: numero, dur_s: numero, bruto_id: texto, desde_s: numero },
  quitar_apoyo: { id: texto },
  buscar_apoyo: { pide: (v) => texto(v) && v.trim() !== "" && v.length <= 300 },
  anadir_objeto: { t_s: numero, dur_s: numero, objeto: texto, texto: (v) => v === undefined || v === null || texto(v) },
  anadir_imagen: { t_s: numero, dur_s: numero, imagen: texto, texto: (v) => v === undefined || v === null || texto(v) },
  quitar_grafico: { id: texto },
};

/** Las mismas operaciones con `stock` en lugar de `bruto_id`; ahí `desde_s` es opcional. */
const DE_STOCK = { stock: (v: unknown) => texto(v) && REF_STOCK.test(v), desde_s: (v: unknown) => v === undefined || numero(v) };
const CAMPOS_STOCK: Partial<typeof CAMPOS> = { cambiar_apoyo: { id: texto, ...DE_STOCK }, anadir_apoyo: { t_s: numero, dur_s: numero, ...DE_STOCK } };

/** Id de un plano de `broll_clip` para el chat: «b<n>», el número de su archivo (no cambia al quitar otros). */
export function idDeApoyo(plano: unknown): string | null {
  const m = objeto(plano) && texto(plano.archivo) ? /^assets\/broll\/broll_(\d{1,2})\.\w+$/.exec(plano.archivo) : null;
  return m ? `b${m[1]}` : null;
}
/** Lo que dura un plano sin `dur`, como el motor (broll.py). */
export const DUR_APOYO = 1.5;
/** Donde empieza un vídeo de stock si no se dice. */
const DESDE_STOCK = 0.5;

/** El número del plano nuevo: el siguiente al más alto usado (el motor admite hasta 99); si no queda, el primero libre. */
export function numeroLibre(planos: readonly unknown[]): number {
  const usados = new Set(planos.flatMap((p) => idDeApoyo(p)?.slice(1) ?? []).map(Number));
  let n = Math.max(-1, ...usados) + 1;
  if (n > 99) for (n = 0; usados.has(n); ) n++;
  return n;
}

/** null si el cambio tiene la forma de una operación del §4; si no, el motivo en palabras. */
function revisarForma(c: unknown): Motivo | null {
  if (!objeto(c)) return mot("Cada cambio tiene que ser un objeto { op, … }.", "Each change must be an object { op, … }.");
  const op = c.op;
  if (typeof op !== "string" || !Object.hasOwn(CAMPOS, op)) {
    const hay = Object.keys(CAMPOS).join(", ");
    return mot(`La operación «${String(op)}» no existe. Las que hay: ${hay}.`, `The operation "${String(op)}" does not exist. Available: ${hay}.`);
  }
  const campos = ("stock" in c && CAMPOS_STOCK[op as Cambio["op"]]) || CAMPOS[op as Cambio["op"]];
  for (const [k, ok] of Object.entries(campos)) if (!ok(c[k])) return mot(`«${op}» necesita «${k}» con el tipo correcto.`, `"${op}" needs "${k}" with the right type.`);
  for (const k of Object.keys(c)) if (k !== "op" && !(k in campos)) return mot(`«${op}» no lleva el campo «${k}».`, `"${op}" has no field "${k}".`);
  return null;
}

/** Comprueba la forma de la respuesta de Claude (§4–§5.1). Acepta el objeto o el texto JSON. */
export function leerRespuestaChat(json: unknown): { ok: true; respuesta: RespuestaChat } | { ok: false; errores: string[] } {
  let v = json;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return { ok: false, errores: ["La respuesta no es JSON."] };
    }
  }
  if (!objeto(v)) return { ok: false, errores: ["La respuesta tiene que ser un objeto JSON { respuesta, cambios, no_se_puede }."] };
  const e: string[] = [];
  for (const k of Object.keys(v)) if (!["respuesta", "cambios", "no_se_puede"].includes(k)) e.push(`La clave «${k}» no existe: solo respuesta, cambios y no_se_puede.`);
  if (!texto(v.respuesta) || !v.respuesta.trim() || v.respuesta.length > MAX_RESPUESTA) e.push(`«respuesta» tiene que ser un texto de 1 a ${MAX_RESPUESTA} caracteres.`);
  if (!Array.isArray(v.cambios)) e.push("«cambios» tiene que ser una lista (vacía si no hay cambios).");
  else {
    if (v.cambios.length > MAX_CAMBIOS) e.push(`Como mucho ${MAX_CAMBIOS} cambios a la vez.`);
    v.cambios.forEach((c, i) => {
      const m = revisarForma(c);
      if (m) e.push(`Cambio ${i + 1}: ${m.motivo}`);
    });
  }
  if (!Array.isArray(v.no_se_puede)) e.push("«no_se_puede» tiene que ser una lista (vacía si todo se puede).");
  else
    v.no_se_puede.forEach((n, i) => {
      const bien =
        objeto(n) &&
        texto(n.que) && n.que.trim() !== "" && n.que.length <= 200 &&
        texto(n.por_que) && n.por_que.trim() !== "" && n.por_que.length <= 300 &&
        (n.alternativa === undefined || (texto(n.alternativa) && n.alternativa.length <= 300)) &&
        Object.keys(n).every((k) => ["que", "por_que", "alternativa"].includes(k));
      if (!bien) e.push(`no_se_puede ${i + 1}: tiene que ser { que, por_que, alternativa? } con textos cortos.`);
    });
  if (e.length) return { ok: false, errores: e };
  return { ok: true, respuesta: v as unknown as RespuestaChat };
}

// ------------------------------------------------------------------ teaser

const escaparHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const escaparRegex = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** La palabra entera (no dentro de otra ni de una entidad &…;), sin mirar mayúsculas y con acentos. */
const palabraEntera = (escapada: string) => new RegExp(`(?<![\\p{L}\\p{N}_&#])(${escaparRegex(escapada)})(?![\\p{L}\\p{N}_])`, "giu");

/** `teaser.html` a partir de texto plano: escapado, con la palabra del cierre (si aparece como palabra) en <b>. */
export function teaserHtml(textoPlano: string, keyword: string): string {
  const html = escaparHtml(textoPlano);
  const kw = escaparHtml(keyword.trim());
  return kw ? html.replace(palabraEntera(kw), "<b>$1</b>") : html;
}

// ------------------------------------------------------------------ aplicar

const una_linea = (v: string, max: number) => v.length <= max && !CONTROL.test(v);
/** reelkit `clean`: quita la puntuación de los bordes. */
const limpia = (w: string) => w.trim().replace(/^[,.;:¿?¡!]+|[,.;:¿?¡!]+$/g, "");
const clavePalabra = (w: string) => limpia(w).toLowerCase();

const PROHIBIDAS: [RegExp, string, string][] = [
  [/^brand(\.|$)/, "los colores son de la marca y se cambian en Marca", "the colours belong to the brand and are changed in Brand"],
  [/^captions\.size$/, "el tamaño va en look.caption.size", "the size goes in look.caption.size"],
  [/^presenter(\.|$)/, "del encuadre solo presenter.face_y, presenter.alejar y presenter.auto.*", "of the framing only presenter.face_y, presenter.alejar and presenter.auto.*"],
  [/^audio(\.|$)/, "del sonido solo audio.sfx y sus interruptores (whoosh, pop, impact, riser)", "of the sound only audio.sfx and its switches (whoosh, pop, impact, riser)"],
  [/^(scenes|footage|segments|transcript)(\.|$)/, "es parte del estilo o del montaje", "it is part of the style or the assembly"],
  [/^teaser\.html$/, "el HTML lo arma la app: usa teaser.texto", "the app builds the HTML: use teaser.texto"],
  [/^(hook\.texto|captions\.color_activa)$/, "el motor todavía no lo sabe hacer", "the engine cannot do it yet"],
];
function claveNoPermitida(clave: string, op: string, permitidas: readonly string[]): Motivo {
  const p = PROHIBIDAS.find(([re]) => re.test(clave));
  const lista = permitidas.join(", ");
  return mot(
    `No se puede tocar «${clave}» con «${op}»${p ? `: ${p[1]}` : ""}. Con «${op}» solo: ${lista}.`,
    `"${clave}" cannot be changed with "${op}"${p ? `: ${p[2]}` : ""}. With "${op}" only: ${lista}.`,
  );
}

// ------------------------------------------------------------------ F11: claves de réplica

type Obj = Record<string, unknown>;
interface ReglaReplica {
  /** El trozo de spec que comprueba lib/replica.ts (los mismos límites que el motor). */
  trozo: (v: unknown) => Obj;
  es: string;
  en: string;
}
const KINDS_DE_RELLENO = ["flash"];
const REGLAS_REPLICA: Record<string, ReglaReplica> = {
  "hook.words": { trozo: (v) => ({ hook: { words: v } }), es: "un entero de 2 a 8 (palabras del principio en grande)", en: "a whole number from 2 to 8 (first words, big)" },
  "hook.dur": { trozo: (v) => ({ hook: { dur: v } }), es: "un número de 0,8 a 4 (segundos)", en: "a number from 0.8 to 4 (seconds)" },
  "hook.style": { trozo: (v) => ({ hook: { style: v } }), es: "uno de: caption, box, plain", en: "one of: caption, box, plain" },
  "transitions.intro": { trozo: (v) => ({ transitions: { kinds: KINDS_DE_RELLENO, intro: v } }), es: "null o una de: zoom_blur, flash, whip, glitch, shake", en: "null or one of: zoom_blur, flash, whip, glitch, shake" },
  "transitions.kinds": { trozo: (v) => ({ transitions: { kinds: v } }), es: "una lista de 1 a 4 de: zoom_blur, flash, whip, glitch, shake", en: "a list of 1 to 4 of: zoom_blur, flash, whip, glitch, shake" },
  "transitions.every": { trozo: (v) => ({ transitions: { kinds: KINDS_DE_RELLENO, every: v } }), es: "un entero de 1 a 6 (una transición cada tantos cortes)", en: "a whole number from 1 to 6 (one transition every so many cuts)" },
  "look.caption.size": { trozo: (v) => ({ look: { caption: { size: v } } }), es: "un entero de 24 a 140 (px)", en: "a whole number from 24 to 140 (px)" },
  "look.caption.y": { trozo: (v) => ({ look: { caption: { y: v } } }), es: "un entero de 300 a 1650 (px desde arriba)", en: "a whole number from 300 to 1650 (px from the top)" },
  "look.caption.anim": { trozo: (v) => ({ look: { caption: { anim: v } } }), es: "uno de: pop, rise, type, none", en: "one of: pop, rise, type, none" },
  "presenter.auto.zoom": { trozo: (v) => ({ presenter: { auto: { zoom: v } } }), es: "un número de 1 a 1,35", en: "a number from 1 to 1.35" },
  "presenter.auto.every": { trozo: (v) => ({ presenter: { auto: { every: v } } }), es: "un entero de 1 a 6 (un salto de plano cada tantos subtítulos)", en: "a whole number from 1 to 6 (one jump cut every so many captions)" },
};
const INTERRUPTORES_AUDIO = ["audio.whoosh", "audio.pop", "audio.impact", "audio.riser"];

/** ¿Vale el valor de una clave de réplica? Con los validadores de lib/replica.ts. */
function valeReplica(clave: string, valor: unknown): boolean {
  const e: string[] = [];
  if (REGLAS_REPLICA[clave]) validarReplica(REGLAS_REPLICA[clave].trozo(valor), e);
  else if (INTERRUPTORES_AUDIO.includes(clave)) validarAudioReplica({ [clave.slice(6)]: valor }, e);
  return e.length === 0;
}

/** El objeto `k` dentro de `o`, creado si no existe. `o` es ya la copia del spec (structuredClone): la base no se toca. */
function grupoDe(o: Obj, k: string): Obj {
  if (!objeto(o[k])) o[k] = {};
  return o[k] as Obj;
}

/** Aplica una clave de F11 sobre la copia del spec. null si vale; si no, el motivo. */
function ponerReplica(spec: Obj, clave: string, valor: unknown): Motivo | null {
  if (clave === "hook" || clave === "transitions") {
    if (valor !== null) return mot(`«${clave}» solo admite null (quitar); para cambiarlo usa ${clave}.*.`, `"${clave}" only accepts null (remove); to change it use ${clave}.*.`);
    delete spec[clave];
    return null;
  }
  if (clave === "hook.objeto") {
    // Objeto 3D de Blender en el gancho (diseño 2026-12-14 gancho-3d). Otro objeto olvida el vídeo ya hecho.
    if (valor !== null && !(OBJETOS_3D as readonly unknown[]).includes(valor)) return mot(`«hook.objeto» tiene que ser null (quitarlo) o uno de: ${OBJETOS_3D.join(", ")}.`, `"hook.objeto" must be null (remove it) or one of: ${OBJETOS_3D.join(", ")}.`);
    if (valor === null && !objeto(spec.hook)) return null;
    const h = grupoDe(spec, "hook");
    if (h.objeto === valor) return null;
    delete h.archivo;
    delete h.origen;
    if (valor === null) {
      delete h.objeto;
      // El gancho que solo estaba por el objeto se va con él (si no, quedaría un gancho de texto que nadie pidió).
      if (!Object.keys(h).length) delete spec.hook;
    } else h.objeto = valor;
    return null;
  }
  if (clave === "rotulo.texto") {
    // Título fijo (el de la franja de arriba): va en `rotulo.propio`; null vuelve al gancho de la voz.
    if (valor !== null && (!texto(valor) || !valor.trim() || !una_linea(valor, 80))) return mot("«rotulo.texto» tiene que ser un texto de una línea de 1 a 80 caracteres, o null (vuelve al gancho).", '"rotulo.texto" must be one line of text of 1 to 80 characters, or null (back to the hook).');
    if (valor !== null) grupoDe(spec, "rotulo").propio = valor.trim();
    else if (objeto(spec.rotulo)) delete spec.rotulo.propio;
    return null;
  }
  if (clave === "cta.logo") {
    if (typeof valor !== "boolean") return mot("«cta.logo» tiene que ser true o false.", '"cta.logo" must be true or false.');
    if (!objeto(spec.cta)) return null; // sin cierre no hay logo
    if (valor) delete spec.cta.logo;
    else spec.cta.logo = false;
    return null;
  }
  if (Object.hasOwn(PROPIOS, clave)) {
    const k = clave as ClavePropia;
    if (valor !== null && !valePropio(k, valor)) {
      const parecida = k.endsWith(".letra") && texto(valor) ? letraParecida(valor) : null;
      return mot(`«${k}» tiene que ser ${PROPIOS[k].es}.${parecida ? ` La más parecida es ${parecida}.` : ""}`, `"${k}" must be ${PROPIOS[k].en}.${parecida ? ` The closest one is ${parecida}.` : ""}`);
    }
    ponerPropio(spec, k, valor);
    return null;
  }
  if (clave === "presenter.face_y") {
    if (!Number.isInteger(valor) || (valor as number) < 300 || (valor as number) > 1500) return mot("«presenter.face_y» tiene que ser un entero de 300 a 1500 (altura de la cara; más bajo = la persona sube).", '"presenter.face_y" must be a whole number from 300 to 1500 (face height; lower = the person moves up).');
    const p = grupoDe(spec, "presenter");
    const x = Array.isArray(p.face) && numero(p.face[0]) ? p.face[0] : 540;
    p.face = [x, valor];
    return null;
  }
  if (clave === "audio.sfx") {
    if (valor !== null && valor !== "propios") return mot('«audio.sfx» tiene que ser "propios" (nuestros efectos de sonido) o null (apagarlos).', '"audio.sfx" must be "propios" (our own sound effects) or null (turn them off).');
    if (valor === null) {
      if (objeto(spec.audio) && spec.audio.sfx !== undefined) {
        const a = grupoDe(spec, "audio");
        delete a.sfx;
      }
    } else grupoDe(spec, "audio").sfx = valor;
    return null;
  }
  if (INTERRUPTORES_AUDIO.includes(clave)) {
    if (!valeReplica(clave, valor)) return mot(`«${clave}» tiene que ser true o false.`, `"${clave}" must be true or false.`);
    grupoDe(spec, "audio")[clave.slice(6)] = valor;
    return null;
  }
  const regla = REGLAS_REPLICA[clave];
  if (!regla) return null;
  if (!valeReplica(clave, valor)) return mot(`«${clave}» tiene que ser ${regla.es}.`, `"${clave}" must be ${regla.en}.`);
  const [g, ...resto] = clave.split(".");
  if (g === "transitions" && resto[0] === "intro" && valor === null && !objeto(spec.transitions)) return null;
  // Grupos anidados (look.caption, presenter.auto).
  let o = grupoDe(spec, g);
  for (const k of resto.slice(0, -1)) o = grupoDe(o, k);
  const hoja = resto[resto.length - 1];
  o[hoja] = Array.isArray(valor) ? [...valor] : valor;
  if (g === "transitions" && hoja === "intro" && valor !== null && !(Array.isArray(o.kinds) && o.kinds.length)) o.kinds = [valor];
  return null;
}

function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (objeto(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** Longitud de la unión de unos intervalos. */
function largoUnion(tramos: [number, number][]): number {
  const t = tramos.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let fin = -Infinity;
  for (const [a, b] of t) {
    const desde = Math.max(a, fin);
    if (b > desde) total += b - desde;
    fin = Math.max(fin, b);
  }
  return total;
}

/**
 * Reel que queda (s) con el recorte y la velocidad del lote: la voz montada (segments, reloj del clip base) dentro del
 * recorte, menos los trozos quitados en el lote, a la velocidad nueva. Con el mismo recorte y velocidad da duracion_reel_s
 * menos lo quitado.
 */
function reelEstimado(ctx: ContextoCambios, recorte: Recorte, quitados: [number, number][], velocidadBase: number, velocidad: number): number {
  const cero = ctx.inicio_reloj_s ?? ctx.recorte_original.inicio_s;
  const desde = recorte.inicio_s - cero;
  const hasta = recorte.fin_s - cero;
  const dentro: [number, number][] = ctx.segments.segments.map(([a, b]) => [Math.max(a, desde), Math.min(b, hasta)]);
  const voz = largoUnion(dentro);
  const quitada = largoUnion(dentro.flatMap(([a, b]) => quitados.map(([x, y]): [number, number] => [Math.max(a, x), Math.min(b, y)])));
  const escala = velocidadBase > 0 && velocidad > 0 ? velocidadBase / velocidad : 1;
  return ((voz - quitada) / ctx.segments.speed) * escala;
}

/**
 * Aplica la lista de cambios a una edición (§4–§5.2). Todo o nada: si algún cambio falla, `{ ok: false }` con un error
 * por cambio (índice en la lista y motivo en palabras) y no se aplica ninguno. `cambiado` es false si el resultado es
 * igual a la base (no hay que encolar nada).
 */
export function aplicarCambios(base: EstadoEdicion, cambios: readonly unknown[], contexto: ContextoCambios): ResultadoCambios {
  const spec = structuredClone(base.spec) as Record<string, unknown>;
  let cortes: Corte[] = base.cortes.map((c) => ({ ...c }));
  let recorte: Recorte = { ...base.recorte };
  let velocidad = base.velocidad;
  const errores: ErrorCambio[] = [];
  if (!Array.isArray(cambios)) return { ok: false, errores: [{ indice: -1, ...mot("Los cambios tienen que ser una lista.", "The changes must be a list.") }] };
  if (cambios.length > MAX_CAMBIOS) return { ok: false, errores: [{ indice: -1, ...mot(`Como mucho ${MAX_CAMBIOS} cambios a la vez.`, `At most ${MAX_CAMBIOS} changes at once.`) }] };

  const sub = (k: "cta" | "captions"): Record<string, unknown> => {
    if (!objeto(spec[k])) spec[k] = {};
    return spec[k] as Record<string, unknown>;
  };
  const keywordAntes = objeto(base.spec.cta) && texto(base.spec.cta.keyword) ? base.spec.cta.keyword : "";
  let teaserTexto: string | null = null;
  // Música: pista (undefined = no se toca, null = quitar) y volumen; se arman al final del lote (el orden no importa).
  let musicaPista: string | null | undefined;
  let musicaVolumen: number | undefined;
  let quitadoReel = 0;
  const quitadosClip: [number, number][] = [];
  const graficosNuevos = new Map<string, number>();
  const siguienteId = () => `c${cortes.reduce((m, c) => Math.max(m, /^c(\d+)$/.exec(c.id) ? Number(c.id.slice(1)) : 0), 0) + 1}`;
  // Formas de cada palabra del Reel, por su clave sin mayúsculas.
  const formas = new Map<string, string[]>();
  for (const p of contexto.palabras) {
    const w = limpia(p.w);
    if (!w) continue;
    const l = formas.get(w.toLowerCase()) ?? [];
    if (!l.includes(w)) l.push(w);
    formas.set(w.toLowerCase(), l);
  }

  /** De dónde sale el plano, comprobado: solo vídeos propios y stock ya bajado, y un trozo que quepa en el vídeo. */
  const trozoDeApoyo = (c: FuenteApoyo, dur: number): Motivo | { bruto_id?: string; stock?: string; desde: number } => {
    const deStock = c.stock !== undefined;
    const video = deStock ? contexto.stock?.find((x) => x.id === c.stock) : contexto.brutos?.find((b) => b.id === c.bruto_id);
    if (!video) {
      return deStock
        ? mot(`El vídeo de stock «${c.stock}» no está bajado: pide el cambio en el chat para que la app lo busque.`, `The stock video "${c.stock}" is not downloaded: ask for the change in the chat so the app looks for it.`)
        : mot(`«bruto_id» tiene que ser uno de los vídeos propios de la persona (no vale «${c.bruto_id}»).`, `"bruto_id" must be one of the person's own videos ("${c.bruto_id}" is not).`);
    }
    const tope = r3(video.duracion - dur);
    const desde = c.desde_s ?? Math.max(0, Math.min(DESDE_STOCK, tope));
    if (desde < 0 || desde > tope) return mot(`«desde_s» tiene que ser un segundo de ese vídeo (0 a ${tope}).`, `"desde_s" must be a second of that video (0 to ${tope}).`);
    return deStock ? { stock: c.stock, desde } : { bruto_id: c.bruto_id, desde };
  };

  const aplicarUno = (c: Cambio, indice: number): Motivo | null => {
    switch (c.op) {
      case "poner": {
        const { clave, valor } = c;
        if (!(CLAVES_PONER as readonly string[]).includes(clave)) return claveNoPermitida(clave, "poner", CLAVES_PONER);
        if ((CLAVES_REPLICA as readonly string[]).includes(clave)) return ponerReplica(spec, clave, valor);
        switch (clave as ClavePoner) {
          case "cta.keyword": {
            // Las mismas reglas que ponerPalabra (api/clips/[id]/editar): una línea, 1–30 caracteres sin los espacios de los bordes.
            if (!texto(valor) || /[\r\n]/.test(valor) || !valor.trim() || valor.trim().length > 30) return mot("La palabra del cierre va en una línea y tiene de 1 a 30 caracteres.", "The ending word goes on one line and has 1 to 30 characters.");
            sub("cta").keyword = valor.trim();
            return null;
          }
          case "cta.label":
          case "cta.dm_text":
            if (!texto(valor) || !una_linea(valor, 60)) return mot(`«${clave}» tiene que ser un texto de una línea de hasta 60 caracteres.`, `"${clave}" must be one line of text of up to 60 characters.`);
            sub("cta")[clave.slice(4)] = valor;
            return null;
          case "cta.desde_el_final":
            if (!numero(valor) || valor < 1 || valor > 15) return mot("«cta.desde_el_final» tiene que ser un número de 1 a 15 (segundos antes del final).", '"cta.desde_el_final" must be a number from 1 to 15 (seconds before the end).');
            sub("cta").desde_el_final = valor;
            return null;
          case "captions.max_words":
            if (!Number.isInteger(valor) || (valor as number) < 1 || (valor as number) > 6) return mot("«captions.max_words» tiene que ser un entero de 1 a 6.", '"captions.max_words" must be a whole number from 1 to 6.');
            sub("captions").max_words = valor;
            return null;
          case "teaser.texto":
            if (!texto(valor) || !valor.trim() || !una_linea(valor, 80)) return mot("«teaser.texto» tiene que ser un texto de una línea de 1 a 80 caracteres.", '"teaser.texto" must be one line of text of 1 to 80 characters.');
            teaserTexto = valor.trim();
            return null;
          case "velocidad":
            if (!numero(valor) || valor < 1 || valor > 1.25) return mot("«velocidad» tiene que ser un número de 1 a 1,25.", '"velocidad" (speed) must be a number from 1 to 1.25.');
            velocidad = valor;
            return null;
          case "musica.pista": {
            if (valor === null) {
              musicaPista = null;
              return null;
            }
            const pistas = contexto.pistas ?? [];
            if (!pistas.length) return mot("No hay pistas de música subidas: súbelas en Mi marca → Música.", "There are no music tracks uploaded: upload them in My brand → Music.");
            if (!texto(valor) || !pistas.some((p) => p.id === valor)) return mot(`«musica.pista» tiene que ser el id de una pista de la marca (no existe «${String(valor)}»).`, `"musica.pista" must be the id of one of the brand's tracks ("${String(valor)}" does not exist).`);
            musicaPista = valor;
            return null;
          }
          case "musica.volumen":
            if (!Number.isInteger(valor) || (valor as number) < 5 || (valor as number) > 50) return mot("«musica.volumen» tiene que ser un entero de 5 a 50 (por ciento).", '"musica.volumen" must be a whole number from 5 to 50 (percent).');
            musicaVolumen = valor as number;
            return null;
        }
        return null;
      }
      case "anadir":
      case "quitar": {
        const { clave, valores } = c;
        if (!(CLAVES_LISTA as readonly string[]).includes(clave)) return claveNoPermitida(clave, c.op, CLAVES_LISTA);
        if (!valores.length || valores.length > MAX_LISTA || valores.some((v) => !v.trim() || v.length > MAX_PAR)) return mot(`«${c.op}» necesita de 1 a ${MAX_LISTA} palabras de hasta ${MAX_PAR} caracteres.`, `"${c.op}" needs 1 to ${MAX_LISTA} words of up to ${MAX_PAR} characters.`);
        const caps = sub("captions");
        const k = clave.slice("captions.".length);
        const actual = Array.isArray(caps[k]) ? (caps[k] as unknown[]).filter(texto) : [];
        if (c.op === "quitar") {
          const fuera = new Set(valores.map(clavePalabra));
          caps[k] = actual.filter((w) => !fuera.has(clavePalabra(w)));
          // Verde sin resaltar no se ve: quitar de highlight la quita también de green.
          if (k === "highlight" && Array.isArray(caps.green)) caps.green = (caps.green as unknown[]).filter(texto).filter((w) => !fuera.has(clavePalabra(w)));
          return null;
        }
        const faltan = valores.filter((v) => !formas.has(clavePalabra(v)));
        if (faltan.length) return mot(`Estas palabras no salen en el Reel: ${faltan.map((w) => `«${w}»`).join(", ")}.`, `These words are not in the Reel: ${faltan.map((w) => `"${w}"`).join(", ")}.`);
        const nueva = [...actual];
        for (const v of valores) for (const f of formas.get(clavePalabra(v))!) if (!nueva.includes(f)) nueva.push(f);
        if (nueva.length > MAX_LISTA) return mot(`«${clave}» no puede tener más de ${MAX_LISTA} palabras.`, `"${clave}" cannot have more than ${MAX_LISTA} words.`);
        caps[k] = nueva;
        // En reelkit el verde es `.hl.g`: una palabra verde tiene que estar también en highlight o sale sin color.
        if (k === "green") {
          const hl = Array.isArray(caps.highlight) ? (caps.highlight as unknown[]).filter(texto) : [];
          for (const f of nueva) if (!hl.includes(f)) hl.push(f);
          if (hl.length > MAX_LISTA) return mot(`«captions.highlight» no puede tener más de ${MAX_LISTA} palabras (las verdes también cuentan).`, `"captions.highlight" cannot have more than ${MAX_LISTA} words (green words count too).`);
          caps.highlight = hl;
        }
        return null;
      }
      case "poner_par":
      case "quitar_par": {
        const { clave, de } = c;
        if (!(CLAVES_PAR as readonly string[]).includes(clave)) return claveNoPermitida(clave, c.op, CLAVES_PAR);
        const a = c.op === "poner_par" ? c.a : "";
        if (!de.trim() || !una_linea(de, MAX_PAR) || (c.op === "poner_par" && (!a.trim() || !una_linea(a, MAX_PAR)))) return mot(`Cada lado del par tiene que ser un texto de una línea de 1 a ${MAX_PAR} caracteres.`, `Each side of the pair must be one line of text of 1 to ${MAX_PAR} characters.`);
        const caps = sub("captions");
        if (clave === "captions.fix") {
          const fix = objeto(caps.fix) ? { ...caps.fix } : {};
          if (c.op === "quitar_par") {
            if (!Object.hasOwn(fix, de)) return mot(`«captions.fix» no tiene «${de}».`, `"captions.fix" has no "${de}".`);
            delete fix[de];
          } else fix[de] = a;
          caps.fix = fix;
        } else {
          const rep = Array.isArray(caps.replace) ? (caps.replace as unknown[]).filter((p): p is [string, string] => Array.isArray(p)) : [];
          const sin = rep.filter((p) => p[0] !== de);
          if (c.op === "quitar_par") {
            if (sin.length === rep.length) return mot(`«captions.replace» no tiene «${de}».`, `"captions.replace" has no "${de}".`);
            caps.replace = sin;
          } else {
            const i = rep.findIndex((p) => p[0] === de);
            caps.replace = i >= 0 ? rep.map((p, j) => (j === i ? [de, a] : p)) : [...rep, [de, a]];
          }
        }
        return null;
      }
      case "quitar_tramo": {
        const { desde_s, hasta_s } = c;
        const largo = hasta_s - desde_s;
        if (largo < 0.1 - EPS || largo > 15 + EPS) return mot("El trozo que se quita tiene que durar entre 0,1 y 15 s.", "The part to remove must last between 0.1 and 15 s.");
        if (desde_s < -EPS || hasta_s > contexto.duracion_reel_s + EPS) return mot(`El trozo tiene que estar dentro del Reel (0 a ${r3(contexto.duracion_reel_s)} s).`, `The part must be inside the Reel (0 to ${r3(contexto.duracion_reel_s)} s).`);
        if (contexto.duracion_reel_s - quitadoReel - largo < 8 - EPS) return mot("El Reel no puede quedar por debajo de 8 s.", "The Reel cannot be shorter than 8 s.");
        const desde = relojReelAClip(contexto.segments, Math.max(0, desde_s), "inicio");
        const hasta = relojReelAClip(contexto.segments, Math.min(hasta_s, contexto.duracion_reel_s), "fin");
        if (desde === null || hasta === null || hasta <= desde) return mot("Ese trozo no está en el Reel.", "That part is not in the Reel.");
        quitadoReel += largo;
        quitadosClip.push([desde, hasta]);
        cortes = [...cortes, { id: siguienteId(), desde_clip: desde, hasta_clip: hasta }];
        return null;
      }
      case "recuperar_tramo": {
        if (!cortes.some((k) => k.id === c.id)) return mot(`No hay ningún trozo quitado con el id «${c.id}».`, `There is no removed part with the id "${c.id}".`);
        cortes = cortes.filter((k) => k.id !== c.id);
        return null;
      }
      case "recorte": {
        const { inicio_s, fin_s } = c;
        const o = contexto.recorte_original;
        if (Math.abs(inicio_s - o.inicio_s) > 10 + EPS || Math.abs(fin_s - o.fin_s) > 10 + EPS) return mot(`El inicio y el fin solo se pueden mover 10 s como mucho (inicio ${r3(o.inicio_s)} s, fin ${r3(o.fin_s)} s).`, `The start and the end can only move 10 s at most (start ${r3(o.inicio_s)} s, end ${r3(o.fin_s)} s).`);
        if (inicio_s < -EPS || fin_s > contexto.duracion_bruto_s + EPS) return mot(`El recorte tiene que estar dentro del vídeo (0 a ${r3(contexto.duracion_bruto_s)} s).`, `The trim must be inside the video (0 to ${r3(contexto.duracion_bruto_s)} s).`);
        const largo = fin_s - inicio_s;
        if (largo < 8 - EPS || largo > 90 + EPS) return mot("El clip tiene que durar entre 8 y 90 s.", "The clip must last between 8 and 90 s.");
        recorte = { inicio_s, fin_s };
        return null;
      }
      case "anadir_objeto":
      case "anadir_imagen": {
        const { t_s, dur_s } = c;
        if (t_s < 0 || t_s > contexto.duracion_reel_s + EPS) return mot(`«t_s» tiene que ser un segundo del Reel (0 a ${r3(contexto.duracion_reel_s)}).`, `"t_s" must be a second of the Reel (0 to ${r3(contexto.duracion_reel_s)}).`);
        if (dur_s < DUR_MIN - EPS || dur_s > DUR_MAX + EPS) return mot("«dur_s» tiene que ser un número de 1,2 a 5 (segundos).", '"dur_s" must be a number from 1.2 to 5 (seconds).');
        const max = c.op === "anadir_objeto" ? 24 : 40;
        const rotulo = (c.texto ?? "").trim();
        if (!una_linea(rotulo, max)) return mot(`«texto» tiene que ser un texto de una línea de hasta ${max} caracteres.`, `"texto" must be one line of text of up to ${max} characters.`);
        if (c.op === "anadir_objeto" && !(OBJETOS_3D as readonly string[]).includes(c.objeto)) return mot(`«objeto» tiene que ser uno de: ${OBJETOS_3D.join(", ")}.`, `"objeto" must be one of: ${OBJETOS_3D.join(", ")}.`);
        if (c.op === "anadir_imagen" && !contexto.imagenes?.some((x) => x.id === c.imagen)) {
          return contexto.imagenes?.length
            ? mot(`«imagen» tiene que ser el id de una imagen de la marca o de este clip (no existe «${c.imagen}»).`, `"imagen" must be the id of an image of the brand or of this clip ("${c.imagen}" does not exist).`)
            : mot("No hay ninguna imagen que poner: sube una foto o el logo en Mi marca.", "There is no image to show: upload a photo or the logo in My brand.");
        }
        const t = relojReelAClip(contexto.segments, Math.min(t_s, contexto.duracion_reel_s), "inicio");
        if (t === null) return mot("Ese segundo no está en el Reel.", "That second is not in the Reel.");
        const hay = conIdsDeGraficos(spec).graficos_clip;
        const lista = Array.isArray(hay) ? (hay as unknown[]) : [];
        if (lista.length >= MAX_GRAFICOS) return mot(`Este Reel ya lleva ${MAX_GRAFICOS} gráficos: quita antes alguno.`, `This Reel already has ${MAX_GRAFICOS} graphics: remove one first.`);
        // Sin lista, el render aún tiene que elegir los que pide el estilo: que estos no se lo salten.
        if (!Array.isArray(hay) && objeto(spec.graficos)) spec.graficos_por_elegir = true;
        const id = siguienteIdDeGrafico(lista, conIdsDeGraficos(base.spec).graficos_clip);
        const que = c.op === "anadir_objeto" ? { tipo: "objeto3d", objeto: c.objeto } : { tipo: "imagen", imagen: c.imagen };
        spec.graficos_clip = [...lista, { id, ...que, t, dur: r3(dur_s), ...(rotulo ? { texto: rotulo } : {}) }];
        graficosNuevos.set(id, indice);
        return null;
      }
      case "quitar_grafico": {
        const hay = conIdsDeGraficos(spec).graficos_clip;
        const lista = Array.isArray(hay) ? (hay as unknown[]) : [];
        const quedan = lista.filter((g) => !(objeto(g) && g.id === c.id));
        if (quedan.length === lista.length) return mot(`No hay ningún gráfico con el id «${c.id}».`, `There is no graphic with the id "${c.id}".`);
        spec.graficos_clip = quedan;
        return null;
      }
      case "buscar_apoyo":
        return mot("«buscar_apoyo» solo vale en el chat: aquí usa cambiar_apoyo, anadir_apoyo o quitar_apoyo.", '"buscar_apoyo" only works in the chat: use cambiar_apoyo, anadir_apoyo or quitar_apoyo here.');
      case "cambiar_apoyo":
      case "quitar_apoyo": {
        const planos = Array.isArray(spec.broll_clip) ? (spec.broll_clip as unknown[]) : [];
        const i = planos.findIndex((p) => idDeApoyo(p) === c.id);
        if (i < 0) return mot(`No hay ningún vídeo de apoyo con el id «${c.id}».`, `There is no support shot with the id "${c.id}".`);
        if (c.op === "quitar_apoyo") {
          const quedan = planos.filter((_, j) => j !== i);
          // Sin planos y con los del estilo aún por elegir: una lista vacía impediría elegirlos.
          if (!quedan.length && (planos[i] as Obj).antes_del_estilo) delete spec.broll_clip;
          else spec.broll_clip = quedan;
          return null;
        }
        const { origen: _origen, bruto_id, stock, desde, ...plano } = planos[i] as Obj;
        const trozo = trozoDeApoyo(c, numero(plano.dur) ? plano.dur : DUR_APOYO);
        if ("motivo" in trozo) return trozo;
        if (bruto_id === trozo.bruto_id && stock === trozo.stock && desde === trozo.desde) return null;
        // Sin `origen`: el corte lo hace el trabajo de render (lib/broll.ts).
        spec.broll_clip = planos.map((p, j) => (j === i ? { ...plano, archivo: `assets/broll/broll_${c.id.slice(1)}.mp4`, ...trozo } : p));
        return null;
      }
      case "anadir_apoyo": {
        const { t_s, dur_s } = c;
        if (dur_s < 0.8 - EPS || dur_s > 4 + EPS) return mot("«dur_s» tiene que ser un número de 0,8 a 4 (segundos).", '"dur_s" must be a number from 0.8 to 4 (seconds).');
        const t = t_s < 0 || t_s + dur_s > contexto.duracion_reel_s + EPS ? null : relojReelAClip(contexto.segments, t_s, "inicio");
        if (t === null) return mot(`El vídeo de apoyo tiene que caber en el Reel (0 a ${r3(contexto.duracion_reel_s)} s).`, `The support shot must fit inside the Reel (0 to ${r3(contexto.duracion_reel_s)} s).`);
        const planos = Array.isArray(spec.broll_clip) ? (spec.broll_clip as unknown[]) : [];
        if (planos.length >= MAX_APOYOS) return mot(`El Reel ya lleva ${MAX_APOYOS} vídeos de apoyo, el máximo: quita alguno.`, `The Reel already has ${MAX_APOYOS} support shots, the maximum: remove one.`);
        const trozo = trozoDeApoyo(c, dur_s);
        if ("motivo" in trozo) return trozo;
        // El estilo lleva B-roll y no se llegó a elegir: la marca hace que el render lo elija alrededor de este plano.
        const pendiente = objeto(spec.broll) && (!Array.isArray(spec.broll_clip) || planos.some((p) => objeto(p) && p.antes_del_estilo));
        spec.broll_clip = [...planos, { t, dur: dur_s, archivo: `assets/broll/broll_${numeroLibre([...(Array.isArray(base.spec.broll_clip) ? base.spec.broll_clip : []), ...planos])}.mp4`, mov: planos.length % 2 ? "out" : "in", ...trozo, ...(pendiente ? { antes_del_estilo: true } : {}) }];
        return null;
      }
    }
  };

  cambios.forEach((c, indice) => {
    const forma = revisarForma(c);
    const motivo = forma ?? aplicarUno(c as Cambio, indice);
    if (motivo) errores.push({ indice, ...motivo });
  });

  if (musicaPista !== undefined || musicaVolumen !== undefined) {
    const antes = objeto(spec.music) ? spec.music : null;
    const pista = musicaPista === undefined ? (antes && texto(antes.pista) ? antes.pista : null) : musicaPista;
    if (pista === null) {
      if (musicaPista === undefined) errores.push({ indice: cambios.findIndex((c) => objeto(c) && c.clave === "musica.volumen"), ...mot("No hay música puesta: pon antes una pista (musica.pista).", "There is no music on: set a track first (musica.pista).") });
      delete spec.music;
    } else {
      const v = (musicaVolumen ?? (antes && numero(antes.bed) ? Math.round(antes.bed * 100) : VOLUMEN_MUSICA_POR_DEFECTO)) / 100;
      spec.music = { pista, src: ARCHIVO_MUSICA, bed: v, intro: v, media_start: 0 };
    }
  }

  // La palabra del cierre puede haber cambiado en cualquier punto del lote: el aviso se arma al final.
  const keyword = objeto(spec.cta) && texto(spec.cta.keyword) ? spec.cta.keyword : "";
  if (teaserTexto !== null) {
    const html = teaserHtml(teaserTexto, keyword);
    if (html.length > 300) errores.push({ indice: cambios.findIndex((c) => objeto(c) && c.clave === "teaser.texto"), ...mot("«teaser.texto» tiene demasiados símbolos: el aviso pasa de 300 caracteres.", '"teaser.texto" has too many symbols: the teaser goes over 300 characters.') });
    const t = objeto(spec.teaser) ? spec.teaser : null;
    spec.teaser = { html, from: t && numero(t.from) ? t.from : 0 };
  } else if (keyword !== keywordAntes && objeto(spec.teaser) && texto(spec.teaser.html) && keywordAntes) {
    spec.teaser = { ...spec.teaser, html: spec.teaser.html.replace(palabraEntera(escaparHtml(keywordAntes)), () => escaparHtml(keyword)) };
  }

  // F11: transiciones sin kinds no las pinta el motor (las exige); un grupo vacío que no estaba en la base, fuera.
  if (!errores.length && objeto(spec.transitions) && !(Array.isArray(spec.transitions.kinds) && spec.transitions.kinds.length)) {
    const indice = cambios.reduce<number>((m, c, i) => (objeto(c) && c.op === "poner" && texto(c.clave) && c.clave.startsWith("transitions") ? i : m), -1);
    errores.push({ indice, ...mot("Para las transiciones hace falta «transitions.kinds» (o «transitions.intro»): di cuáles.", 'Transitions need "transitions.kinds" (or "transitions.intro"): say which ones.') });
  }
  for (const g of ["hook", "transitions", "look", "presenter", "audio", "rotulo"]) if (objeto(spec[g]) && !Object.keys(spec[g] as Obj).length && base.spec[g] === undefined) delete spec[g];

  if (!errores.length) {
    const queda = reelEstimado(contexto, recorte, quitadosClip, base.velocidad, velocidad);
    // Solo si el lote lo acorta: una base que ya era corta (vídeo corto) admite los cambios que no la acortan.
    if (queda < 8 - EPS && queda < reelEstimado(contexto, base.recorte, [], base.velocidad, base.velocidad) - EPS) {
      const ultimo = (que: (c: Record<string, unknown>) => boolean) => cambios.reduce<number>((m, c, i) => (objeto(c) && que(c) ? i : m), -1);
      const indice = [ultimo((c) => c.op === "recorte"), ultimo((c) => c.op === "quitar_tramo"), ultimo((c) => c.op === "poner" && c.clave === "velocidad")].find((i) => i >= 0) ?? -1;
      errores.push({ indice, ...mot(`El Reel no puede quedar por debajo de 8 s (con este recorte quedarían unos ${r3(queda)} s).`, `The Reel cannot be shorter than 8 s (this trim would leave about ${r3(queda)} s).`) });
    }
  }

  if (errores.length) return { ok: false, errores };
  const resultado: EstadoEdicion = { spec, cortes, recorte, velocidad };
  return { ok: true, resultado, cambiado: canonico(resultado) !== canonico(base), graficos_nuevos: graficosNuevos };
}
