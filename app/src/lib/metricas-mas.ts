// Métricas: las gráficas de Arko que faltaban (diseño 2026-12-14-metricas-todas-las-graficas). Puro: se calcula en el
// navegador con las lecturas y publicaciones que Métricas ya lee. null = sin dato (nunca se pinta como 0).
import { diaLocal, diaPublicacionDe, fotoDiaria, fotosPorPublicacion, serieCuenta, vistasNuevasPorDia, type FechasPublicacion, type PuntoDia } from "./crecimiento";
import { CLAVES_GRAFICO, ultimaPorVideo, type ClaveGrafico, type LecturaGrafico } from "./metricas-graficos";
import { horaLocal } from "./reels-calculos";

export const CLAVES_INTERACCION = ["likes", "comentarios", "compartidos", "guardados"] as const;
export type ClaveInteraccion = (typeof CLAVES_INTERACCION)[number];
type DiaDe = (iso: string) => string;
interface PubFecha { id: string; publicada_en: string | null }

export type PuntoInteracciones = { dia: string } & Record<ClaveInteraccion, number | null>;

/** Likes, comentarios, compartidos y guardados nuevos de toda la cuenta cada día (los `dias` que acaban en `hoy`). */
export function interaccionesPorDia(lecturas: LecturaGrafico[], hoy: string, dias: number, diaDe: DiaDe = diaLocal, fechas?: FechasPublicacion): PuntoInteracciones[] {
  const series = CLAVES_INTERACCION.map((k) => serieCuenta(lecturas, hoy, dias, diaDe, k, fechas));
  return series[0].map((p, i) => {
    const punto = { dia: p.dia } as PuntoInteracciones;
    CLAVES_INTERACCION.forEach((k, j) => (punto[k] = series[j][i].vistas));
    return punto;
  });
}

/** Cuánto pesa cada tipo de interacción (última lectura de cada reel), de mayor a menor; fuera los que suman 0. */
export function composicion(lecturas: LecturaGrafico[]): { clave: ClaveInteraccion; valor: number; fraccion: number }[] {
  const ultimas = ultimaPorVideo(lecturas);
  const sumas = CLAVES_INTERACCION.map((clave) => ({ clave, valor: ultimas.reduce((s, x) => s + (x[clave] ?? 0), 0) })).filter((x) => x.valor > 0);
  const total = sumas.reduce((s, x) => s + x.valor, 0);
  return sumas.sort((a, b) => b.valor - a.valor).map((x) => ({ ...x, fraccion: x.valor / total }));
}

/** Lunes (0) a domingo (6): vistas medias de los reels publicados ese día (última lectura) y cuántos se publicaron. */
export function porDiaSemana(lecturas: LecturaGrafico[], pubs: PubFecha[], local: (iso: string) => { dia: number; hora: number } | null = horaLocal): { dia: number; media: number | null; n: number }[] {
  const vistas = new Map(ultimaPorVideo(lecturas).map((x) => [x.publicacion_id, x.vistas]));
  const dias = Array.from({ length: 7 }, (_, dia) => ({ dia, suma: 0, conVistas: 0, n: 0 }));
  for (const p of pubs) {
    const l = p.publicada_en ? local(p.publicada_en) : null;
    if (!l) continue;
    dias[l.dia].n++;
    const v = vistas.get(p.id);
    if (v !== null && v !== undefined) {
      dias[l.dia].suma += v;
      dias[l.dia].conVistas++;
    }
  }
  return dias.map((d) => ({ dia: d.dia, media: d.conVistas ? Math.round(d.suma / d.conVistas) : null, n: d.n }));
}

/** Vistas de cada reel (última lectura) en orden de publicación, con la media de ese y los 2 anteriores. */
export function tendenciaReels(lecturas: LecturaGrafico[], pubs: PubFecha[]): { publicacion_id: string; vistas: number; media3: number }[] {
  const vistas = new Map(ultimaPorVideo(lecturas).map((x) => [x.publicacion_id, x.vistas]));
  const orden = pubs
    .filter((p): p is PubFecha & { publicada_en: string } => !!p.publicada_en && typeof vistas.get(p.id) === "number")
    .sort((a, b) => a.publicada_en.localeCompare(b.publicada_en) || a.id.localeCompare(b.id));
  return orden.map((p, i) => {
    const ventana = orden.slice(Math.max(0, i - 2), i + 1).map((q) => vistas.get(q.id) as number);
    return { publicacion_id: p.id, vistas: vistas.get(p.id) as number, media3: Math.round(ventana.reduce((a, b) => a + b, 0) / ventana.length) };
  });
}

