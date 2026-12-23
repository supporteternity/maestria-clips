// Versiones v2 F7 (diseño docs/superpowers/specs/2026-12-13-versiones-chat-design.md §3, §7, §8 y §10): lo que el chat de
// edición lee de la base y del disco para armar el prompt (lib/edicion-chat.ts lo arma, sin disco ni base), los mensajes
// del chat (tabla chat_mensaje), el tope diario y el «uno a la vez por marca» mientras Claude piensa.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ahoraIso } from "./fechas";
import { nuevoId } from "./ulid";
import { rutaEnDatos } from "./brutos";
import { leerBranding } from "./branding";
import { TOPE_HISTORIAL_MENSAJES, type DatosPromptChat, type MensajeChat, type PalabraMargen } from "./edicion-chat";
import { apoyosVistos, cortesVistos, editableDe, graficosVistos, limitesRecorte, palabrasDelReel, specConEnfasis, type EdicionCargada } from "./cambiar-edicion";
import { duracionReel } from "./reloj-edicion";
import type { NoSePuede } from "./edicion-cambios";

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const r3 = (x: number) => Math.round(x * 1000) / 1000;
export const LARGO_MENSAJE_CLAUDE = 600;

// ------------------------------------------------------------------ uno a la vez por marca (§8)

const CLAVE_EN_VUELO = Symbol.for("mclips.chatEdicionEnVuelo");
type GlobalEnVuelo = typeof globalThis & { [CLAVE_EN_VUELO]?: Set<string> };
/** Marcas con una petición al chat en vuelo (en globalThis, como publicacionesEnVuelo: una sola por proceso aunque Next recargue el módulo). */
export function chatEnVuelo(): Set<string> {
  const g = globalThis as GlobalEnVuelo;
  return (g[CLAVE_EN_VUELO] ??= new Set<string>());
}

// ------------------------------------------------------------------ tope diario (§8)

/** Mensajes de la persona al chat de la marca desde las 00:00 hora local de hoy. */
export function mensajesDeHoy(db: Database.Database, marca_id: string, desde: string): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM chat_mensaje WHERE marca_id = ? AND rol = 'persona' AND creado_en >= ? AND eliminado_en IS NULL").get(marca_id, desde) as { n: number }).n;
}

/** ISO UTC de las 00:00 hora local de mañana (cuando se reinicia el tope). */
export function reiniciaEn(ahora: Date): string {
  return new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + 1).toISOString();
}

// ------------------------------------------------------------------ mensajes

