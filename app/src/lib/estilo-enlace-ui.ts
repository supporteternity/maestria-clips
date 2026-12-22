// Lógica de pantalla de «Estilo desde un enlace» (diseño 2026-12-13): sin React ni Node, para probarla sola.

export interface PuntoOrigen {
  que: string;
  tiempo_s: number | null;
  como?: string;
  por_que?: string;
}
/** `origen` de GET /api/estilos: de dónde se copió el estilo y qué se copió. */
export interface OrigenEstilo {
  /** null: sacado de un vídeo propio (B2), sin enlace. */
  url: string | null;
  copiado: PuntoOrigen[];
  aproximado: PuntoOrigen[];
  no_copiado: PuntoOrigen[];
  /** Por qué falló la muestra automática del clon (se quita al poner una muestra). */
  muestra_fallo?: { mensaje: string; mensaje_en: string };
  /** Hay reel original guardado (referencia/reel.mp4): se puede volver a analizar gratis. */
  reel_guardado?: boolean;
}

/** Comprobación rápida (la de verdad la hace la API): enlace https de instagram.com con /reel/, /p/ o /tv/. */
export function pareceReelInstagram(texto: string): boolean {
  try {
    const u = new URL(texto.trim());
    const h = u.hostname.toLowerCase();
    return (u.protocol === "https:" || u.protocol === "http:") && (h === "instagram.com" || h.endsWith(".instagram.com")) && /^\/(reel|reels|p|tv)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname);
  } catch {
    return false;
  }
}

/** 75 → «1:15»; null → «». */
export function segundoLegible(t: number | null): string {
  if (t === null || !Number.isFinite(t)) return "";
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const colorValido = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);

/** Clips y brutos que pueden ser muestra (su vídeo está transcrito), primero los clips. valor = «clip:<id>» o «bruto:<id>».
 *  Fuera los clips ya editados y los vídeos que no son tuyos (bruto de un enlace), como en el servidor (ponerMuestra). */
export function opcionesMuestra(
  clips: { id: string; bruto_id: string; inicio_s: number; fin_s: number; editado?: boolean }[],
  todos: { id: string; nombre: string | null; transcripcion_ruta: string | null; origen?: string }[],
): { valor: string; etiqueta: string }[] {
  const brutos = todos.filter((b) => b.origen === undefined || b.origen === "archivo" || b.origen === "grabacion");
  clips = clips.filter((c) => !c.editado);
  const porId = new Map(brutos.map((b) => [b.id, b]));
  const nombre = (b: { id: string; nombre: string | null }) => b.nombre ?? b.id;
  const deClips = clips
    .filter((c) => porId.get(c.bruto_id)?.transcripcion_ruta)
    .map((c) => ({ valor: `clip:${c.id}`, etiqueta: `${nombre(porId.get(c.bruto_id)!)} · ${segundoLegible(c.inicio_s)}–${segundoLegible(c.fin_s)}` }));
  const deBrutos = brutos.filter((b) => b.transcripcion_ruta).map((b) => ({ valor: `bruto:${b.id}`, etiqueta: nombre(b) }));
  return [...deClips, ...deBrutos];
}
