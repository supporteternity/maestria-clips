// B5 · Cadencia de lectura de métricas por edad del post (diseño docs/superpowers/specs/2026-12-21-b5-cadencia-metricas-design.md).
// Portado de coollabsio/shoutrrr, `app/Services/Metrics/MetricsCaptureCadence.php` y `config/metrics.php` (Apache-2.0).
// Modificado: TypeScript, sigue midiendo pasadas 168 h, hitos de 23 h y de cierre de mes, racha calculada a partir de
// las lecturas. Aviso y cambios en LICENCIA-cadencia.md. El central lleva una copia literal (metricas-hora/cadencia.ts).
// Pura: sin dependencias ni fecha del sistema; todo entra por parámetro.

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

const MIN_MS = 60_000;
const HORA_MS = 3_600_000;

export interface LecturaCadencia {
  leida_en: string;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  compartidos: number | null;
  guardados: number | null;
}

const limpio = (n: number) => (Number.isNaN(n) || n < 0 ? 0 : n);

/** Minutos hasta la siguiente lectura. Nunca «no volver a leer» por edad: los pagos cobran lo ganado aunque el post sea viejo. */
export function proximaLectura(edadHoras: number, rachaSinCambios: number): number {
  const edad = limpio(edadHoras);
  const racha = Math.floor(limpio(rachaSinCambios));
  const base = (BANDAS.find((b) => edad < b.hasta_h) ?? BANDAS[BANDAS.length - 1]).min;
  return base * 2 ** Math.min(racha, TOPE_RACHA);
}

/** Las dos lecturas tienen las mismas cifras (la retención no cuenta: baila y no indica actividad). */
const sinCambios = (a: LecturaCadencia, b: LecturaCadencia) =>
  a.vistas === b.vistas && a.likes === b.likes && a.comentarios === b.comentarios && a.compartidos === b.compartidos && a.guardados === b.guardados;

/** Pares seguidos sin cambios desde la más reciente (la primera), con tope en TOPE_RACHA. */
export function rachaSinCambios(lecturas: readonly LecturaCadencia[]): number {
  let n = 0;
  while (n < TOPE_RACHA && n + 1 < lecturas.length && sinCambios(lecturas[n], lecturas[n + 1])) n++;
  return n;
}

/** ISO de la próxima lectura; null = toca ya (nunca leída). `lecturas`: las 4 últimas, la más reciente primero. */
export function proximaLecturaEn(publicada_en: string | null, lecturas: readonly LecturaCadencia[]): string | null {
  if (!lecturas.length) return null;
  const u = Date.parse(lecturas[0].leida_en);
  const publicada = publicada_en ? Date.parse(publicada_en) : null;
  const edad = publicada === null ? 0 : (u - publicada) / HORA_MS;
  let t = u + proximaLectura(edad, rachaSinCambios(lecturas)) * MIN_MS;
  // H23: «pegando» y las vistas a 24 h necesitan una lectura dentro de las primeras 24 h.
  if (publicada !== null) {
    const h23 = publicada + HITO_24H_H * HORA_MS;
    if (u < h23) t = Math.min(t, h23);
  }
  // Cierre de mes: el mes en que se paga lo da la hora de la lectura; una en las 2 últimas horas del mes UTC.
  const d = new Date(u);
  const cierre = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - VENTANA_CIERRE_MES_H * HORA_MS;
  if (u < cierre) t = Math.min(t, cierre);
  return new Date(t).toISOString();
}

export function toca(proxima: string | null, ahora: Date): boolean {
  return proxima === null || Date.parse(proxima) <= ahora.getTime() + MARGEN_MIN * MIN_MS;
}