export function guardarMensaje(
  db: Database.Database,
  m: {
    marca_id: string;
    persona_id: string;
    clip_origen_id: string;
    edicion_base_id: string;
    rol: "persona" | "claude";
    texto: string;
    resultado?: "cambio" | "no_se_puede" | "invalido" | "error" | null;
    edicion_nueva_id?: string | null;
    no_se_puede?: readonly NoSePuede[] | null;
  },
): string {
  const id = nuevoId();
  const ahora = ahoraIso();
  const texto = m.rol === "claude" ? m.texto.slice(0, LARGO_MENSAJE_CLAUDE) : m.texto;
  db.prepare(
    `INSERT INTO chat_mensaje (id, marca_id, persona_id, clip_origen_id, edicion_base_id, edicion_nueva_id, rol, texto, resultado, no_se_puede_json, creado_en, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    m.marca_id,
    m.persona_id,
    m.clip_origen_id,
    m.edicion_base_id,
    m.edicion_nueva_id ?? null,
    m.rol,
    texto,
    m.resultado ?? null,
    m.no_se_puede && m.no_se_puede.length ? JSON.stringify(m.no_se_puede) : null,
    ahora,
    ahora,
  );
  return id;
}

/** Los últimos mensajes del chat del clip (los dos roles), del más viejo al más nuevo. */
export function historialReciente(db: Database.Database, marca_id: string, clip_origen_id: string, cuantos = TOPE_HISTORIAL_MENSAJES): MensajeChat[] {
  return (
    db
      .prepare("SELECT rol, texto FROM chat_mensaje WHERE clip_origen_id = ? AND marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en DESC, id DESC LIMIT ?")
      .all(clip_origen_id, marca_id, cuantos) as MensajeChat[]
  ).reverse();
}

// ------------------------------------------------------------------ datos del prompt (§3)

function leerJson(ruta: string | null): unknown {
  if (!ruta) return undefined;
  try {
    return JSON.parse(fs.readFileSync(ruta, "utf8"));
  } catch {
    return undefined;
  }
}

/** Nombre del estilo y, si es copiado de un enlace (analisis.json), sus listas «copiado / no copiado» (solo el «qué»). */
function estiloDelPrompt(db: Database.Database, marca_id: string, estilo_id: string | null): DatosPromptChat["estilo"] {
  if (!estilo_id) return { nombre: "" };
  const f = db.prepare("SELECT nombre, carpeta FROM estilo WHERE id = ? AND marca_id = ?").get(estilo_id, marca_id) as { nombre: string; carpeta: string | null } | undefined;
  if (!f) return { nombre: "" };
  const carpeta = rutaEnDatos(f.carpeta);
  const a = carpeta ? leerJson(path.join(carpeta, "analisis.json")) : undefined;
  if (!objeto(a)) return { nombre: f.nombre };
  const ques = (l: unknown) => (Array.isArray(l) ? l.filter(objeto).map((q) => q.que).filter((q): q is string => typeof q === "string") : []);
  return { nombre: f.nombre, copiado: [...ques(a.copiado), ...ques(a.aproximado).map((q) => `${q} (aproximado)`)], no_copiado: ques(a.no_copiado) };
}

/** Palabras del bruto en el margen (±10 s del original) que quedan antes y después del clip base (reloj del bruto). */
function palabrasMargen(db: Database.Database, marca_id: string, e: EdicionCargada): NonNullable<DatosPromptChat["palabras_margen"]> {
  const b = db.prepare("SELECT transcripcion_ruta FROM bruto WHERE id = ? AND marca_id = ?").get(e.clipOrigen.bruto_id, marca_id) as { transcripcion_ruta: string | null } | undefined;
  const t = leerJson(rutaEnDatos(b?.transcripcion_ruta ?? null));
  const palabras = objeto(t) && Array.isArray(t.palabras) ? t.palabras.filter((w) => objeto(w) && typeof w.texto === "string" && Number.isFinite(w.inicio) && Number.isFinite(w.fin)) : [];
  const { min_inicio_s, max_fin_s } = limitesRecorte(e);
  const a = (w: Record<string, unknown>): PalabraMargen => ({ t: w.inicio as number, fin: w.fin as number, w: w.texto as string });
  return {
    antes: palabras.filter((w) => (w.inicio as number) >= min_inicio_s && (w.fin as number) <= e.clipBase.inicio_s).map(a),
    despues: palabras.filter((w) => (w.inicio as number) >= e.clipBase.fin_s && (w.fin as number) <= max_fin_s).map(a),
  };
}

/** Todo lo que lleva el prompt del chat (§3), sin rutas del disco. La edición tiene que tener montaje (exigirMontaje). */
export function datosDelPrompt(db: Database.Database, marca_id: string, e: EdicionCargada, pedido: string, historial: readonly MensajeChat[]): DatosPromptChat {
  let calidad: unknown = null;
  try {
    calidad = e.edicion.calidad_json ? JSON.parse(e.edicion.calidad_json) : null;
  } catch {
    calidad = null;
  }
  const b = leerBranding(marca_id);
  return {
    pedido,
    editable: editableDe(specConEnfasis(e.spec, e.enfasisMotor), e.velocidad),
    palabras: palabrasDelReel(e),
    cortes: cortesVistos(e),
    apoyos: apoyosVistos(e),
    graficos: graficosVistos(e),
    imagenes: e.imagenes,
    recorte: { ...e.recorte, ...limitesRecorte(e) },
    palabras_margen: palabrasMargen(db, marca_id, e),
    estilo: estiloDelPrompt(db, marca_id, e.edicion.estilo_id),
    branding: b ? { accent: b.accent, good: b.good, bad: b.bad, ink: b.ink } : null,
    calidad,
    historial,
    duracion_reel_s: e.segmentos ? r3(duracionReel(e.segmentos)) : 0,
    pistas: e.pistas,
  };
}
