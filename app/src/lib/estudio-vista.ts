// F8 (Versiones v2): lógica pura del estudio (vídeo + chat con Claude, docs/maqueta-versiones-v2.html vista 3). Sin React
// ni red: se prueba en pruebas/lib/estudio-vista.test.ts. Contrato (diseño 2026-12-13 §7–§9):
//   GET /api/clips/:id/ediciones → { clip_origen_id, ediciones[], chat[] }   (:id = el original o uno editado)
//   GET /api/ediciones/:id       → { editable, cortes, recorte, duracion_reel_s, palabras, calidad, … }
//   POST /api/ediciones/:id/chat { texto } · POST /api/ediciones/:id/cambios { cambios }
//
// Supuestos (el contrato no los fija):
// - Una edición puede traer la lista de lo que cambió como `cambios` (lista) o `cambios_json` (texto JSON, la columna del
//   diseño §2). Si no trae ninguna, el hilo enseña solo el texto de Claude.
// - Las ediciones de origen `cambio_directo` (botones gratis, sin Claude) no tienen mensaje en el chat: el hilo las
//   enseña como un aviso con su número y su «Deshacer».
// - El contador «Hoy: N de M» cuenta los mensajes de la persona de hoy (hora local) de ESTE clip; el tope real es por
//   marca y lo da la API en el 429.
import type { Cambio, NoSePuede } from "./edicion-cambios";
import { CLAVES_LISTA, CLAVES_PONER, CLAVES_REPLICA, type ValorPoner } from "./edicion-cambios";
import { minutosSegundos } from "./pantallas-b";
import { traducir, type ClaveTexto, type IdiomaInterfaz } from "@/i18n/textos";

const texto = (v: unknown): string | null => (typeof v === "string" ? v : null);
const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const objeto = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export type EstadoEdicion = "en_cola" | "en_curso" | "hecha" | "fallida";
const ESTADOS: readonly string[] = ["en_cola", "en_curso", "hecha", "fallida"];

export interface EdicionEstudio {
  id: string;
  numero: number;
  padre_id: string | null;
  origen: "estilo" | "chat" | "cambio_directo";
  pedido: string | null;
  estado: EstadoEdicion;
  clip_id: string | null;
  estilo: { id: string; nombre: string } | null;
  trabajo_id: string | null;
  creado_en: string;
  /** Lo que cambió respecto a su padre (§4), si la API lo da. */
  cambios: Cambio[] | null;
}

export interface MensajeEstudio {
  id: string;
  rol: "persona" | "claude";
  texto: string;
  resultado: "cambio" | "no_se_puede" | "invalido" | "error" | null;
  edicion_base_id: string | null;
  edicion_nueva_id: string | null;
  no_se_puede: NoSePuede[];
  creado_en: string;
}

export interface Estudio {
  clip_origen_id: string | null;
  ediciones: EdicionEstudio[];
  chat: MensajeEstudio[];
  /** Mensajes al chat de hoy y tope, de TODA la marca (el tope es por marca); null si la API no lo da. */
  hoy: { usados: number; tope: number } | null;
}

