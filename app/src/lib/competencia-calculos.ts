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
