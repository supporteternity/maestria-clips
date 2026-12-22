// Cálculos puros de Competencia (diseño 2026-12-18 §3.2). Sin base ni red: se prueban en pruebas/lib/competencia-calculos.test.ts.

const H48 = 48 * 3600 * 1000;

/**
 * Mediana de las vistas de una cuenta: reels con vistas > 0 y publicados hace más de 48 h (o sin fecha). Si quedan
 * menos de 3, se usan todos los que tienen vistas. Sin ninguno → null. Mediana y no media: un solo éxito no la infla.
 */
export function medianaVistas(videos: { vistas: number | null; publicado_en: string | null }[], ahora: Date): number | null {
  const conVistas = videos.filter((v): v is { vistas: number; publicado_en: string | null } => v.vistas !== null && v.vistas > 0);
  // Una fecha que no se puede leer (NaN) cuenta como desconocida.
  const maduros = conVistas.filter((v) => {
    const t = v.publicado_en ? Date.parse(v.publicado_en) : NaN;
    return Number.isNaN(t) || ahora.getTime() - t > H48;
  });
  const n = (maduros.length >= 3 ? maduros : conVistas).map((v) => v.vistas).sort((a, b) => a - b);
  if (!n.length) return null;
  const m = n.length >> 1;
  return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2;
}

/** Veces sobre la media, a 2 decimales; null sin vistas o sin media. */
export function vecesSobre(vistas: number | null, media: number | null): number | null {
  if (vistas === null || !media) return null;
  return Math.round((vistas / media) * 100) / 100;
}

// B4 · Puntuación de outlier 0–100. Idea de codelasak/openoutlier `src/metrics.js` (viralScore, inBaseline) y de
// ddsky-in/Reel-Radar `src/lib/metrics.ts` (profileOutlier), ambos MIT; reescrito aquí, avisos en LICENCIA-outlier.md.
// Solo se muestra al lado: no cambia la regla de «pegando» (10×) ni el P80.
const H72 = 72 * 3600 * 1000;
export const OUTLIER_MAX_BASE = 30;
// shortcut: mínimo 5 (Reel-Radar pide 10) porque las cuentas propias tienen pocos reels; calibrar con datos reales.
export const OUTLIER_MIN_BASE = 5;

export interface PostOutlier {
  id: string;
  vistas: number | null;
  publicado_en: string | null;
  fijado?: boolean;
}

/**
 * 50 + 25·log2(vistas / mediana), recortado a 0–100 y redondeado: igual que la mediana = 50, el doble = 75, ×4 = 100.
 * La base son los hasta 30 posts ANTERIORES al puntuado (nunca posteriores) de la misma cuenta (quien llama filtra),
 * sin fijados, con vistas > 0 y con más de 72 h. Con menos de 5, sin fecha o sin vistas (null o 0) → null.
 */
export function puntuacionOutlier(post: PostOutlier, cuenta: PostOutlier[], ahora: Date): number | null {
  const t = post.publicado_en ? Date.parse(post.publicado_en) : NaN;
  if (!post.vistas || Number.isNaN(t)) return null; // 0 vistas = aún sin dato (recién publicado)
  const base = cuenta
    .map((o) => ({ o, t: o.publicado_en ? Date.parse(o.publicado_en) : NaN }))
    .filter(({ o, t: to }) => o.id !== post.id && !o.fijado && o.vistas !== null && o.vistas > 0 && to < t && ahora.getTime() - to >= H72)
    .sort((a, b) => b.t - a.t)
    .slice(0, OUTLIER_MAX_BASE)
    .map(({ o }) => ({ vistas: o.vistas, publicado_en: null }));
  if (base.length < OUTLIER_MIN_BASE) return null;
  const mediana = medianaVistas(base, ahora)!;
  return Math.min(100, Math.max(0, Math.round(50 + 25 * Math.log2(post.vistas / mediana))));
}
