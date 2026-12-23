// Versiones v2 F6 (diseño docs/superpowers/specs/2026-12-13-versiones-chat-design.md §4–§6 y §9): leer una edición tal como
// la ve el estudio (lo editable, cortes, recorte, palabras en el reloj del Reel) y aplicarle una lista de cambios, creando
// la edición hija y encolando su render. Lo usan GET /api/ediciones/:id, POST /api/ediciones/:id/cambios (sin Claude) y
// POST /api/ediciones/:id/chat (con Claude). Aparte de lib/ediciones.ts para no cerrar un ciclo de imports
// (pipeline → ediciones → trabajos → pipeline).
//
// Estado de cada edición en disco (carpeta ediciones/<id>/, relativa a datos):
// - spec.json y transcripcion.json (la del clip BASE, en su reloj), como los deja POST /api/clips/:id/editar.
// - estado.json { cortes, recorte, velocidad, base?, sin_enfasis?, spec_propio? }: lo escriben las ediciones hijas; las de
//   «editar» con spec propio (CLI --spec) lo escriben solo con { spec_propio: true }, que pasa a sus hijas. Una edición
//   sin él (las demás de «editar» y las de antes de la 0012) vale: sin cortes, el recorte del clip original y la
//   velocidad de su trabajo (o la de reelkit).
// - Clip BASE: el vídeo sobre el que se renderiza y en cuyo reloj van los cortes y la transcripción. Es el clip original
//   salvo tras ampliar el clip (F10): entonces `base` { inicio_s, fin_s, video } (tramo del bruto y vídeo relativo a datos,
//   ediciones/<id>/clip.mp4), que sus hijas heredan tal cual.
// - El montaje (segments.json) lo deja reelkit en trabajos/<trabajo>/salida/proyecto/segments.json (motores/reelkit/ejecutar.py).
//   Sin él no se puede pasar del reloj del Reel al del clip: la edición no admite cambios (409 sin_segmentos).
//
// Decisiones (no fijadas en el diseño):
// - El render de una hija usa SIEMPRE el vídeo del clip base: los cortes van en su reloj. Una edición base que se
//   montó sobre un clip ya editado (dominio.clip_id distinto del original) tiene otro reloj: no admite cambios (409).
// - Recorte dentro del clip base → cortes al principio y al final (opciones.cortes), y estado.json guarda el recorte.
// - Recorte que se sale del clip base (F10, dentro de ±10 s del ORIGINAL) → el trabajo de reelkit lleva `recortar`: corta
//   ese tramo del bruto (motor recortar, opciones.tramo) y renderiza sobre él, en un solo trabajo. La hija toma el tramo
//   como clip base: su transcripción y sus cortes pasan a su reloj (los cortes que quedan fuera se pierden).
// - Las capturas (captura_*) del trabajo de la edición base pasan a la hija: el spec es el mismo y las necesita.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type Database from "better-sqlite3";
import { ErrorApiLocal, ok } from "./api";
import { carpetaDatos } from "./base";
import { medirDuracionImagen, rutaEnDatos } from "./brutos";
import { colaDeLaApp, edicionEnCurso } from "./trabajos";
import { crearEdicion, estadoReal, obtenerEdicion, palabrasDelClip, type Edicion, type EstadoEdicion, type OrigenEdicion, type PalabraBruto } from "./ediciones";
import { aplicarCambios, idDeApoyo, DUR_APOYO, type Corte, type EstadoEdicion as EstadoCambios, type ErrorCambio, type Recorte } from "./edicion-cambios";
import { duracionReel, palabrasEnReloj, relojClipAReelPegado, relojReelAClip, type PalabraReel, type Segmentos } from "./reloj-edicion";
import { validarSpecEdicion } from "./spec-edicion";
import { CLAVES_PROPIAS, leerPropio } from "./replica";
import { aplicarBranding, brandingDeLaMarca } from "./branding";
import { listarPistas, obtenerPista } from "./musica";
import { finDelGanchoEnClip } from "./graficos";
import { brutosPropios, rutaDeStock } from "./broll";
import { huecosDeApoyo, sinSitio, sitioDelReel } from "./apoyo-sitio";
import { choquesDeGraficos, conIdsDeGraficos, graficosEnReel, textoDeGrafico, type LimitesGraficos } from "./graficos-edicion";
import { imagenesDisponibles, type ImagenDisponible } from "./imagenes-edicion";
import { nuevoId } from "./ulid";
import { rutaLogoDeLaMarca } from "./marca";
import { registrarActividad } from "./registro";
import type { Quien } from "@/contratos/tipos";
import type { PasoRecortar } from "./pipeline";

export const VELOCIDAD_POR_DEFECTO = 1.08;
/** reelkit/ejecutar.py MARGEN_FINAL: segundos entre el último tiempo del cierre y el final de la voz. */
const MARGEN_FINAL_MOTOR = 1.4;
export const MARGEN_RECORTE_S = 10;
export const MOTIVO_SIN_BRUTO = "El vídeo original se borró: solo puedes cortar dentro del clip.";
export const MOTIVO_SIN_BRUTO_EN = "The original video was deleted: you can only trim inside the clip.";
const EPS = 1e-6;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

interface ClipOrigen {
  id: string;
  bruto_id: string;
  inicio_s: number;
  fin_s: number;
  ruta: string | null;
}

/** El clip sobre el que se renderiza (reloj de cortes y transcripción): el original o, tras ampliar (F10), el tramo nuevo. */
export interface ClipBase {
  inicio_s: number;
  fin_s: number;
  /** Relativa a datos. */
  ruta: string | null;
  /** true si viene de estado.json (un clip ampliado): las hijas lo heredan. */
  ampliado: boolean;
}

/** Todo lo que hace falta de una edición para enseñarla en el estudio y para aplicarle cambios. */
export interface EdicionCargada {
  edicion: Edicion;
  /** Estado real (estadoReal con el de su trabajo). */
  estado: EstadoEdicion;
  clipOrigen: ClipOrigen;
  clipBase: ClipBase;
  duracionBruto: number | null;
  /** Vídeo y transcripción del bruto (relativas a datos), para ampliar el clip. */
  brutoRuta: string | null;
  brutoTranscripcion: string | null;
  /** Ruta absoluta de la carpeta de la edición (dentro de datos). */
  carpeta: string | null;
  spec: Record<string, unknown> | null;
  /** Transcripción del clip base en su reloj. */
  palabrasClip: PalabraBruto[];
  cortes: Corte[];
  recorte: Recorte;
  velocidad: number;
  /** segments.json del render de esta edición; null si no está (aún no terminó, se limpió, o es de antes). */
  segmentos: Segmentos | null;
  /** El render se hizo sobre el vídeo del clip original (mismo reloj que los cortes). */
  mismoReloj: boolean;
  /** Entradas captura_* del trabajo de esta edición (las necesita el mismo spec en la hija). */
  capturas: Record<string, string>;
  /** captions.highlight y captions.green del spec con el que renderizó el motor (proyecto/spec.json), o null si no está.
   *  Con las dos listas vacías en el spec, el motor las rellena solo (reelkit Q2, enfasis_auto). */
  enfasisMotor: { highlight: string[]; green: string[] } | null;
  /** estado.json `sin_enfasis`: la persona quitó todas las resaltadas; el motor no debe volver a elegirlas solo. */
  sinEnfasis: boolean;
  /** estado.json `spec_propio`: viene de un spec propio (CLI --spec); sus hijas no cambian su brand. */
  specPropio: boolean;
  /** Pistas de música de la marca (no borradas): el chat elige entre ellas (musica.pista). */
  pistas: { id: string; nombre: string; duracion_s: number }[];
  /** Vídeos propios de la persona del clip, de los que puede salir un plano de apoyo (cambiar_apoyo). */
  brutosPropios: { id: string; ruta: string; duracion: number }[];
  /** Imágenes que se pueden poner encima (anadir_imagen): fotos y logo de la marca y capturas de las páginas del clip. */
  imagenes: ImagenDisponible[];
  /** Segundo del clip en que el motor puso el cierre de esta edición (cta.t del spec con el que renderizó), o null. */
  cierreMotor: number | null;
}

const textos = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * Resaltado automático (reelkit Q2): si el spec deja captions.highlight y captions.green vacías, el motor elige las
 * palabras. Este es el spec con las que eligió (si se saben), para enseñarlas y para que añadir o quitar parta de
 * ellas: con una sola lista llena el motor ya no rellena ninguna, así que se fijan las dos. Si no, el spec tal cual.
 */
export function specConEnfasis(spec: Record<string, unknown> | null, enfasis: EdicionCargada["enfasisMotor"]): Record<string, unknown> | null {
  if (!spec || !enfasis || (!enfasis.highlight.length && !enfasis.green.length)) return spec;
  const cap = objeto(spec.captions) ? spec.captions : {};
  if (textos(cap.highlight).length || textos(cap.green).length) return spec;
  return { ...spec, captions: { ...cap, highlight: [...enfasis.highlight], green: [...enfasis.green] } };
}

