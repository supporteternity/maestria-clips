// Front fácil, Fase 5 (Estilos): lógica de pantalla sin React ni Node, para probarla sola.
import type { OrigenEstilo } from "./estilo-enlace-ui";

/** Las fases de «Analizando» (maqueta v3, analizar()); la última es la prueba en un vídeo tuyo (muestra + validar). */
export const FASES_ANALISIS = ["est3.fase_descargar", "est3.fase_cortes", "est3.fase_sonidos", "est3.fase_letra", "est3.fase_probar"] as const;
/** B2 · «Desde un vídeo mío»: el motor estilo_local solo mide cortes y color; luego, la prueba. */
export const FASES_LOCAL = ["est3.fase_cortes", "est3.fase_probar"] as const;

// Pasos que escribe analizarReel (lib/estilo-enlace.ts) con ctx.avisar.
const FASE_DEL_PASO: Record<string, number> = {
  "pidiendo el reel": 0,
  descargando: 0,
  // Fase 7 (réplica fiel): se transcribe antes de medir, porque analisis_reel usa las palabras (ráfagas de subtítulo).
  transcribiendo: 1,
  "midiendo cortes y sonidos": 2, // motor analisis_reel: cortes, zooms, golpes y pulso
  "sacando fotogramas": 2, // fotogramas, silencios del audio
  "analizando con Claude": 3,
  "comprobando el estilo": 3,
};

/** Índice de la fase en curso del trabajo `estilo_enlace` (0–3); 4 cuando el análisis ha terminado (toca probarlo). */
export function faseDelAnalisis(t: { estado: string; paso?: string | null; progreso?: number } | null): number {
  if (!t) return 0;
  if (t.estado === "hecho") return 4;
  if (t.paso && t.paso in FASE_DEL_PASO) return FASE_DEL_PASO[t.paso];
  const p = t.progreso ?? 0;
  return p < 0.25 ? 0 : p < 0.4 ? 1 : p < 0.6 ? 2 : 3;
}

/** El estado de un estilo en una palabra (Listo / Preparando / Con fallo). `ocupado`: se está validando ahora. */
export function palabraEstado(estado: string, ocupado = false): { clave: "est3.listo" | "est3.preparando" | "est3.con_fallo"; clase: "ok" | "aviso" | "mal" } {
  if (ocupado) return { clave: "est3.preparando", clase: "aviso" };
  if (estado === "validado") return { clave: "est3.listo", clase: "ok" };
  if (estado === "roto") return { clave: "est3.con_fallo", clase: "mal" };
  return { clave: "est3.preparando", clase: "aviso" };
}

export interface FilaCopiado {
  que: string;
  detalle: string | null;
  tiempo_s: number | null;
  estado: "igual" | "parecido" | "no";
}

/** Lo que se copió del reel, en una sola lista: Igual, Parecido (y cómo) y No (y por qué). */
export function filasCopiado(o: Pick<OrigenEstilo, "copiado" | "aproximado" | "no_copiado">): FilaCopiado[] {
  return [
    ...o.copiado.map((p) => ({ que: p.que, detalle: null, tiempo_s: p.tiempo_s, estado: "igual" as const })),
    ...o.aproximado.map((p) => ({ que: p.que, detalle: p.como ?? null, tiempo_s: p.tiempo_s, estado: "parecido" as const })),
    ...o.no_copiado.map((p) => ({ que: p.que, detalle: p.por_que ?? null, tiempo_s: p.tiempo_s, estado: "no" as const })),
  ];
}