function leerCambios(o: Record<string, unknown>): Cambio[] | null {
  let v: unknown = o.cambios;
  if (!Array.isArray(v) && typeof o.cambios_json === "string") {
    try {
      v = JSON.parse(o.cambios_json);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(v)) return null;
  return v.filter((c): c is Cambio => !!objeto(c) && typeof (c as { op?: unknown }).op === "string");
}

function leerEdicion(v: unknown): EdicionEstudio | null {
  const o = objeto(v);
  const id = texto(o?.id);
  const n = numero(o?.numero);
  if (!o || !id || n === null) return null;
  const origen = o.origen === "chat" || o.origen === "cambio_directo" ? o.origen : "estilo";
  const est = objeto(o.estilo);
  return {
    id,
    numero: n,
    padre_id: texto(o.padre_id),
    origen,
    pedido: texto(o.pedido),
    estado: (ESTADOS.includes(o.estado as string) ? o.estado : "hecha") as EstadoEdicion,
    clip_id: texto(o.clip_id),
    estilo: est && texto(est.id) && texto(est.nombre) ? { id: est.id as string, nombre: est.nombre as string } : null,
    trabajo_id: texto(o.trabajo_id),
    creado_en: texto(o.creado_en) ?? "",
    cambios: leerCambios(o),
  };
}

function leerNoSePuede(v: unknown): NoSePuede[] {
  if (!Array.isArray(v)) return [];
  const salida: NoSePuede[] = [];
  for (const x of v) {
    const o = objeto(x);
    const que = texto(o?.que);
    const por_que = texto(o?.por_que);
    if (!o || !que || !por_que) continue;
    const alternativa = texto(o.alternativa);
    salida.push(alternativa ? { que, por_que, alternativa } : { que, por_que });
  }
  return salida;
}

function leerMensaje(v: unknown): MensajeEstudio | null {
  const o = objeto(v);
  const id = texto(o?.id);
  const t = texto(o?.texto);
  if (!o || !id || t === null || (o.rol !== "persona" && o.rol !== "claude")) return null;
  const r = o.resultado;
  return {
    id,
    rol: o.rol,
    texto: t,
    resultado: r === "cambio" || r === "no_se_puede" || r === "invalido" || r === "error" ? r : null,
    edicion_base_id: texto(o.edicion_base_id),
    edicion_nueva_id: texto(o.edicion_nueva_id),
    no_se_puede: leerNoSePuede(o.no_se_puede),
    creado_en: texto(o.creado_en) ?? "",
  };
}

/** GET /api/clips/:id/ediciones, comprobado pieza a pieza: ediciones por número y chat por fecha. null sin lista. */
export function leerEstudio(datos: unknown): Estudio | null {
  const o = objeto(datos);
  if (!o || !Array.isArray(o.ediciones)) return null;
  const ediciones = o.ediciones.map(leerEdicion).filter((e): e is EdicionEstudio => e !== null).sort((a, b) => a.numero - b.numero);
  const chat = (Array.isArray(o.chat) ? o.chat : [])
    .map(leerMensaje)
    .filter((m): m is MensajeEstudio => m !== null)
    .map((m, i) => [m, i] as const)
    .sort(([a, i], [b, j]) => (a.creado_en < b.creado_en ? -1 : a.creado_en > b.creado_en ? 1 : i - j))
    .map(([m]) => m);
  const h = objeto(o.hoy);
  const usados = numero(h?.usados);
  const tope = numero(h?.tope);
  return { clip_origen_id: texto(o.clip_origen_id), ediciones, chat, hoy: usados !== null && tope !== null ? { usados, tope } : null };
}

/** La edición que enseña el estudio: la del clip de la dirección; si es el original, la más nueva ya hecha. */
export function edicionDelEstudio(ediciones: readonly EdicionEstudio[], clipId: string): EdicionEstudio | null {
  const propia = ediciones.find((e) => e.clip_id === clipId);
  if (propia) return propia;
  const hechas = ediciones.filter((e) => e.estado === "hecha" && e.clip_id);
  return hechas.length ? hechas.reduce((a, b) => (b.numero > a.numero ? b : a)) : null;
}

/** Antes = el clip de la edición padre (o el original si no hay padre); Después = el de la elegida. */
export function antesDespues(estudio: Estudio, elegida: EdicionEstudio): { antes: string | null; antesNumero: number | null; despues: string | null } {
  const padre = elegida.padre_id ? estudio.ediciones.find((e) => e.id === elegida.padre_id) : undefined;
  if (padre?.clip_id) return { antes: padre.clip_id, antesNumero: padre.numero, despues: elegida.clip_id };
  return { antes: estudio.clip_origen_id, antesNumero: null, despues: elegida.clip_id };
}

/** La edición que se está renderizando (en cola o en curso, con su trabajo), si hay una. */
export function edicionEnMarcha(ediciones: readonly EdicionEstudio[]): EdicionEstudio | null {
  return [...ediciones].reverse().find((e) => (e.estado === "en_cola" || e.estado === "en_curso") && e.trabajo_id) ?? null;
}

export type ElementoHilo =
  | { tipo: "persona"; mensaje: MensajeEstudio }
  | { tipo: "claude"; mensaje: MensajeEstudio; edicion: EdicionEstudio | null; padre: EdicionEstudio | null }
  | { tipo: "directo"; edicion: EdicionEstudio; padre: EdicionEstudio | null };

/** El hilo en orden: mensajes y, entre ellos, las ediciones hechas con un botón (sin Claude). */
export function hiloDelChat(estudio: Estudio): ElementoHilo[] {
  const porId = new Map(estudio.ediciones.map((e) => [e.id, e]));
  const padreDe = (e: EdicionEstudio | null | undefined) => (e?.padre_id ? porId.get(e.padre_id) ?? null : null);
  const lista: { cuando: string; el: ElementoHilo }[] = [];
  for (const m of estudio.chat) {
    if (m.rol === "persona") lista.push({ cuando: m.creado_en, el: { tipo: "persona", mensaje: m } });
    else {
      const edicion = m.edicion_nueva_id ? porId.get(m.edicion_nueva_id) ?? null : null;
      lista.push({ cuando: m.creado_en, el: { tipo: "claude", mensaje: m, edicion, padre: padreDe(edicion) } });
    }
  }
  for (const e of estudio.ediciones) if (e.origen === "cambio_directo") lista.push({ cuando: e.creado_en, el: { tipo: "directo", edicion: e, padre: padreDe(e) } });
  return lista
    .map((x, i) => [x, i] as const)
    .sort(([a, i], [b, j]) => (a.cuando < b.cuando ? -1 : a.cuando > b.cuando ? 1 : i - j))
    .map(([x]) => x.el);
}

/** Mensajes de la persona desde las 00:00 de hoy (hora local). */
export function contarHoy(chat: readonly { rol: string; creado_en: string }[], ahora: Date = new Date()): number {
  const inicio = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate()).getTime();
  return chat.filter((m) => m.rol === "persona" && new Date(m.creado_en).getTime() >= inicio).length;
}

