// Front fácil · Fase 3 (plan 2026-12-20-front-facil): lógica pura de la pantalla Guiones (/guiones). Sin navegador:
// se prueba en pruebas/lib/guiones-ui.test.ts.
import type { Resultado } from "./llamar";
import { transcribirVideoCompetencia, type DepsTranscribir, type GuionDeSubida } from "./pantallas-b";
import type { EstructuraGuardada, GuionGuardado } from "./biblioteca";

/** `/videos?guion=<id>` y `/videos#guiones` (enlaces de antes) viven ahora en /guiones. null: se queda en /videos. */
export function destinoGuiones(search: string, hash: string): string | null {
  const guion = new URLSearchParams(search).get("guion");
  if (guion) return `/guiones?guion=${encodeURIComponent(guion)}`;
  return hash === "#guiones" ? "/guiones" : null;
}

/** «Grabar y editar»: Editar (/versiones) con el guion puesto en la subida del bruto (FR-016, `guion_id`). */
export function urlGrabar(g: GuionDeSubida): string {
  return `/versiones?${new URLSearchParams({ grabar: g.id, tema: g.tema })}`;
}

/** Lo contrario de `urlGrabar`, para la subida de Editar (y la de /videos). */
export function guionDeGrabar(search: string): GuionDeSubida | null {
  const q = new URLSearchParams(search);
  const id = q.get("grabar")?.trim();
  return id ? { id, tema: q.get("tema")?.trim() || "" } : null;
}

/** El código del reel en un enlace de Instagram (/reel/<c>, /reels/<c>, /p/<c>) o TikTok (/video/<n>); null si no lo hay. */
function codigoReel(texto: string): string | null {
  let u: URL;
  try {
    u = new URL(texto.trim());
  } catch {
    return null;
  }
  return /\/(?:reels?|p)\/([A-Za-z0-9_-]+)/.exec(u.pathname)?.[1] ?? /\/video\/(\d+)/.exec(u.pathname)?.[1] ?? null;
}

/** «…o pega un enlace»: el vídeo de la competencia con ese mismo reel (por su código, da igual la forma del enlace). */
export function videoDeEnlace<V extends { url: string }>(videos: V[], texto: string): V | null {
  const codigo = codigoReel(texto);
  return codigo ? (videos.find((v) => codigoReel(v.url) === codigo) ?? null) : null;
}

/** Duración estimada del guion leído en voz alta (~2,5 palabras por segundo), en segundos enteros hacia arriba. */
export function segundosDeGuion(texto: string): number {
  const palabras = texto.split(/\s+/).filter(Boolean).length;
  return Math.ceil(palabras / 2.5);
}

/** El tema es opcional en la pantalla; la API lo pide: lo escrito, o el que sugiere la estructura, o su nombre. */
export function temaDelGuion(tema: string, e: { nombre: string; tema_sugerido?: string }): string {
  return tema.trim() || e.tema_sugerido?.trim() || e.nombre;
}

/** El vídeo de origen de un guion (guion → estructura → vídeo de la competencia), para enseñar su foto. */
export function videoDeGuion<V extends { id: string }>(g: Pick<GuionGuardado, "estructura_id">, estructuras: Pick<EstructuraGuardada, "id" | "video_competencia_id">[], videos: V[]): V | null {
  const e = estructuras.find((x) => x.id === g.estructura_id);
  return (e?.video_competencia_id && videos.find((v) => v.id === e.video_competencia_id)) || null;
}

/** Las tres fases que se ven al pulsar «Sacar el guion». */
export const FASES_GUION = ["transcribir", "estructura", "guion"] as const;
export type FaseGuion = (typeof FASES_GUION)[number];

export interface EstructuraNueva { id: string; nombre: string; pasos: { tipo: string; resumen: string }[]; tema_sugerido?: string }
export interface GuionNuevo { id: string; texto: string; version: number; tema?: string }

type FinSacar =
  | { ok: true; estructura: EstructuraNueva; guion: GuionNuevo }
  | { ok: false; cancelado: true }
  | { ok: false; pie: true }
  | { ok: false; que: FaseGuion; error: { codigo: string; mensaje: string } };

/**
 * «Sacar el guion» (un solo botón): transcribir (si falta; 1 crédito de ScrapeCreators con confirmación) → extraer la
 * estructura → escribir el guion. Reutiliza las APIs de siempre. `alFase` dice qué fase empieza, para pintarla.
 * `pie`: el reel pasa de 2 minutos y solo trae el pie, sin transcripción: no se sigue.
 */
export async function sacarGuion(
  v: { id: string; transcrito: boolean },
  tema: string,
  deps: DepsTranscribir & { llamar: <T>(ruta: string, opciones?: { metodo?: string; cuerpo?: unknown }) => Promise<Resultado<T>>; alFase: (f: FaseGuion) => void },
): Promise<FinSacar> {
  if (!v.transcrito) {
    deps.alFase("transcribir");
    const r = await transcribirVideoCompetencia(v.id, deps);
    if ("cancelado" in r) return { ok: false, cancelado: true };
    if (!r.ok) return { ok: false, que: "transcribir", error: r.error };
    if (r.de === "pie") return { ok: false, pie: true };
  }
  deps.alFase("estructura");
  const e = await deps.llamar<{ estructura: EstructuraNueva }>("/api/estructuras", { metodo: "POST", cuerpo: { video_competencia_id: v.id } });
  if (e.error) return { ok: false, que: "estructura", error: e.error };
  deps.alFase("guion");
  const g = await deps.llamar<{ guion: GuionNuevo }>("/api/guiones", { metodo: "POST", cuerpo: { estructura_id: e.datos.estructura.id, tema: temaDelGuion(tema, e.datos.estructura) } });
  if (g.error) return { ok: false, que: "guion", error: g.error };
  return { ok: true, estructura: e.datos.estructura, guion: g.datos.guion };
}