/** Un reel día a día: vistas nuevas e interacciones nuevas (suma de los tipos con dato; null si ninguno lo tiene). */
export function diaADiaReel(lecturas: LecturaGrafico[], publicacion_id: string, diaDe: DiaDe = diaLocal, fechas?: FechasPublicacion): { dia: string; vistas: number | null; interacciones: number | null }[] {
  const propias = lecturas.filter((x) => x.publicacion_id === publicacion_id);
  const desde = diaPublicacionDe(fechas, publicacion_id, diaDe);
  const nuevas = (k: ClaveGrafico) => new Map(vistasNuevasPorDia(fotoDiaria(propias, publicacion_id, diaDe, k), desde).map((p) => [p.dia, p.vistas]));
  const vistas = nuevas("vistas");
  const inter = CLAVES_INTERACCION.map(nuevas);
  const dias = [...new Set([...vistas.keys(), ...inter.flatMap((m) => [...m.keys()])])].sort();
  return dias.map((dia) => {
    const partes = inter.map((m) => m.get(dia)).filter((n): n is number => n !== undefined);
    return { dia, vistas: vistas.get(dia) ?? null, interacciones: partes.length ? partes.reduce((a, b) => a + b, 0) : null };
  });
}

/** Cada métrica del reel (última lectura) frente a la media de tus reels que tienen dato en ella. */
export function reelVsMedia(lecturas: LecturaGrafico[], publicacion_id: string): { clave: ClaveGrafico; reel: number | null; media: number | null }[] {
  const ultimas = ultimaPorVideo(lecturas);
  const este = ultimas.find((x) => x.publicacion_id === publicacion_id);
  return CLAVES_GRAFICO.map((clave) => {
    const con = ultimas.map((x) => x[clave]).filter((n): n is number => n !== null);
    return { clave, reel: este?.[clave] ?? null, media: con.length ? Math.round((con.reduce((a, b) => a + b, 0) / con.length) * 10) / 10 : null };
  });
}

/** Vistas acumuladas por día de un reel (la mini gráfica de su tarjeta). */
export function miniSerie(lecturas: LecturaGrafico[], publicacion_id: string, diaDe: DiaDe = diaLocal): { dia: string; valor: number }[] {
  return fotoDiaria(lecturas, publicacion_id, diaDe).map((p) => ({ dia: p.dia, valor: p.vistas }));
}

/** Las mini gráficas de todos los reels en una pasada (para la rejilla de Reels: O(lecturas), no una pasada por tarjeta). */
export function miniSeries(lecturas: LecturaGrafico[], diaDe: DiaDe = diaLocal): Map<string, { dia: string; valor: number }[]> {
  const res = new Map<string, { dia: string; valor: number }[]>();
  for (const [pub, fotos] of fotosPorPublicacion(lecturas, diaDe)) res.set(pub, fotos.map((p: PuntoDia) => ({ dia: p.dia, valor: p.vistas })));
  return res;
}

/**
 * A5: las mejores horas de Zernio (día 0 = lunes y hora en UTC) en la zona de este equipo, de más a menos interacción
 * media, como mucho `n`. Se pasan por una fecha de esta semana para que el cambio de hora sea el de ahora.
 */
export function horasLocales<T extends { dia: number; hora: number; interaccion: number }>(horas: T[], ahora: Date = new Date(), local: (iso: string) => { dia: number; hora: number } | null = horaLocal, n = 5): T[] {
  const lunes = Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate() - ((ahora.getUTCDay() + 6) % 7));
  return horas
    .flatMap((h) => {
      const l = local(new Date(lunes + (h.dia * 24 + h.hora) * 3_600_000).toISOString());
      return l ? [{ ...h, ...l }] : [];
    })
    .sort((a, b) => b.interaccion - a.interaccion)
    .slice(0, n);
}