/** «09:07» en hora local; null si no es una fecha. */
export function horaLocal(iso: unknown): string | null {
  if (typeof iso !== "string") return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

const ERRORES_CHAT: Record<string, ClaveTexto> = {
  chat_en_curso: "v2.err.chat_en_curso",
  edicion_en_curso: "v2.err.edicion_en_curso",
  claude_no_conectado: "v2.err.claude_no_conectado",
  cambio_invalido: "v2.err.cambio_invalido",
  tope_chat: "v2.err.tope_chat",
  respuesta_invalida: "v2.err.respuesta_invalida",
  sin_conexion: "v2.err.sin_conexion",
  no_encontrado: "v2.err.no_encontrado",
  sin_segmentos: "v2.err.sin_segmentos",
  error_red: "app.error_red",
};

/** Texto propio de cada error del chat y de los cambios; null = usar el mensaje de la API (p. ej. un 400). */
export function claveErrorChat(codigo: string): ClaveTexto | null {
  return ERRORES_CHAT[codigo] ?? null;
}

/** Los motivos de un 422 cambio_invalido en el idioma activo: `motivo_en` en inglés (si falta, el español). */
export function motivosDelError(motivos: unknown, idioma: IdiomaInterfaz): string[] {
  if (!Array.isArray(motivos)) return [];
  const salida: string[] = [];
  for (const x of motivos) {
    const o = objeto(x);
    const es = texto(o?.motivo);
    if (!es) continue;
    salida.push((idioma === "en" && texto(o?.motivo_en)) || es);
  }
  return salida;
}

/**
 * Los mensajes de Claude que escribe el servidor (no Claude) se guardan en español: «no ha devuelto un cambio válido»,
 * «ha propuesto un cambio que no se puede hacer», «otra edición empezó…» y los errores de Claude. En inglés, la
 * pantalla los cambia por un texto de textos.ts según `resultado`. null = enseñar el texto guardado.
 */
export function claveTextoClaude(m: MensajeEstudio, idioma: IdiomaInterfaz): ClaveTexto | null {
  if (idioma === "es" || m.rol !== "claude") return null;
  if (m.resultado === "invalido") return "v2.est.claude_invalido";
  if (m.resultado === "error") return "v2.est.claude_error";
  return null;
}

/** El chip «No se puede todavía» solo con algo que enseñar (Claude puede contestar sin cambios para pedir que se aclare algo). */
export function muestraNoSePuede(m: Pick<MensajeEstudio, "no_se_puede">): boolean {
  return m.no_se_puede.length > 0;
}

/** Hasta aquí ya vale «~40 s» (no se ofrece por medio segundo). */
const HOLGURA_40_S = 0.5;

/**
 * «Déjalo en 40 s» sin Claude (diseño §8): un `recorte` que adelanta el fin lo que sobra del Reel (por su velocidad, en
 * segundos del clip). Si al final hay silencio o un trozo ya quitado, el Reel queda algo por encima de 40 s, nunca por
 * debajo. null si el Reel ya dura ~40 s o menos, si el fin no puede adelantarse tanto (`min_fin_s`, ±10 s del original)
 * o si el clip quedaría por debajo de 8 s.
 */
export function recorteA40(det: DetalleEdicion | null): Extract<Cambio, { op: "recorte" }> | null {
  const r = det?.recorte;
  const d = det?.duracion_reel_s;
  if (!det || !r || d === null || d === undefined || r.min_fin_s === null || d <= 40 + HOLGURA_40_S) return null;
  const fin = Math.round((r.fin_s - (d - 40) * det.velocidad) * 1000) / 1000;
  if (fin < r.min_fin_s - 1e-6 || fin - r.inicio_s < 8 || fin >= r.fin_s) return null;
  return { op: "recorte", inicio_s: r.inicio_s, fin_s: fin };
}

export const TOPE_MENSAJE = 500;

/** Caja de texto: 1–500 caracteres sin contar los espacios de los bordes. */
export function validarMensaje(t: string): { ok: boolean; n: number } {
  const n = t.trim().length;
  return { ok: n >= 1 && n <= TOPE_MENSAJE, n };
}

/** La palabra del cierre (las reglas de `poner cta.keyword`): una línea, 1–30. null si no vale. */
export function validarPalabra(p: string): string | null {
  const v = p.trim();
  return v && v.length <= 30 && !/[\r\n]/.test(p) ? v : null;
}

/** «Un poco más rápido»: la velocidad actual + 0,07, con tope 1,25. null si ya está al tope. */
export function masRapida(actual: number | undefined): number | null {
  const a = typeof actual === "number" && Number.isFinite(actual) ? actual : 1;
  if (a >= 1.25 - 1e-9) return null;
  return Math.round(Math.min(1.25, a + 0.07) * 100) / 100;
}

export interface CorteVista {
  id: string;
  desde_clip: number;
  hasta_clip: number;
  desde_reel: number | null;
  hasta_reel: number | null;
}

export interface PosicionCorte {
  id: string;
  /** % desde la izquierda de la línea (reloj del Reel). */
  izquierda: number;
  ancho: number;
  /** El corte cae fuera del Reel (sin reloj del Reel): se marca en ese borde. */
  borde: "inicio" | "fin" | null;
  corte: CorteVista;
}

const ANCHO_MIN = 1.2;

/** Cada corte en % de la línea del Reel. Sin reloj del Reel, una marca fina al borde más cercano del clip. */
export function posicionesCortes(cortes: readonly CorteVista[], duracionReel: number, duracionClip: number): PosicionCorte[] {
  return cortes.map((c) => {
    if (c.desde_reel !== null && c.hasta_reel !== null && duracionReel > 0) {
      const pc = (x: number) => Math.round(Math.max(0, Math.min(100, (x / duracionReel) * 100)) * 1000) / 1000;
      const izq = pc(c.desde_reel);
      const der = Math.max(izq, pc(c.hasta_reel));
      const ancho = Math.max(ANCHO_MIN, der - izq);
      return { id: c.id, izquierda: Math.min(izq, 100 - ancho), ancho, borde: null, corte: c };
    }
    const alInicio = c.desde_reel === null && c.hasta_reel !== null ? true : c.hasta_reel === null && c.desde_reel !== null ? false : (c.desde_clip + c.hasta_clip) / 2 < duracionClip / 2;
    return { id: c.id, izquierda: alInicio ? 0 : 100 - ANCHO_MIN, ancho: ANCHO_MIN, borde: alInicio ? "inicio" : "fin", corte: c };
  });
}

export interface MedidaCalidad {
  id: string;
  valor: number | null;
  estado: "verde" | "ambar" | "rojo" | "sin_medir";
  texto_es: string;
  texto_en: string;
  arreglo_es: string;
}
/** D7: medida en el vídeo ya hecho que solo informa (umbrales por calibrar): no cuenta en el resumen ni en los arreglos. */
export interface InformativaCalidad {
  id: string;
  valor: number | null;
  estado: "verde" | "ambar" | "sin_medir";
  texto_es: string;
  texto_en: string;
  /** Segundo del Reel al que señala (quietud, destello). */
  t: number | null;
}
export interface Calidad {
  semaforo: "verde" | "ambar" | "rojo";
  medidas: MedidaCalidad[];
  informativas?: InformativaCalidad[];
}

function leerCalidad(v: unknown): Calidad | null {
  const o = objeto(v);
  if (!o || (o.semaforo !== "verde" && o.semaforo !== "ambar" && o.semaforo !== "rojo") || !Array.isArray(o.medidas)) return null;
  const medidas: MedidaCalidad[] = [];
  for (const x of o.medidas) {
    const m = objeto(x);
    const id = texto(m?.id);
    const es = texto(m?.texto_es);
    if (!m || !id || !es || !["verde", "ambar", "rojo", "sin_medir"].includes(m.estado as string)) continue;
    medidas.push({ id, valor: numero(m.valor), estado: m.estado as MedidaCalidad["estado"], texto_es: es, texto_en: texto(m.texto_en) ?? es, arreglo_es: texto(m.arreglo_es) ?? "" });
  }
  const informativas: InformativaCalidad[] = [];
  for (const x of Array.isArray(o.informativas) ? o.informativas : []) {
    const m = objeto(x);
    const id = texto(m?.id);
    const es = texto(m?.texto_es);
    if (!m || !id || !es || !["verde", "ambar", "sin_medir"].includes(m.estado as string)) continue;
    informativas.push({ id, valor: numero(m.valor), estado: m.estado as InformativaCalidad["estado"], texto_es: es, texto_en: texto(m.texto_en) ?? es, t: numero(m.t) });
  }
  return { semaforo: o.semaforo, medidas, informativas };
}

/** Cuántas medidas medidas están en verde, de cuántas, y cuántas no verdes tienen arreglo. */
export function resumenCalidad(c: Calidad): { verdes: number; total: number; arreglables: number } {
  const medidas = c.medidas.filter((m) => m.estado !== "sin_medir");
  return {
    verdes: medidas.filter((m) => m.estado === "verde").length,
    total: medidas.length,
    arreglables: medidas.filter((m) => m.estado !== "verde" && m.arreglo_es.trim()).length,
  };
}

/**
 * Color de la insignia «N de M en verde». Sigue a la cuenta, no al peor valor (los puntos de cada medida ya dicen cuál
 * está en rojo): la maqueta pinta «5 de 7 en verde» con un rojo en ámbar. Todas verdes → ok; la mitad o más → aviso;
 * menos de la mitad → mal; sin medidas → gris.
 */
export function claseInsignia(r: { verdes: number; total: number }): "ok" | "aviso" | "mal" | "gris" {
  if (r.total <= 0) return "gris";
  if (r.verdes >= r.total) return "ok";
  return r.verdes * 2 >= r.total ? "aviso" : "mal";
}

/** El texto fijo de «Pedir a Claude que lo arregle»: los arreglos de lo que no está en verde (rojo primero), ≤ 500. */
export function textoArreglarCalidad(c: Calidad, idioma: IdiomaInterfaz = "es"): string {
  const inicio = idioma === "en" ? "Fix what is red or amber in the quality check:" : "Arregla lo que sale en rojo y ámbar del control de calidad:";
  const arreglos = c.medidas
    .filter((m) => (m.estado === "rojo" || m.estado === "ambar") && m.arreglo_es.trim())
    .sort((a, b) => (a.estado === b.estado ? 0 : a.estado === "rojo" ? -1 : 1))
    .map((m) => m.arreglo_es.trim().replace(/\.$/, ""));
  let salida = inicio;
  for (const a of arreglos) {
    const siguiente = `${salida} ${a}.`;
    if (siguiente.length > TOPE_MENSAJE) break;
    salida = siguiente;
  }
  return salida;
}

export interface DetalleEdicion {
  id: string;
  numero: number | null;
  clip_id: string | null;
  estado: string;
  editable: Record<string, unknown>;
  velocidad: number;
  cortes: CorteVista[];
  recorte: { inicio_s: number; fin_s: number; min_inicio_s: number | null; min_fin_s: number | null; max_fin_s: number | null } | null;
  duracion_reel_s: number | null;
  calidad: Calidad | null;
  /** Pistas de música de la marca (para enseñar el nombre de la que puso el chat). */
  pistas: PistaNombre[];
}
export interface PistaNombre {
  id: string;
  nombre: string;
}

/** GET /api/ediciones/:id, comprobado pieza a pieza; null sin id. */
export function leerDetalleEdicion(datos: unknown): DetalleEdicion | null {
  const o = objeto(datos);
  const id = texto(o?.id);
  if (!o || !id) return null;
  const editable = objeto(o.editable) ?? {};
  const cortes: CorteVista[] = [];
  for (const x of Array.isArray(o.cortes) ? o.cortes : []) {
    const c = objeto(x);
    const cid = texto(c?.id);
    const a = numero(c?.desde_clip);
    const b = numero(c?.hasta_clip);
    if (!c || !cid || a === null || b === null) continue;
    cortes.push({ id: cid, desde_clip: a, hasta_clip: b, desde_reel: numero(c.desde_reel), hasta_reel: numero(c.hasta_reel) });
  }
  const r = objeto(o.recorte);
  const ri = numero(r?.inicio_s);
  const rf = numero(r?.fin_s);
  const pistas: PistaNombre[] = [];
  for (const x of Array.isArray(o.pistas) ? o.pistas : []) {
    const p = objeto(x);
    const pid = texto(p?.id);
    const nombre = texto(p?.nombre);
    if (pid && nombre) pistas.push({ id: pid, nombre });
  }
  return {
    pistas,
    id,
    numero: numero(o.numero),
    clip_id: texto(o.clip_id),
    estado: texto(o.estado) ?? "",
    editable,
    velocidad: numero(editable.velocidad) ?? 1,
    cortes,
    recorte: r && ri !== null && rf !== null ? { inicio_s: ri, fin_s: rf, min_inicio_s: numero(r.min_inicio_s), min_fin_s: numero(r.min_fin_s), max_fin_s: numero(r.max_fin_s) } : null,
    duracion_reel_s: numero(o.duracion_reel_s),
    calidad: leerCalidad(o.calidad),
  };
}

/** «11,8» en español, «11.8» en inglés; sin decimales de más. */
export function numeroCorto(x: number, idioma: IdiomaInterfaz): string {
  const s = String(Math.round(x * 100) / 100);
  return idioma === "es" ? s.replace(".", ",") : s;
}

/** Valores de las claves de F11 que tienen nombre en la pantalla (estilos, animaciones, transiciones, «propios»). */
const VALORES_CON_NOMBRE = new Set(["caption", "box", "plain", "pop", "rise", "type", "none", "zoom_blur", "flash", "whip", "glitch", "shake", "propios"]);

const OBJETOS_3D_EN: Record<string, string> = {
  carpeta: "folder", monedas: "coins", trofeo: "trophy", cohete: "rocket", bombilla: "light bulb", check: "check mark", cruz: "cross",
  regalo: "gift", corazon: "heart", rayo: "lightning bolt", reloj: "clock", maletin: "briefcase", estrella: "star", flecha: "arrow",
  candado: "padlock", megafono: "megaphone", diana: "target", casa: "house",
};

/** F11: el valor de una clave de réplica en palabras (null = fuera, true/false = sí/no, px, s, ×). */
function valorReplica(clave: string, v: ValorPoner, idioma: IdiomaInterfaz): string {
  const t = (k: string) => traducir(idioma, `v2.cambio.v.${k}` as ClaveTexto);
  const uno = (x: unknown) => (typeof x === "string" && VALORES_CON_NOMBRE.has(x) ? t(x) : String(x));
  if (v === null) return t(/^captions\.(color|letra)|^rotulo\.letra$/.test(clave) ? "del_estilo" : "null");
  // Objeto 3D del gancho: el nombre en el idioma de la interfaz (en español, tal cual).
  if (clave === "hook.objeto" && typeof v === "string") return idioma === "en" ? (OBJETOS_3D_EN[v] ?? v) : v;
  if (typeof v === "boolean") return t(v ? "si" : "no");
  if (Array.isArray(v)) return v.map(uno).join(", ");
  if (typeof v === "number") {
    if (clave === "hook.dur") return `${numeroCorto(v, idioma)} s`;
    if (clave === "presenter.auto.zoom") return `${numeroCorto(v, idioma)}×`;
    if (clave === "presenter.alejar") return `${Math.round(v * 100)}${idioma === "en" ? "%" : " %"}`;
    if (["look.caption.size", "look.caption.y", "presenter.face_y"].includes(clave)) return `${numeroCorto(v, idioma)} px`;
    return numeroCorto(v, idioma);
  }
  return uno(v);
}

/** Cómo se enseña un cambio en la lista de cada edición: la clave del texto (qué) y el valor nuevo. */
export function describirCambio(c: Cambio, idioma: IdiomaInterfaz, pistas: readonly PistaNombre[] = []): { clave: ClaveTexto; valor: string } {
  const n = (x: number) => numeroCorto(x, idioma);
  switch (c.op) {
    case "poner":
      if (!(CLAVES_PONER as readonly string[]).includes(c.clave)) break;
      if (c.clave === "velocidad" && typeof c.valor === "number") return { clave: "v2.cambio.velocidad", valor: `${n(c.valor)}×` };
      if (c.clave === "cta.desde_el_final" && typeof c.valor === "number") return { clave: "v2.cambio.cta.desde_el_final", valor: `${n(c.valor)} s` };
      if ((CLAVES_REPLICA as readonly string[]).includes(c.clave)) return { clave: `v2.cambio.${c.clave}` as ClaveTexto, valor: valorReplica(c.clave, c.valor, idioma) };
      if (c.clave === "musica.pista") {
        const nombre = pistas.find((p) => p.id === c.valor)?.nombre;
        const valor = c.valor === null ? traducir(idioma, "v2.cambio.v.null") : nombre ? (idioma === "en" ? `“${nombre}”` : `«${nombre}»`) : traducir(idioma, "v2.cambio.v.puesta");
        return { clave: "v2.cambio.musica.pista", valor };
      }
      if (c.clave === "musica.volumen") return { clave: "v2.cambio.musica.volumen", valor: idioma === "en" ? `${c.valor}%` : `${c.valor} %` };
      return { clave: `v2.cambio.${c.clave}` as ClaveTexto, valor: String(c.valor) };
    case "anadir":
    case "quitar":
      if (!(CLAVES_LISTA as readonly string[]).includes(c.clave)) break;
      return { clave: `v2.cambio.${c.op}.${c.clave}` as ClaveTexto, valor: c.valores.join(", ") };
    case "quitar_tramo":
      return { clave: "v2.cambio.quitar_tramo", valor: `${n(c.desde_s)} s → ${n(c.hasta_s)} s` };
    case "recuperar_tramo":
      return { clave: "v2.cambio.recuperar_tramo", valor: "" };
    case "cambiar_apoyo":
      return { clave: c.stock ? "v2.cambio.cambiar_apoyo_stock" : "v2.cambio.cambiar_apoyo", valor: "" };
    case "anadir_apoyo":
      return { clave: c.stock ? "v2.cambio.anadir_apoyo_stock" : "v2.cambio.anadir_apoyo", valor: `${n(c.t_s)} s` };
    case "quitar_apoyo":
      return { clave: "v2.cambio.quitar_apoyo", valor: "" };
    case "anadir_objeto":
      return { clave: "v2.cambio.anadir_objeto", valor: `${idioma === "en" ? (OBJETOS_3D_EN[c.objeto] ?? c.objeto) : c.objeto} · ${n(c.t_s)} s` };
    case "anadir_imagen":
      return { clave: "v2.cambio.anadir_imagen", valor: `${n(c.t_s)} s` };
    case "quitar_grafico":
      return { clave: "v2.cambio.quitar_grafico", valor: "" };
    case "recorte":
      return { clave: "v2.cambio.recorte", valor: `${minutosSegundos(c.inicio_s)} → ${minutosSegundos(c.fin_s)}` };
    case "poner_par":
      return { clave: "v2.cambio.otro", valor: `${c.clave}: ${c.de} → ${c.a}` };
    case "quitar_par":
      return { clave: "v2.cambio.otro", valor: `${c.clave}: ${c.de}` };
  }
  const otro = c as { clave?: unknown; valor?: unknown; valores?: unknown };
  const valor = Array.isArray(otro.valores) ? otro.valores.join(", ") : String(otro.valor ?? "");
  return { clave: "v2.cambio.otro", valor: `${String(otro.clave ?? c.op)}: ${valor}` };
}