function leerJsonSeguro(ruta: string | null): unknown {
  if (!ruta) return undefined;
  try {
    return JSON.parse(fs.readFileSync(ruta, "utf8"));
  } catch {
    return undefined;
  }
}

function leerSegmentos(v: unknown): Segmentos | null {
  if (!objeto(v) || !numero(v.speed) || v.speed <= 0 || !Array.isArray(v.segments) || !v.segments.length) return null;
  const segs: [number, number][] = [];
  for (const s of v.segments) {
    if (!Array.isArray(s) || s.length !== 2 || !numero(s[0]) || !numero(s[1]) || s[1] < s[0]) return null;
    segs.push([s[0], s[1]]);
  }
  return { speed: v.speed, segments: segs };
}

function leerPalabras(v: unknown): PalabraBruto[] | null {
  const p = objeto(v) ? v.palabras : undefined;
  if (!Array.isArray(p)) return null;
  return p.filter((w): w is PalabraBruto => objeto(w) && typeof w.texto === "string" && numero(w.inicio) && numero(w.fin));
}

/** `base` de estado.json (clip ampliado, F10): { inicio_s, fin_s, video } con fin > inicio y el vídeo relativo a datos. */
function leerBase(v: unknown): ClipBase | null {
  if (!objeto(v) || !numero(v.inicio_s) || !numero(v.fin_s) || v.fin_s <= v.inicio_s || typeof v.video !== "string" || !v.video) return null;
  return { inicio_s: v.inicio_s, fin_s: v.fin_s, ruta: v.video, ampliado: true };
}

function leerCortes(v: unknown): Corte[] | null {
  if (!Array.isArray(v)) return null;
  const r: Corte[] = [];
  for (const c of v) {
    if (!objeto(c) || typeof c.id !== "string" || !numero(c.desde_clip) || !numero(c.hasta_clip)) return null;
    r.push({ id: c.id, desde_clip: c.desde_clip, hasta_clip: c.hasta_clip });
  }
  return r;
}

