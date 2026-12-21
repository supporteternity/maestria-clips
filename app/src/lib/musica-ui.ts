// Música de la marca (diseño 2026-12-14, parte B): lo que también usa el navegador (sin node:fs). El resto, en musica.ts.
import { ENERGIAS } from "./replica";

/** Energía de la música, la misma etiqueta que audio.musica.energia del contrato (baja < media < alta). */
export type Energia = (typeof ENERGIAS)[number];

/** Lo que acepta el selector de archivos de «Subir pista». El servidor mira los bytes, no la extensión. */
export const ACEPTA_MUSICA = ".mp3,.m4a,.wav";
export const MAXIMO_PISTA_MB = 30;
export const MAXIMO_PISTA_BYTES = MAXIMO_PISTA_MB * 1024 * 1024;
export const DURACION_MIN_PISTA_S = 5;
export const DURACION_MAX_PISTA_S = 15 * 60;

/** Una pista como la dan GET y POST /api/marca/musica (sin ruta del disco). */
export interface PistaPublica {
  id: string;
  nombre: string;
  duracion_s: number;
  creado_en: string;
  /** Fase 7 · R3: pulso medido una vez (motores/reelkit/ritmo.py); null si no tiene pulso claro. Solo en GET. */
  bpm?: number | null;
  /** Fase 7 · R7: energía de la pista (la mide ritmo.py); null si no se midió. Solo en GET. */
  energia?: Energia | null;
}

/** Distancia de tempo en octavas, contando que 60 y 120 bpm van al mismo pulso (doble o mitad). */
function distanciaTempo(a: number, b: number): number {
  return Math.min(...[1, 2, 0.5].map((k) => Math.abs(Math.log2((a * k) / b))));
}

/** Hasta qué distancia de tempo (en octavas, ~5 %) dos pistas cuentan como «de ritmo parecido» para desempatar. */
const TEMPO_PARECIDO = 0.07;

/**
 * Fase 7 · R3: la pista de la marca con el ritmo más parecido al del reel original (doble o mitad cuentan como iguales).
 * R7: con la energía del original (baja, media o alta), entre las de tempo parecido a la mejor gana la de energía más cercana (las
 * pistas sin energía, detrás). null sin bpm del original o sin pistas medidas. Solo es una propuesta: la persona elige.
 */
export function pistaRecomendada<P extends { id: string; bpm?: number | null; energia?: Energia | null }>(
  bpmOriginal: number | null | undefined,
  pistas: readonly P[],
  energiaOriginal?: Energia | null,
): P | null {
  if (!bpmOriginal || !(bpmOriginal > 0)) return null;
  let mejor: P | null = null;
  for (const p of pistas) {
    if (!p.bpm || !(p.bpm > 0)) continue;
    if (!mejor || distanciaTempo(p.bpm, bpmOriginal) < distanciaTempo(mejor.bpm!, bpmOriginal)) mejor = p;
  }
  const nivel = (e: unknown) => ENERGIAS.indexOf(e as Energia); // -1 si no es una etiqueta
  if (!mejor || nivel(energiaOriginal) < 0) return mejor;
  const limite = distanciaTempo(mejor.bpm!, bpmOriginal) + TEMPO_PARECIDO;
  const lejania = (p: P) => (nivel(p.energia) < 0 ? Infinity : Math.abs(nivel(p.energia) - nivel(energiaOriginal)));
  for (const p of pistas) {
    if (p.bpm && p.bpm > 0 && distanciaTempo(p.bpm, bpmOriginal) <= limite && lejania(p) < lejania(mejor)) mejor = p;
  }
  return mejor;
}

/** Duración en m:ss (6,4 s → «0:06»; 125 s → «2:05»). */
export function duracionPista(s: number): string {
  const total = Math.max(0, Math.round(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
