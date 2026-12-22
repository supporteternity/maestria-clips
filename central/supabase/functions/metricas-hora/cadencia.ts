// Cadencia de lectura de métricas por edad del post (B5, V2-FR-040). Copia de app/src/lib/cadencia-metricas.ts; las dos
// pasan la misma tabla (app/src/lib/cadencia-casos.json). Diseño: docs/superpowers/specs/2026-12-21-b5-cadencia-metricas-design.md.
// Portado de coollabsio/shoutrrr, `app/Services/Metrics/MetricsCaptureCadence.php` y `config/metrics.php` (Apache-2.0).
// Modificado: TypeScript, sigue midiendo pasadas 168 h, hitos de 23 h y de cierre de mes, racha calculada a partir de las
// lecturas. Aviso y cambios en LICENCIA-cadencia.md. Sin dependencias ni fecha del sistema: todo entra por parámetro.

export const BANDAS = [
  { hasta_h: 6, min: 60 },
  { hasta_h: 24, min: 180 },
  { hasta_h: 72, min: 720 },
  { hasta_h: Infinity, min: 1440 },
];
export const TOPE_RACHA = 3; // ×2³ = ×8
export const MARGEN_MIN = 5; // una pasada que llega hasta 5 min antes ya la lee
export const HITO_24H_H = 23;
export const VENTANA_CIERRE_MES_H = 2;

const H = 3_600_000;
const MIN = 60_000;

export interface LecturaCadencia {
  leida_en: string;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  compartidos: number | null;
  guardados: number | null;
}

/** Minutos hasta la siguiente lectura. Nunca «no volver a leer» por edad: los pagos cobran lo ganado en el mes. */
export function proximaLectura(edadHoras: number, rachaSinCambios: number): number {
  // NaN y negativos → 0; Infinity se queda en la última banda y en el tope de la racha.
  const edad = edadHoras > 0 ? edadHoras : 0;
  const racha = rachaSinCambios > 0 ? Math.floor(rachaSinCambios) : 0;
  const base = (BANDAS.find((b) => edad < b.hasta_h) ?? BANDAS[BANDAS.length - 1]).min;
  return base * 2 ** Math.min(racha, TOPE_RACHA);
}

const iguales = (a: LecturaCadencia, b: LecturaCadencia) =>
  a.vistas === b.vistas && a.likes === b.likes && a.comentarios === b.comentarios && a.compartidos === b.compartidos && a.guardados === b.guardados;

/** Pares seguidos «sin cambios» desde la más reciente (lecturas[0]), con tope TOPE_RACHA. La retención no cuenta. */
export function rachaSinCambios(lecturas: readonly LecturaCadencia[]): number {
  let n = 0;
  while (n < TOPE_RACHA && n + 1 < lecturas.length && iguales(lecturas[n], lecturas[n + 1])) n++;
  return n;
}

/** ISO de la próxima lectura; null = toca ya (nunca leída). `lecturas`: las 4 últimas, la más reciente primero. */
export function proximaLecturaEn(publicada_en: string | null, lecturas: readonly LecturaCadencia[]): string | null {
  if (!lecturas.length) return null;
  const u = Date.parse(lecturas[0].leida_en);
  const pub = publicada_en ? Date.parse(publicada_en) : NaN;
  const edad = Number.isFinite(pub) ? (u - pub) / H : 0;
  let t = u + proximaLectura(edad, rachaSinCambios(lecturas)) * MIN;
  // Hitos (§2): «pegando» y ganchos necesitan una lectura en [23, 24) h; el pago, una en las 2 últimas horas del mes UTC.
  const d = new Date(u);
  const hitos = [Number.isFinite(pub) ? pub + HITO_24H_H * H : NaN, Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - VENTANA_CIERRE_MES_H * H];
  for (const h of hitos) if (h > u && h < t) t = h;
  return new Date(t).toISOString();
}

export function toca(proxima: string | null, ahora: Date): boolean {
  return proxima === null || Date.parse(proxima) <= ahora.getTime() + MARGEN_MIN * MIN;
}