/** La edición de la marca con todo lo que hay en disco, o null si no existe (o es de otra marca, o su clip original no está). */
export function cargarEdicion(db: Database.Database, marca_id: string, id: string): EdicionCargada | null {
  const edicion = obtenerEdicion(db, marca_id, id);
  if (!edicion) return null;
  // El clip original se lee aunque esté borrado (una pasada nueva de «recortar» puede haberlo borrado): su vídeo sigue.
  const clipOrigen = db.prepare("SELECT id, bruto_id, inicio_s, fin_s, ruta FROM clip WHERE id = ? AND marca_id = ?").get(edicion.clip_origen_id, marca_id) as ClipOrigen | undefined;
  if (!clipOrigen) return null;
  const bruto = db.prepare("SELECT duracion_s, ruta, transcripcion_ruta, persona_id FROM bruto WHERE id = ? AND marca_id = ?").get(clipOrigen.bruto_id, marca_id) as
    | { duracion_s: number | null; ruta: string | null; transcripcion_ruta: string | null; persona_id: string }
    | undefined;
  const trabajo = edicion.trabajo_id
    ? (db.prepare("SELECT estado, entrada_json, resultado_json FROM trabajo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(edicion.trabajo_id, marca_id) as
        | { estado: string; entrada_json: string; resultado_json: string | null }
        | undefined)
    : undefined;
  const entradaLeida = deTexto(trabajo?.entrada_json);
  const entrada = objeto(entradaLeida) ? entradaLeida : {};
  const resultado = deTexto(trabajo?.resultado_json);
  const datosRes = objeto(resultado) && objeto(resultado.datos) ? resultado.datos : {};

  const carpeta = rutaEnDatos(edicion.carpeta);
  const specLeido = carpeta ? leerJsonSeguro(path.join(carpeta, "spec.json")) : undefined;
  const guardado = carpeta ? leerJsonSeguro(path.join(carpeta, "estado.json")) : undefined;
  const g = objeto(guardado) ? guardado : {};
  const clipBase = leerBase(g.base) ?? { inicio_s: clipOrigen.inicio_s, fin_s: clipOrigen.fin_s, ruta: clipOrigen.ruta, ampliado: false };
  const palabrasCarpeta = carpeta ? leerPalabras(leerJsonSeguro(path.join(carpeta, "transcripcion.json"))) : null;
  const palabrasClip = palabrasCarpeta ?? palabrasDelClip(leerPalabras(leerJsonSeguro(rutaEnDatos(bruto?.transcripcion_ruta ?? null))) ?? [], clipBase);

  const opciones = objeto(entrada.opciones) ? entrada.opciones : {};
  const velocidadTrabajo = numero(datosRes.velocidad) ? datosRes.velocidad : numero(opciones.velocidad) ? opciones.velocidad : VELOCIDAD_POR_DEFECTO;
  const recorteGuardado = objeto(g.recorte) && numero(g.recorte.inicio_s) && numero(g.recorte.fin_s) ? { inicio_s: g.recorte.inicio_s, fin_s: g.recorte.fin_s } : null;

  const dominio = objeto(entrada.dominio) ? entrada.dominio : {};
  const entradas = objeto(entrada.entradas) ? entrada.entradas : {};
  const capturas = Object.fromEntries(Object.entries(entradas).filter(([k, v]) => k.startsWith("captura_") && typeof v === "string")) as Record<string, string>;
  const segmentos = edicion.trabajo_id ? leerSegmentos(leerJsonSeguro(rutaEnDatos(`trabajos/${edicion.trabajo_id}/salida/proyecto/segments.json`))) : null;
  const specMotor = edicion.trabajo_id ? leerJsonSeguro(rutaEnDatos(`trabajos/${edicion.trabajo_id}/salida/proyecto/spec.json`)) : undefined;
  const ctaMotor = objeto(specMotor) && objeto(specMotor.cta) ? specMotor.cta : null;
  const capMotor = objeto(specMotor) && objeto(specMotor.captions) ? specMotor.captions : null;

  return {
    edicion,
    estado: estadoReal(edicion.estado, trabajo?.estado),
    clipOrigen,
    clipBase,
    duracionBruto: numero(bruto?.duracion_s) ? bruto!.duracion_s : null,
    brutoRuta: bruto?.ruta ?? null,
    brutoTranscripcion: bruto?.transcripcion_ruta ?? null,
    carpeta,
    spec: conIdsDeGraficos(objeto(specLeido) ? specLeido : null),
    palabrasClip,
    cortes: leerCortes(g.cortes) ?? [],
    recorte: recorteGuardado ?? { inicio_s: clipOrigen.inicio_s, fin_s: clipOrigen.fin_s },
    velocidad: numero(g.velocidad) ? g.velocidad : velocidadTrabajo,
    segmentos,
    mismoReloj: dominio.clip_id === clipOrigen.id,
    capturas,
    enfasisMotor: capMotor ? { highlight: textos(capMotor.highlight), green: textos(capMotor.green) } : null,
    sinEnfasis: g.sin_enfasis === true,
    specPropio: g.spec_propio === true,
    pistas: listarPistas(db, marca_id).map(({ id, nombre, duracion_s }) => ({ id, nombre, duracion_s })),
    brutosPropios: bruto ? brutosPropios(db, { marca_id, persona_id: bruto.persona_id }).flatMap((b) => (b.duracion_s ? [{ id: b.id, ruta: b.ruta, duracion: b.duracion_s }] : [])) : [],
    imagenes: imagenesDisponibles(db, marca_id, clipOrigen.id),
    cierreMotor: numero(ctaMotor?.t) ? ctaMotor.t : null,
  };
}

function deTexto(texto: string | null | undefined): unknown {
  if (!texto) return undefined;
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
}

/** Texto plano de `teaser.html` (lo arma la app: solo <b> y entidades básicas). */
export function textoDeTeaser(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

/**
 * cargarEdicion con la duración del bruto medida en su IMAGEN (F10): el recorte no puede pasar de donde acaba la imagen
 * (recortar falla si el tramo acaba después). Sin vídeo del bruto o si ffprobe no lo lee, se queda `bruto.duracion_s`.
 */
export async function cargarEdicionMedida(db: Database.Database, marca_id: string, id: string): Promise<EdicionCargada | null> {
  const e = cargarEdicion(db, marca_id, id);
  if (!e) return null;
  const video = rutaEnDatos(e.brutoRuta);
  const imagen = video ? await medirDuracionImagen(video) : null;
  if (imagen === null) return e;
  return { ...e, duracionBruto: e.duracionBruto === null ? imagen : Math.min(e.duracionBruto, imagen) };
}

/** Las claves editables del §4 con su valor actual (lo que no tiene valor sale null; las listas, vacías). */
export function editableDe(spec: Record<string, unknown> | null, velocidad: number): Record<string, unknown> {
  const cta = spec && objeto(spec.cta) ? spec.cta : {};
  const cap = spec && objeto(spec.captions) ? spec.captions : {};
  const teaser = spec && objeto(spec.teaser) ? spec.teaser : {};
  const grupo = (v: unknown): Record<string, unknown> => (objeto(v) ? v : {});
  const hook = grupo(spec?.hook);
  const trans = grupo(spec?.transitions);
  const capLook = grupo(grupo(spec?.look).caption);
  const pres = grupo(spec?.presenter);
  const auto = grupo(pres.auto);
  const audio = grupo(spec?.audio);
  const valor = (v: unknown) => (v === undefined ? null : v);
  const lista = (v: unknown) => (Array.isArray(v) ? v : []);
  return {
    "cta.keyword": valor(cta.keyword),
    "cta.label": valor(cta.label),
    "cta.dm_text": valor(cta.dm_text),
    "cta.desde_el_final": valor(cta.desde_el_final),
    "captions.max_words": valor(cap.max_words),
    "captions.highlight": lista(cap.highlight),
    "captions.green": lista(cap.green),
    "captions.join_next": lista(cap.join_next),
    "captions.no_break_after": lista(cap.no_break_after),
    "captions.break_before": lista(cap.break_before),
    "captions.fix": objeto(cap.fix) ? cap.fix : {},
    // En el spec es [[de, a], …] (reelkit); fuera sale como pares { de, a }, la forma de poner_par / quitar_par (contrato regla 54).
    "captions.replace": lista(cap.replace)
      .filter((p): p is [unknown, unknown] => Array.isArray(p) && p.length === 2)
      .map(([de, a]) => ({ de, a })),
    "teaser.texto": typeof teaser.html === "string" ? textoDeTeaser(teaser.html) : null,
    velocidad,
    // F11: claves de réplica (null = el motor pone su valor por defecto). presenter.face_y es la y de presenter.face.
    "hook.words": valor(hook.words),
    "hook.dur": valor(hook.dur),
    "hook.style": valor(hook.style),
    "hook.objeto": valor(hook.objeto),
    "transitions.intro": valor(trans.intro),
    "transitions.kinds": valor(trans.kinds),
    "transitions.every": valor(trans.every),
    "look.caption.size": valor(capLook.size),
    "look.caption.y": valor(capLook.y),
    "look.caption.anim": valor(capLook.anim),
    "presenter.face_y": Array.isArray(pres.face) ? valor(pres.face[1]) : null,
    "presenter.auto.zoom": valor(auto.zoom),
    "presenter.auto.every": valor(auto.every),
    "audio.sfx": valor(audio.sfx),
    "audio.whoosh": valor(audio.whoosh),
    "audio.pop": valor(audio.pop),
    "audio.impact": valor(audio.impact),
    "audio.riser": valor(audio.riser),
    // 22-dic: título fijo que escribió la persona (null = el gancho de la voz) y logo del cierre.
    "rotulo.texto": valor(grupo(spec?.rotulo).propio),
    "cta.logo": cta.logo !== false,
    // 23-dic: color, letra y alejar propios de la edición (null = los del estilo o la marca, a pantalla completa).
    ...Object.fromEntries(CLAVES_PROPIAS.map((k) => [k, valor(leerPropio(spec ?? {}, k))])),
    // Música de la marca: la pista (id) y el volumen en % (bed × 100).
    "musica.pista": objeto(spec?.music) && typeof spec.music.pista === "string" ? spec.music.pista : null,
    "musica.volumen": objeto(spec?.music) && numero(spec.music.bed) ? Math.round(spec.music.bed * 100) : null,
  };
}

/** Límites del recorte (§4): ±10 s del clip original, dentro del bruto. `min_fin_s`: hasta dónde se puede adelantar el fin
 *  (lo usa «Déjalo en 40 s», que recorta por el final). */
export function limitesRecorte(e: EdicionCargada): { min_inicio_s: number; min_fin_s: number; max_fin_s: number } {
  const o = e.clipOrigen;
  return {
    min_inicio_s: r3(Math.max(0, o.inicio_s - MARGEN_RECORTE_S)),
    min_fin_s: r3(Math.max(0, o.fin_s - MARGEN_RECORTE_S)),
    max_fin_s: r3(e.duracionBruto !== null ? Math.min(e.duracionBruto, o.fin_s + MARGEN_RECORTE_S) : o.fin_s + MARGEN_RECORTE_S),
  };
}

export interface CorteVisto {
  id: string;
  desde_clip: number;
  hasta_clip: number;
  desde_reel: number | null;
  hasta_reel: number | null;
}

/** Los cortes en los dos relojes: en el Reel, el punto donde quedó el trozo quitado (null sin montaje). */
export function cortesVistos(e: EdicionCargada): CorteVisto[] {
  return e.cortes.map((c) => ({
    ...c,
    desde_reel: e.segmentos ? relojClipAReelPegado(e.segmentos, c.desde_clip).t : null,
    hasta_reel: e.segmentos ? relojClipAReelPegado(e.segmentos, c.hasta_clip).t : null,
  }));
}

export interface ApoyoVisto {
  id: string;
  desde_reel: number;
  hasta_reel: number;
  /** Lo que dice la persona mientras se ve. */
  dice: string;
}

/** Los planos de apoyo (`broll_clip`) en el reloj del Reel, con lo que se dice encima. */
export function apoyosVistos(e: EdicionCargada): ApoyoVisto[] {
  const { segmentos: s, spec } = e;
  if (!s || !Array.isArray(spec?.broll_clip)) return [];
  const palabras = palabrasDelReel(e);
  return (spec.broll_clip as unknown[]).flatMap((p) => {
    const id = idDeApoyo(p);
    if (!id || !objeto(p) || !numero(p.t)) return [];
    const desde = r3(relojClipAReelPegado(s, p.t).t);
    const hasta = r3(desde + (numero(p.dur) ? p.dur : DUR_APOYO));
    return [{ id, desde_reel: desde, hasta_reel: hasta, dice: palabras.filter((w) => w.fin > desde && w.t < hasta).map((w) => w.w).join(" ") }];
  });
}

/** Dónde cabe un vídeo de apoyo nuevo en la edición, en segundos del Reel. */
export function huecosLibres(e: EdicionCargada): [number, number][] {
  return e.spec && e.segmentos ? huecosDeApoyo(e.spec, sitioDelReel(e.spec, e.palabrasClip, e.segmentos)) : [];
}

export interface GraficoVisto {
  id: string;
  desde_reel: number;
  hasta_reel: number;
  tipo: string;
  texto: string;
  /** Lo que dice la persona mientras se ve. */
  dice: string;
}

/** Los gráficos (`graficos_clip`) que se ven, en el reloj del Reel, con lo que se dice a la vez. */
export function graficosVistos(e: EdicionCargada): GraficoVisto[] {
  const { segmentos: s, spec } = e;
  if (!s || !spec) return [];
  const palabras = palabrasDelReel(e);
  return graficosEnReel(spec.graficos_clip, (t) => relojClipAReelPegado(s, t).t, limitesDeGraficos(spec, e.palabrasClip, s, e.cierreMotor)).map((x) => ({
    id: x.id,
    desde_reel: r3(x.a),
    hasta_reel: r3(x.z),
    tipo: String(x.g.tipo),
    texto: textoDeGrafico(x.g),
    dice: palabras.filter((w) => w.fin > x.a && w.t < x.z).map((w) => w.w).join(" "),
  }));
}

/**
 * Entre qué segundos del Reel puede ir un gráfico, contando como el motor (build.py y estilo.fin_del_gancho). `cierreMotor`:
 * el segundo del clip en que ya puso el cierre, si nada lo ha movido; si no, se calcula.
 */
function limitesDeGraficos(spec: Record<string, unknown>, palabras: readonly PalabraBruto[], montaje: Segmentos, cierreMotor: number | null): LimitesGraficos {
  const total = duracionReel(montaje);
  const cta = objeto(spec.cta) && spec.cta.activo !== false ? spec.cta : null;
  const suenan = palabrasEnReloj(montaje, palabras);
  const cierre = cta ? relojClipAReelPegado(montaje, cierreMotor ?? cierreDelMotor(cta, suenan.map((p) => palabras[p.i]), montaje.segments.at(-1)?.[1] ?? 0)).t : total - (spec.loop === false ? 0 : 0.2);
  const hook = objeto(spec.hook) ? spec.hook : null;
  let gancho: number | null = null;
  if (hook && suenan.length) {
    const t0 = Math.max(0.05, suenan[0].t);
    const fin = Math.min(t0 + (numero(hook.dur) ? Math.min(4, Math.max(0.8, hook.dur)) : 2), cierre - 0.3);
    // Con el rótulo a la vista no sale el gancho (es el mismo texto).
    const rotulo = objeto(spec.rotulo) ? (numero(spec.rotulo.desde_s) ? spec.rotulo.desde_s : 0) : spec.formato === "texto_musica" ? 0 : Infinity;
    if (rotulo >= fin && fin > t0 + 0.3) gancho = r3(fin);
  }
  return { gancho, cierre, hayCierre: cta !== null };
}

const COMENTA = /^(comenta|comentad|comenten|comentá|coméntame|comentame|comentadme|coméntanos|comentanos)$/;

/** Segundo del clip en que el motor pondrá el cierre (cierre_sincronizado y cierre_al_final de reelkit/ejecutar.py). */
function cierreDelMotor(cta: Record<string, unknown>, suenan: readonly PalabraBruto[], finVoz: number): number {
  const t0 = numero(cta.t) ? cta.t : 0;
  const resto = Math.max(0, ...(["box_at", "type_at", "punch_at", "dm_at"] as const).map((k) => cta[k]).filter(numero).map((v) => v - t0));
  const tope = finVoz - MARGEN_FINAL_MOTOR - resto;
  if (!numero(cta.desde_el_final)) return Math.min(t0, tope);
  const dicha = suenan.filter((p) => p.inicio >= 0.6 * finVoz && COMENTA.test(p.texto.toLowerCase().replace(/[^\p{L}]/gu, ""))).at(-1);
  const alDecirlo = dicha ? Math.min(dicha.inicio - 0.3, tope) : -1;
  return alDecirlo >= 0.5 * finVoz && alDecirlo > 0 ? alDecirlo : Math.max(0.5, finVoz - cta.desde_el_final);
}

export function palabrasDelReel(e: EdicionCargada): PalabraReel[] {
  return e.segmentos ? palabrasEnReloj(e.segmentos, e.palabrasClip) : [];
}

/** Lo que devuelve GET /api/ediciones/:id. Nunca rutas del disco. */
export function vistaDeEdicion(e: EdicionCargada): Record<string, unknown> {
  let calidad: unknown = null;
  try {
    calidad = e.edicion.calidad_json ? JSON.parse(e.edicion.calidad_json) : null;
  } catch {
    calidad = null;
  }
  const clip = e.estado === "hecha" ? e.edicion.clip_id : null;
  return {
    id: e.edicion.id,
    numero: e.edicion.numero,
    clip_origen_id: e.edicion.clip_origen_id,
    clip_id: e.edicion.clip_id,
    estado: e.estado,
    editable: editableDe(specConEnfasis(e.spec, e.enfasisMotor), e.velocidad),
    pistas: e.pistas,
    graficos: graficosVistos(e),
    imagenes: e.imagenes,
    cortes: cortesVistos(e),
    recorte: { ...e.recorte, ...limitesRecorte(e) },
    duracion_reel_s: e.segmentos ? r3(duracionReel(e.segmentos)) : null,
    palabras: palabrasDelReel(e),
    calidad,
    video: clip ? `/api/clips/${clip}/video` : null,
    poster: clip ? `/api/clips/${clip}/poster` : null,
  };
}

/** ¿El estilo de la edición tiene escenas? Mira el spec.json del estilo; sin estilo, el de la propia edición. */
function estiloTieneEscenas(db: Database.Database, marca_id: string, e: EdicionCargada): boolean {
  const conEscenas = (s: unknown) => objeto(s) && Array.isArray(s.scenes) && s.scenes.length > 0;
  if (e.edicion.estilo_id) {
    const f = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ?").get(e.edicion.estilo_id, marca_id) as { carpeta: string | null } | undefined;
    const spec = leerJsonSeguro(rutaEnDatos(f?.carpeta ? `${f.carpeta}/spec.json` : null));
    if (spec !== undefined) return conEscenas(spec);
  }
  return conEscenas(e.spec);
}

/** El brand del spec.json del estilo de la edición: undefined si no se sabe (sin estilo o sin su spec), null si no trae. */
function brandDelEstilo(db: Database.Database, marca_id: string, e: EdicionCargada): Record<string, unknown> | null | undefined {
  if (!e.edicion.estilo_id) return undefined;
  const f = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ?").get(e.edicion.estilo_id, marca_id) as { carpeta: string | null } | undefined;
  const spec = leerJsonSeguro(rutaEnDatos(f?.carpeta ? `${f.carpeta}/spec.json` : null));
  if (spec === undefined) return undefined;
  return objeto(spec) && objeto(spec.brand) ? spec.brand : null;
}

/**
 * Revisión del 14-dic (F11): el motor quita los gráficos (`graficos_clip`) y los planos de B-roll (`broll_clip`) que empiezan
 * antes de que acabe el gancho. Si el chat alarga el gancho, lo que quedaría tapado se aparta: el último que cae dentro
 * pasa a justo después (fin del gancho + 0,3 s, la misma cuenta que usan la app al elegirlos y el motor) y los demás se
 * quitan; si el movido pisaría al siguiente, también se quita. Tiempos en el reloj del clip. Función pura.
 */
export function apartarDelGancho(
  spec: Record<string, unknown>,
  palabras: readonly { texto: string; inicio: number; fin: number }[],
  montaje: Segmentos | null = null,
  velocidad = VELOCIDAD_POR_DEFECTO,
): Record<string, unknown> {
  const hook = objeto(spec.hook) ? spec.hook : null;
  if (!hook || !palabras.length) return spec;
  const g = relojDelGancho(palabras, numero(hook.dur) ? hook.dur : 2, montaje, velocidad);
  if (!g) return spec;
  // Todo en el reloj del Reel, como el motor: `dur` son segundos de Reel; `t` se guarda en el del clip.
  const { fin, m, aClip } = g;
  // Tope del cierre, como el motor: un gráfico no empieza después de t_cta − 0,2 − 1,2 y se acorta hasta t_cta − 0,2; un
  // B-roll no acaba después de t_cta − 0,2. Sin montaje (F10), la voz acaba con la última palabra del tramo.
  const tCta = montaje?.segments.length
    ? inicioDelCierre(spec, montaje.segments[montaje.segments.length - 1][1], (t) => relojClipAReelPegado(montaje, t).t)
    : inicioDelCierre(spec, Math.max(...palabras.map((p) => p.fin)), (t) => t);
  // Duraciones como el motor: gráficos 1,2–5 s (3 si falta), B-roll 0,8–4 s (1,5 si falta).
  const LIMITES = { graficos_clip: [1.2, 5, 3], broll_clip: [0.8, 4, 1.5] } as const;
  const durDe = (x: Record<string, unknown>, clave: keyof typeof LIMITES) => {
    const [min, max, def] = LIMITES[clave];
    return numero(x.dur) ? Math.min(max, Math.max(min, x.dur)) : def;
  };
  const leer = (clave: string) =>
    Array.isArray(spec[clave]) ? (spec[clave] as unknown[]).filter((x): x is Record<string, unknown> => objeto(x) && numero(x.t)) : null;
  const tapado = (x: Record<string, unknown>) => m(x.t as number) < fin - EPS;
  const masTarde = (xs: Record<string, unknown>[]) => xs.reduce<Record<string, unknown> | null>((a, b) => (!a || (b.t as number) > (a.t as number) ? b : a), null);
  let r = spec;
  // Mueve el más tardío de los tapados a `desdeReel`; si no cabe (pisa al siguiente o `libre` dice que no), se quita.
  const apartar = (clave: "graficos_clip" | "broll_clip", items: Record<string, unknown>[], desdeReel: number, libre: (st: number, z: number) => boolean) => {
    const ultimo = masTarde(items.filter(tapado));
    if (!ultimo) return null;
    const fuera = items.filter((x) => !tapado(x)).sort((a, b) => (a.t as number) - (b.t as number));
    // A milésimas, sin quedar antes del límite en el Reel (redondear hacia abajo haría que el motor lo quitara).
    let t = r3(Math.max(1, aClip(desdeReel)));
    if (m(t) < desdeReel - EPS) t = r3(t + 0.001);
    const movido: Record<string, unknown> = { ...ultimo, t };
    const st = m(movido.t as number);
    let z = st + durDe(movido, clave);
    const siguiente = fuera.length ? m(fuera[0].t as number) : Infinity;
    // Los gráficos, el motor los acorta hasta el siguiente si les quedan 1,2 s (graficos.py); el B-roll que pisa, lo quita.
    const minimo = clave === "graficos_clip" ? st + LIMITES.graficos_clip[0] : z;
    if (clave === "graficos_clip") z = Math.min(z, siguiente - 0.3, tCta - 0.2);
    const cabe = siguiente >= minimo + 0.3 - EPS && minimo <= tCta - 0.2 + EPS && libre(st, z);
    r = { ...r, [clave]: cabe ? [movido, ...fuera] : fuera };
    return cabe ? { movido, st, z } : null;
  };
  const graficos = leer("graficos_clip");
  const broll = leer("broll_clip");
  let lleno: number | null = null;
  if (graficos) {
    // Un gráfico a pantalla completa (lista o golpe) no va encima de un B-roll que ya se veía: el motor quitaría el B-roll.
    const visibles = (broll ?? []).filter((x) => !tapado(x)).map((x) => [m(x.t as number), m(x.t as number) + durDe(x, "broll_clip")] as const);
    const tipo = masTarde(graficos.filter(tapado))?.tipo;
    const esLleno = tipo === "lista" || tipo === "golpe";
    const hecho = apartar("graficos_clip", graficos, fin + 0.3, (st, z) => !esLleno || !visibles.some(([a, b]) => a < z && st < b));
    if (hecho && esLleno) lleno = hecho.z;
  }
  if (broll) apartar("broll_clip", broll, Math.max(fin + 0.3, lleno === null ? -Infinity : lleno + 0.3), () => true);
  return r;
}

/**
 * Inicio del cierre (`cta`) en el reloj del Reel, contado como el motor (reelkit/ejecutar.py), por arriba: con
 * `cta.desde_el_final`, el fin de la voz (`finVoz`, reloj del clip) menos esos segundos, o lo más tarde que lo pondría
 * «comenta» (Q5: fin de la voz − 1,4 − lo que dura el cierre), lo que sea mayor; si no, `cta.t`. `m` lo pasa al reloj del
 * Reel. Sin cierre, Infinity. Con montaje, `finVoz` es el fin de su último tramo; sin él (F10), el de la última palabra
 * del tramo y `m` la identidad: se restan segundos de Reel a segundos de clip, lo que también queda por arriba.
 * Por arriba porque quedarse corto quitaría algo que sí se vería; pasarse deja lo que el motor ya quitaba.
 */
function inicioDelCierre(spec: Record<string, unknown>, finVoz: number, m: (t: number) => number): number {
  const cta = objeto(spec.cta) ? spec.cta : null;
  if (!cta || cta.activo === false || !Number.isFinite(finVoz)) return Infinity;
  const t0 = numero(cta.t) ? cta.t : 0;
  const resto = Math.max(0, ...(["box_at", "type_at", "punch_at", "dm_at"] as const).map((k) => cta[k]).filter(numero).map((v) => v - t0));
  let t: number | null = null;
  if (numero(cta.desde_el_final)) t = Math.max(0.5, finVoz - cta.desde_el_final, finVoz - MARGEN_FINAL_MOTOR - resto);
  else if (numero(cta.t)) t = cta.t;
  return t === null ? Infinity : m(t);
}

/** Palabras del bruto (su transcripción; si no está, las del clip base pasadas al reloj del bruto) dentro del tramo, en el reloj del bruto. */
function palabrasDelBrutoEnTramo(e: EdicionCargada, tramo: { inicio_s: number; fin_s: number }): PalabraBruto[] {
  const delBruto =
    leerPalabras(leerJsonSeguro(rutaEnDatos(e.brutoTranscripcion))) ??
    e.palabrasClip.map((p) => ({ ...p, inicio: r3(p.inicio + e.clipBase.inicio_s), fin: r3(p.fin + e.clipBase.inicio_s) }));
  return delBruto.filter((p) => p.inicio >= tramo.inicio_s && p.fin <= tramo.fin_s);
}

/** F10: las palabras del tramo nuevo en el reloj del clip base (pueden ser negativas si el tramo empieza antes). */
function palabrasDelTramo(e: EdicionCargada, tramo: { inicio_s: number; fin_s: number }): PalabraBruto[] {
  return palabrasDelBrutoEnTramo(e, tramo).map((p) => ({ ...p, inicio: r3(p.inicio - e.clipBase.inicio_s), fin: r3(p.fin - e.clipBase.inicio_s) }));
}

/**
 * Fin del gancho en el reloj del Reel y el paso entre relojes. Con el montaje, como el motor (estilo.fin_del_gancho):
 * empieza con la primera palabra que suena (mín. 0,05 s) y dura `dur` segundos de Reel; si no suena nada, no hay gancho.
 * Sin montaje (F10: el tramo nuevo aún no tiene montaje), una estimación sobre la voz a la velocidad de la edición, con
 * los dos relojes iguales.
 */
function relojDelGancho(
  palabras: readonly { texto: string; inicio: number; fin: number }[],
  dur: number,
  montaje: Segmentos | null,
  velocidad: number,
): { fin: number; m: (t: number) => number; aClip: (t: number) => number } | null {
  if (montaje?.segments.length) {
    const reel = palabrasEnReloj(montaje, palabras);
    if (!reel.length) return null;
    const total = duracionReel(montaje);
    return {
      fin: Math.min(Math.max(0.05, reel[0].t) + dur, total),
      m: (t) => relojClipAReelPegado(montaje, t).t,
      aClip: (t) => relojReelAClip(montaje, Math.min(t, total), "inicio") ?? t,
    };
  }
  return { fin: finDelGanchoEnClip([...palabras], dur, velocidad), m: (t) => t, aClip: (t) => t };
}

/** Montaje de la hija, aproximado: el de la base sin los cortes nuevos (lo que se recupere solo alarga el Reel; apartar de más es seguro). */
export function montajeDeLaHija(base: Segmentos, cortes: readonly [number, number][], velocidad: number): Segmentos {
  let tramos = base.segments.map(([a, b]) => [a, b] as [number, number]);
  for (const [x, y] of cortes) {
    tramos = tramos.flatMap(([a, b]): [number, number][] => {
      if (y <= a + EPS || x >= b - EPS) return [[a, b]];
      const r: [number, number][] = [];
      if (x - a > EPS) r.push([a, x]);
      if (b - y > EPS) r.push([y, b]);
      return r;
    });
  }
  return { speed: velocidad, segments: tramos };
}

/** 409 sin_segmentos: la edición no tiene montaje en el reloj del clip original (o le falta el spec). */
export function exigirMontaje(e: EdicionCargada): { spec: Record<string, unknown>; segmentos: Segmentos } {
  if (!e.segmentos || !e.spec || !e.mismoReloj) {
    throw new ErrorApiLocal("sin_segmentos", "Esta edición no admite cambios: falta su montaje (o se hizo sobre un clip ya editado). Edita el clip otra vez con un estilo.", 409, {
      mensaje_en: "This edit cannot be changed: its assembly is missing (or it was made on an already edited clip). Edit the clip again with a style.",
    });
  }
  return { spec: e.spec, segmentos: e.segmentos };
}

/** Los vídeos de stock que nombra el lote y ya están en la caché, con lo que duran de verdad. */
function stockBajado(cambios: readonly unknown[]): { id: string; duracion: number }[] {
  const refs = new Set(cambios.flatMap((c) => (objeto(c) && typeof c.stock === "string" ? [c.stock] : [])));
  return [...refs].flatMap((id) => {
    const archivo = rutaDeStock(id);
    if (!archivo) return [];
    const duracion = Number(spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", archivo], { encoding: "utf8", timeout: 30_000 }).stdout);
    return duracion > 0 ? [{ id, duracion }] : [];
  });
}

/**
 * Los planos recién añadidos que el motor descartaría en silencio (o que echarían a otro), con el motivo. Se mira sobre el
 * Reel que va a salir: con los cortes, la velocidad y el recorte del lote. Al ampliar el clip (F10) aún no hay montaje
 * del trozo nuevo: se cuenta entero.
 */
function apoyosSinSitio(e: EdicionCargada, segmentos: Segmentos, res: EstadoCambios, nuevos: readonly { id: string; t: unknown; indice: number }[]): ErrorCambio[] {
  const montaje = montajeDeLaHija(segmentos, cortesDelRender(res, e.clipBase), res.velocidad);
  const ini = r3(res.recorte.inicio_s - e.clipBase.inicio_s);
  const fin = r3(res.recorte.fin_s - e.clipBase.inicio_s);
  const largo = r3(e.clipBase.fin_s - e.clipBase.inicio_s);
  if (ini < -EPS) montaje.segments.unshift([ini, 0]);
  if (fin > largo + EPS) montaje.segments.push([largo, fin]);
  const palabras = fueraDeLaBase(res.recorte, e.clipBase) ? palabrasDelTramo(e, res.recorte) : e.palabrasClip;
  const sitio = sitioDelReel(res.spec, palabras, montaje);
  const aBase = (t: number) => relojClipAReelPegado(segmentos, relojReelAClip(montaje, Math.min(t, duracionReel(montaje))) ?? 0).t;
  const planos = Array.isArray(res.spec.broll_clip) ? (res.spec.broll_clip as unknown[]) : [];
  return nuevos.flatMap(({ id, t, indice }) => {
    // Si apartarDelGancho lo movió, ya no está donde se pidió: cuenta como tapado.
    const movido = planos.some((p) => idDeApoyo(p) === id && objeto(p) && p.t !== t);
    const spec = movido ? { ...res.spec, broll_clip: planos.filter((p) => idDeApoyo(p) !== id) } : res.spec;
    const m = sinSitio(spec, sitio, id, aBase);
    return m ? [{ indice, ...m }] : [];
  });
}

export type ResultadoAplicar = { ok: true; cambiado: false } | { ok: true; cambiado: true; nuevo: EstadoCambios } | { ok: false; motivos: ErrorCambio[] };

/**
 * Aplica la lista de cambios a la edición (aplicarCambios + recorte dentro del clip + validarSpecEdicion). Todo o nada.
 * Lanza 409 sin_segmentos si la edición no admite cambios.
 */
export function aplicarALaEdicion(db: Database.Database, marca_id: string, e: EdicionCargada, cambios: readonly unknown[]): ResultadoAplicar {
  const { spec, segmentos } = exigirMontaje(e);
  const o = e.clipOrigen;
  // Añadir o quitar resaltadas sobre el automático parte de las que eligió el motor (si no, lo apagaría y quedarían menos).
  const tocaEnfasis = cambios.some((c) => objeto(c) && (c.op === "anadir" || c.op === "quitar") && (c.clave === "captions.highlight" || c.clave === "captions.green"));
  const r = aplicarCambios(
    { spec: (tocaEnfasis ? specConEnfasis(spec, e.enfasisMotor) : null) ?? spec, cortes: e.cortes, recorte: e.recorte, velocidad: e.velocidad },
    cambios,
    {
      segments: segmentos,
      palabras: palabrasEnReloj(segmentos, e.palabrasClip),
      recorte_original: { inicio_s: o.inicio_s, fin_s: o.fin_s },
      duracion_bruto_s: e.duracionBruto ?? o.fin_s + MARGEN_RECORTE_S,
      duracion_reel_s: duracionReel(segmentos),
      inicio_reloj_s: e.clipBase.inicio_s,
      pistas: e.pistas,
      brutos: e.brutosPropios,
      stock: stockBajado(cambios),
      imagenes: e.imagenes,
    },
  );
  if (!r.ok) return { ok: false, motivos: r.errores };
  // Revisión F11: si el lote mueve el fin del gancho (el gancho, la velocidad, los cortes o el recorte), lo que quedaría
  // tapado (gráficos y B-roll) se aparta. Con F10 no hay montaje del tramo nuevo: estimación sin él, a su velocidad.
  const mismo = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const res = r.resultado;
  const deAntes = new Set((Array.isArray(spec.broll_clip) ? spec.broll_clip : []).map(idDeApoyo));
  const anadidos = cambios.flatMap((c, i) => (objeto(c) && c.op === "anadir_apoyo" ? [i] : []));
  const nuevos = (anadidos.length ? (res.spec.broll_clip as Record<string, unknown>[]) ?? [] : []).flatMap((p) => {
    const id = idDeApoyo(p);
    return id && !deAntes.has(id) ? [{ id, t: p.t, indice: anadidos.shift() ?? -1 }] : [];
  });
  if (!mismo(res.spec.hook, spec.hook) || res.velocidad !== e.velocidad || !mismo(res.cortes, e.cortes) || !mismo(res.recorte, e.recorte)) {
    const f10 = fueraDeLaBase(res.recorte, e.clipBase);
    const montaje = f10 ? null : montajeDeLaHija(segmentos, cortesDelRender(res, e.clipBase), res.velocidad);
    // F10: la voz es la del tramo nuevo (no la del clip base), en el reloj del clip base, donde aún está el spec.
    const palabras = f10 ? palabrasDelTramo(e, res.recorte) : e.palabrasClip;
    r.resultado = { ...res, spec: apartarDelGancho(res.spec, palabras, montaje, res.velocidad) };
  }
  const sinHueco = nuevos.length ? apoyosSinSitio(e, segmentos, r.resultado, nuevos) : [];
  if (sinHueco.length) return { ok: false, motivos: sinHueco };
  // 23-dic: un gráfico nuevo que choca con algo no se pone a medias: el motor lo recortaría o lo quitaría sin decirlo.
  const choques = choquesDeLosNuevos(e, segmentos, r.resultado, r.graficos_nuevos);
  if (choques.length) return { ok: false, motivos: choques };
  // F10: salirse del clip base pide cortar el tramo del bruto; sin su vídeo no se puede.
  const videoBruto = rutaEnDatos(e.brutoRuta);
  if (fueraDeLaBase(r.resultado.recorte, e.clipBase) && (!videoBruto || !fs.existsSync(videoBruto))) {
    let indice = -1;
    cambios.forEach((c, i) => {
      if (objeto(c) && c.op === "recorte") indice = i;
    });
    return { ok: false, motivos: [{ indice, motivo: MOTIVO_SIN_BRUTO, motivo_en: MOTIVO_SIN_BRUTO_EN }] };
  }
  const v = validarSpecEdicion(r.resultado.spec, { estiloTieneEscenas: estiloTieneEscenas(db, marca_id, e), specBase: spec });
  if (!v.ok) return { ok: false, motivos: v.errores.map((motivo, i) => ({ indice: -1, motivo, motivo_en: v.errores_en[i] ?? motivo })) };
  // Revisión del 14-dic: una pista de la base que ya no está se ve aquí (antes de encolar), no en un 409 tras llamar a Claude:
  // el chat la recibe como motivo en su reintento y puede quitar la música (musica.pista null) o poner otra.
  const m = objeto(r.resultado.spec.music) ? r.resultado.spec.music : null;
  if (m && typeof m.pista === "string" && !e.pistas.some((p) => p.id === m.pista)) {
    const fila = db.prepare("SELECT nombre FROM pista_musica WHERE id = ? AND marca_id = ?").get(m.pista, marca_id) as { nombre: string } | undefined;
    const nombre = fila?.nombre ?? m.pista;
    let indice = -1;
    cambios.forEach((c, i) => {
      if (objeto(c) && typeof c.clave === "string" && c.clave.startsWith("musica.")) indice = i;
    });
    return { ok: false, motivos: [{ indice, motivo: `La pista de música «${nombre}» ya no está: quita la música (musica.pista null) o pon otra pista.`, motivo_en: `The music track "${nombre}" is no longer there: remove the music (musica.pista null) or set another track.` }] };
  }
  if (!r.cambiado) return { ok: true, cambiado: false };
  return { ok: true, cambiado: true, nuevo: r.resultado };
}

/** Los gráficos que añade el lote y no caben (choquesDeGraficos), sobre el montaje que tendrá la hija. */
function choquesDeLosNuevos(e: EdicionCargada, base: Segmentos, res: EstadoCambios, nuevos: ReadonlyMap<string, number>): ErrorCambio[] {
  if (!nuevos.size) return [];
  const f10 = fueraDeLaBase(res.recorte, e.clipBase);
  let previo = base;
  if (f10) {
    // Lo que se recupera del bruto aún no tiene montaje: se cuenta entero (las pausas que quite el motor solo lo acortan).
    const ini = r3(res.recorte.inicio_s - e.clipBase.inicio_s);
    const fin = r3(res.recorte.fin_s - e.clipBase.inicio_s);
    const [a, z] = [base.segments[0][0], base.segments.at(-1)![1]];
    previo = { ...base, segments: [...(ini < a ? [[ini, a] as [number, number]] : []), ...base.segments, ...(fin > z ? [[z, fin] as [number, number]] : [])] };
  }
  const montaje = montajeDeLaHija(previo, cortesDelRender(res, e.clipBase), res.velocidad);
  if (!montaje.segments.length) return [];
  const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const quieto = igual(res.spec.cta, e.spec?.cta) && igual(res.cortes, e.cortes) && igual(res.recorte, e.recorte);
  const m = (t: number) => relojClipAReelPegado(montaje, t).t;
  const total = duracionReel(montaje);
  const apoyos = (Array.isArray(res.spec.broll_clip) ? res.spec.broll_clip : []).flatMap((p) =>
    objeto(p) && numero(p.t) ? [{ id: idDeApoyo(p), a: m(p.t), z: m(p.t) + (numero(p.dur) ? Math.min(4, Math.max(0.8, p.dur)) : DUR_APOYO) }] : [],
  );
  const limites = limitesDeGraficos(res.spec, f10 ? palabrasDelTramo(e, res.recorte) : e.palabrasClip, montaje, quieto ? e.cierreMotor : null);
  // Los segundos del motivo, en el Reel que la persona está viendo.
  const aBase = (t: number) => relojClipAReelPegado(base, relojReelAClip(montaje, Math.min(Math.max(0, t), total), "fin") ?? 0).t;
  return choquesDeGraficos(res.spec.graficos_clip, new Set(nuevos.keys()), apoyos, m, limites, aBase).map(({ id, motivo, motivo_en }) => ({ indice: nuevos.get(id)!, motivo, motivo_en }));
}

/** ¿El recorte se sale del clip base? Entonces hay que cortar el tramo del bruto (F10). */
export function fueraDeLaBase(recorte: Recorte, base: { inicio_s: number; fin_s: number }): boolean {
  return recorte.inicio_s < base.inicio_s - EPS || recorte.fin_s > base.fin_s + EPS;
}

/**
 * Los cortes de un reloj de clip pasados a otro (F10): `desde` y `hasta` son los segundos del bruto donde empiezan el
 * reloj viejo y el nuevo. Lo que cae fuera del clip nuevo (0 a `largo`) se recorta; el corte que queda vacío se pierde.
 */
export function cortesAOtroReloj(cortes: readonly Corte[], desde: number, hasta: number, largo: number): Corte[] {
  const d = desde - hasta;
  return cortes
    .map((c) => ({ id: c.id, desde_clip: r3(Math.max(0, c.desde_clip + d)), hasta_clip: r3(Math.min(largo, c.hasta_clip + d)) }))
    .filter((c) => c.hasta_clip - c.desde_clip > EPS);
}

/**
 * Los gráficos (`graficos_clip`) y el B-roll (`broll_clip`) del spec pasados a otro reloj de clip (F10), como los cortes:
 * su `t` es el segundo en que la persona dice lo que subrayan. Lo que cae fuera del clip nuevo (antes de 0 o desde
 * `largo`) se quita. El resto del spec (escenas, cierre…) son tiempos de la receta, no de la voz: no se tocan.
 */
export function specAOtroReloj(spec: Record<string, unknown>, desde: number, hasta: number, largo: number): Record<string, unknown> {
  const d = desde - hasta;
  const r = { ...spec };
  for (const clave of ["graficos_clip", "broll_clip"] as const) {
    const lista = spec[clave];
    if (!Array.isArray(lista)) continue;
    r[clave] = lista.flatMap((x) => {
      if (!objeto(x) || !numero(x.t)) return [x];
      const t = r3(x.t + d);
      return t >= 0 && t < largo - EPS ? [{ ...x, t }] : [];
    });
  }
  return r;
}

/** opciones.cortes del render: los cortes de la edición más el recorte dentro del clip (al principio y al final), en orden. */
export function cortesDelRender(nuevo: { cortes: readonly Corte[]; recorte: Recorte }, clip: { inicio_s: number; fin_s: number }): [number, number][] {
  const largo = r3(clip.fin_s - clip.inicio_s);
  const r: [number, number][] = nuevo.cortes.map((c) => [c.desde_clip, c.hasta_clip]);
  const ini = r3(nuevo.recorte.inicio_s - clip.inicio_s);
  const fin = r3(nuevo.recorte.fin_s - clip.inicio_s);
  if (ini > EPS) r.push([0, ini]);
  if (fin < largo - EPS) r.push([fin, largo]);
  return r.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/**
 * H45: el trabajo de una edición del clip original que está en cola o en curso, o null. Mira las ediciones con nombre (las
 * de cualquier clip editado del original) y los trabajos reelkit de antes de la 0012 del propio original.
 */
export function edicionEnCursoDeOrigen(db: Database.Database, marca_id: string, clip_origen_id: string): string | null {
  const f = db
    .prepare(
      `SELECT t.id FROM edicion e JOIN trabajo t ON t.id = e.trabajo_id
        WHERE e.clip_origen_id = ? AND e.marca_id = ? AND e.eliminado_en IS NULL
          AND t.estado IN ('en_cola','en_curso') AND t.eliminado_en IS NULL
        ORDER BY t.id LIMIT 1`,
    )
    .get(clip_origen_id, marca_id) as { id: string } | undefined;
  return f?.id ?? edicionEnCurso(db, marca_id, clip_origen_id);
}

/** Respuesta 409 edicion_en_curso (como la de POST /api/clips/:id/editar, con el trabajo que ya va). */
export function respuestaEnCurso(trabajo_id: string): { error: Record<string, string> } {
  return {
    error: {
      codigo: "edicion_en_curso",
      mensaje: "Este clip ya se está editando. Espera a que acabe.",
      mensaje_en: "This clip is already being edited. Wait for it to finish.",
      trabajo_id,
    },
  };
}

/** 422 cambio_invalido con un motivo por cambio (índice en la lista; -1 si es del spec entero). */
export function respuestaCambioInvalido(motivos: ErrorCambio[]): Response {
  return ok(
    {
      error: {
        codigo: "cambio_invalido",
        mensaje: "Ese cambio no se puede hacer. No se ha tocado nada.",
        mensaje_en: "That change cannot be made. Nothing has been touched.",
        motivos,
      },
    },
    422,
  );
}

/**
 * Resaltado apagado a mano (revisión del 14-dic): con captions.highlight y captions.green vacías, reelkit vuelve a elegir
 * palabras solo (Q2). Si la persona las vació (un `quitar` en el lote) o la base ya venía así, la hija lo guarda en
 * estado.json (`sin_enfasis`) y el render va con `mejoras.enfasis` false. Con alguna palabra en las listas no hace falta.
 */
function sinEnfasisDeLaHija(base: EdicionCargada, spec: Record<string, unknown>, cambios: readonly unknown[]): boolean {
  const caps = objeto(spec.captions) ? spec.captions : {};
  if (textos(caps.highlight).length || textos(caps.green).length) return false;
  if (base.sinEnfasis) return true;
  return cambios.some((c) => objeto(c) && c.op === "quitar" && (c.clave === "captions.highlight" || c.clave === "captions.green"));
}

/**
 * Música de la marca (diseño 2026-12-14, parte B): el archivo de la pista de `spec.music` para `entradas.musica` (el motor
 * lo pasa a assets/music.m4a). null si el spec no lleva música. Si la pista se borró: 409 pista_no_existe con su nombre.
 */
export function archivoDeLaMusica(db: Database.Database, marca_id: string, spec: Record<string, unknown>): string | null {
  const m = objeto(spec.music) ? spec.music : null;
  if (!m || typeof m.pista !== "string") return null;
  const pista = obtenerPista(db, marca_id, m.pista);
  const ruta = pista ? rutaEnDatos(pista.ruta) : null;
  if (pista && ruta && fs.existsSync(ruta)) return ruta;
  const fila = db.prepare("SELECT nombre FROM pista_musica WHERE id = ? AND marca_id = ?").get(m.pista, marca_id) as { nombre: string } | undefined;
  const nombre = fila?.nombre ?? m.pista;
  throw new ErrorApiLocal("pista_no_existe", `La pista de música «${nombre}» ya no está. Pide quitar la música o pon otra pista.`, 409, {
    mensaje_en: `The music track "${nombre}" is no longer there. Ask to remove the music or set another track.`,
  });
}

// D5 (INVESTIGACION-cinetic-cuadrantia §5): palabras del pedido que nombran cada grupo de claves (sin acentos, es y en).
const PISTAS_DEL_PEDIDO: [RegExp, string[]][] = [
  [/^transitions/, ["transic", "transition", "dinamic", "dynamic", "ritmo", "pace"]],
  [/^(look\.caption|captions)/, ["subtitul", "letra", "texto", "palabra", "resalt", "destac", "lee", "caption", "subtitle", "word", "highlight", "arriba", "abajo"]],
  [/^presenter/, ["plano", "encuadre", "zoom", "cara", "se me ve", "arriba", "abajo", "dinamic", "dynamic", "ritmo", "pace", "frame", "face"]],
  [/^rotulo/, ["rotulo", "titulo", "texto", "arriba", "recuadro", "franja", "title", "text", "top"]],
  [/^cta/, ["logo", "cierre", "llamada", "final", "comenta", "palabra", "cta", "ending", "keyword"]],
  [/^teaser/, ["teaser", "texto", "cierre", "text"]],
  [/^hook/, ["gancho", "principio", "inicio", "engancha", "3d", "objeto", "hook", "intro", "object"]],
  [/^velocidad$/, ["velocidad", "rapid", "lent", "aceler", "speed", "fast", "slow"]],
  [/^audio/, ["sonido", "efecto", "sound", "sfx", "whoosh", "pop", "impact", "riser"]],
  [/^musica/, ["music", "cancion", "pista", "volumen", "song", "track", "volume"]],
  [/^(quitar_tramo|recuperar_tramo)$/, ["quit", "cort", "pausa", "lent", "sobra", "tramo", "trozo", "recupera", "vuelve", "segundo", "cut", "remove", "pause", "slow", "restore", "back"]],
  [/_apoyo$/, ["apoyo", "plano", "broll", "b-roll", "video", "imagen", "toma", "sale", "stock", "internet", "shot", "footage", "image"]],
  [/^(anadir_objeto|anadir_imagen|quitar_grafico)$/, ["objeto", "3d", "imagen", "foto", "logo", "captura", "grafic", "icono", "emoji", "tarjeta", "nota", "numero", "lista", "sale", "object", "image", "photo", "picture", "screenshot", "graphic", "icon", "card"]],
  [/^recorte$/, ["principio", "final", "empiez", "empiec", "termin", "recort", "alarg", "acort", "engancha", "trim", "start", "end", "longer", "shorter"]],
];
const sinAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Claves (o la operación, si no lleva clave) que el lote toca sin que el pedido las nombre (reglas 9 y 10 del chat).
 * shortcut: por palabras sueltas del pedido; da falsos avisos con pedidos raros. Si un día bloquea algo, usar a Claude.
 */
export function clavesDePaso(pedido: string, cambios: readonly unknown[]): string[] {
  const bajo = sinAcentos(pedido);
  const claves = cambios.map((c) => (objeto(c) ? (typeof c.clave === "string" ? c.clave : String(c.op)) : "")).filter(Boolean);
  const nombrada = (k: string) =>
    bajo.includes(sinAcentos(k.split(".").at(-1)!)) || PISTAS_DEL_PEDIDO.some(([re, pistas]) => re.test(k) && pistas.some((p) => bajo.includes(p)));
  return [...new Set(claves.filter((k) => !nombrada(k)))];
}

/**
 * Crea la edición hija (origen 'cambio_directo' o 'chat'), su carpeta (spec.json, transcripcion.json, estado.json) y
 * encola el reelkit sobre el vídeo del clip base, todo en una transacción con el 409 de H45. Si el recorte se sale del clip
 * base (F10), el trabajo lleva `recortar` (el tramo del bruto) y la hija toma ese tramo como clip base.
 */
export function crearEdicionHija(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string; quien?: Quien },
  base: EdicionCargada,
  nuevo: EstadoCambios,
  o: { origen: Exclude<OrigenEdicion, "estilo">; cambios: readonly unknown[]; pedido?: string | null },
): { en_curso: string } | { edicion_id: string; trabajo_id: string } {
  const musica = archivoDeLaMusica(db, ids.marca_id, nuevo.spec);
  // El logo de Mi marca, leído en cada render (no se hereda del padre): un logo nuevo entra en la siguiente hija.
  const logo = rutaLogoDeLaMarca(db, ids.marca_id);
  const ampliar = fueraDeLaBase(nuevo.recorte, base.clipBase);
  const video = rutaEnDatos(ampliar ? base.brutoRuta : base.clipBase.ruta);
  if (!video || !fs.existsSync(video)) {
    throw new ErrorApiLocal("archivo_falta", ampliar ? MOTIVO_SIN_BRUTO : "No encuentro el vídeo del clip original.", 500, {
      mensaje_en: ampliar ? MOTIVO_SIN_BRUTO_EN : "I cannot find the video of the original clip.",
    });
  }
  return db.transaction((): { en_curso: string } | { edicion_id: string; trabajo_id: string } => {
    const en_curso = edicionEnCursoDeOrigen(db, ids.marca_id, base.clipOrigen.id);
    if (en_curso) return { en_curso };
    const edicion_id = nuevoId();
    const carpeta = path.join(carpetaDatos(), "ediciones", edicion_id);
    fs.mkdirSync(carpeta, { recursive: true });
    try {
      let palabras = base.palabrasClip;
      let cortes = nuevo.cortes;
      let spec = nuevo.spec;
      let clipRender: { inicio_s: number; fin_s: number } = base.clipBase;
      let baseGuardada: { inicio_s: number; fin_s: number; video: string } | null =
        base.clipBase.ampliado && base.clipBase.ruta ? { inicio_s: base.clipBase.inicio_s, fin_s: base.clipBase.fin_s, video: base.clipBase.ruta } : null;
      let recortar: PasoRecortar | undefined;
      if (ampliar) {
        const tramo = { inicio_s: nuevo.recorte.inicio_s, fin_s: nuevo.recorte.fin_s };
        // Palabras del bruto (su transcripción; si no está, las del clip base pasadas al reloj del bruto) dentro del tramo.
        const enTramo = palabrasDelBrutoEnTramo(base, tramo);
        palabras = palabrasDelClip(enTramo, tramo);
        cortes = cortesAOtroReloj(nuevo.cortes, base.clipBase.inicio_s, tramo.inicio_s, r3(tramo.fin_s - tramo.inicio_s));
        spec = specAOtroReloj(nuevo.spec, base.clipBase.inicio_s, tramo.inicio_s, r3(tramo.fin_s - tramo.inicio_s));
        clipRender = tramo;
        baseGuardada = { ...tramo, video: `ediciones/${edicion_id}/clip.mp4` };
        const transcripcionTramo = path.join(carpeta, "transcripcion_tramo.json");
        fs.writeFileSync(transcripcionTramo, JSON.stringify({ palabras: enTramo }));
        recortar = {
          entradas: { video, transcripcion: transcripcionTramo },
          opciones: { tramo: { inicio: tramo.inicio_s, fin: tramo.fin_s } },
          guardar_en: path.join(carpeta, "clip.mp4"),
        };
      }
      // Diseño 2026-12-18 §2: el branding ACTUAL de Mi marca en cada render (antes la hija se quedaba con el del padre).
      // Se parte del brand del ESTILO (el del padre puede llevar colores de marca ya quitados, o de antes de estilo_accent);
      // el chat no puede tocar brand (INTOCABLE en spec-edicion), así que no se pierde nada suyo. Con spec propio (CLI
      // --spec) el brand es el del padre tal cual (B3).
      const delEstilo = base.specPropio ? undefined : brandDelEstilo(db, ids.marca_id, base);
      if (delEstilo !== undefined) {
        const { brand: _, ...sinBrand } = spec;
        spec = delEstilo ? { ...sinBrand, brand: delEstilo } : sinBrand;
      }
      if (!base.specPropio) spec = aplicarBranding(spec, brandingDeLaMarca(db, ids.marca_id));
      const sinEnfasis = sinEnfasisDeLaHija(base, nuevo.spec, o.cambios);
      fs.writeFileSync(path.join(carpeta, "spec.json"), JSON.stringify(spec));
      fs.writeFileSync(path.join(carpeta, "transcripcion.json"), JSON.stringify({ palabras }));
      fs.writeFileSync(
        path.join(carpeta, "estado.json"),
        JSON.stringify({ cortes, recorte: nuevo.recorte, velocidad: nuevo.velocidad, ...(baseGuardada ? { base: baseGuardada } : {}), ...(sinEnfasis ? { sin_enfasis: true } : {}), ...(base.specPropio ? { spec_propio: true } : {}) }),
      );
      const t = colaDeLaApp(db).encolar({
        marca_id: ids.marca_id,
        persona_id: ids.persona_id,
        tipo: "reelkit",
        entrada: {
          entradas: { ...(recortar ? {} : { video }), ...(musica ? { musica } : {}), ...(logo ? { logo } : {}), transcripcion: path.join(carpeta, "transcripcion.json"), spec: path.join(carpeta, "spec.json"), ...base.capturas },
          opciones: { cortes: cortesDelRender({ cortes, recorte: nuevo.recorte }, clipRender), velocidad: nuevo.velocidad, ...(sinEnfasis ? { mejoras: { enfasis: false } } : {}) },
          dominio: { clip_id: base.clipOrigen.id, ...(base.edicion.estilo_id ? { estilo_id: base.edicion.estilo_id } : {}) },
          ...(recortar ? { recortar } : {}),
        },
      });
      crearEdicion(db, {
        id: edicion_id,
        marca_id: ids.marca_id,
        persona_id: ids.persona_id,
        clip_origen_id: base.clipOrigen.id,
        padre_id: base.edicion.id,
        estilo_id: base.edicion.estilo_id,
        carpeta: `ediciones/${edicion_id}`,
        origen: o.origen,
        cambios: o.cambios,
        pedido: o.pedido ?? null,
        trabajo_id: t.id,
      });
      // D5: lo tocado «de paso» solo se registra, sin copiar el pedido (§10 del diseño del chat).
      const dePaso = o.origen === "chat" && o.pedido ? clavesDePaso(o.pedido, o.cambios) : [];
      if (dePaso.length) registrarActividad(db, { ...ids, quien: ids.quien ?? "persona", tipo: "clip.editar", donde: "edicion.chat.de_paso", resultado: dePaso.join(",") });
      return { edicion_id, trabajo_id: t.id };
    } catch (err) {
      // Sin trabajo (p. ej. 507 sin_espacio) no se deja una carpeta suelta.
      fs.rmSync(carpeta, { recursive: true, force: true });
      throw err;
    }
  })();
}
