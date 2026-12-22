// Pantalla Reels (diseño 2026-12-14-pantalla-reels): cálculos puros, sin base (se usan en el navegador).
// Un null de Zernio nunca cuenta como 0: queda fuera de sumas y medias.
import { engagement } from "./metricas-graficos";
import { tiron24h } from "./crecimiento";
import { puntuacionOutlier } from "./competencia-calculos";

/** Un reel publicado con su última lectura (null en las métricas si aún no tiene). Lo da GET /api/reels. */
export interface ReelLista {
  id: string;
  version_id: string;
  tipo: "trial" | "normal";
  publicada_en: string | null;
  retirada_en: string | null;
  gancho: string | null;
  formato: string;
  estilo: string | null;
  duracion_s: number | null;
  cuenta: string | null;
  /** La cuenta social (B4): el mismo usuario puede estar en Instagram y en TikTok. */
  cuenta_social_id?: string | null;
  leida_en: string | null;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  compartidos: number | null;
  guardados: number | null;
  /** Vistas de la lectura más reciente de al menos 24 h antes de la última; null si no hay. */
  vistas_hace_24h: number | null;
}

export interface ReelCalculado extends ReelLista {
  /** vistas / media de referencia; null sin vistas o sin media. */
  vsMedia: number | null;
  /** Fracción 0–1; null si no se puede calcular. */
  engagement: number | null;
  /** Vistas ganadas en las últimas 24 h (crecimiento.ts); null si no se sabe. */
  tiron: number | null;
  /** B4: 0–100 frente a la mediana de los reels anteriores de la misma cuenta; null sin base. */
  outlier: number | null;
}

export type FiltroTipo = "todos" | "trial" | "normal";
export type OrdenReels = "recientes" | "vistas" | "engagement" | "vs_media" | "tiron";
export interface CasillaCalor {
  reels: number;
  vistas_media: number | null;
}

export const DIAS_REFERENCIA = 90;
const MS_DIA = 86_400_000;

export function mediaReferencia(reels: ReelLista[], ahora: Date): number | null {
  const desde = ahora.getTime() - DIAS_REFERENCIA * MS_DIA;
  const vistas = reels
    // Solo los que tienen vistas > 0, como en Tú vs Ellos: uno recién publicado (0) hundiría la media.
    .filter((x) => (x.vistas ?? 0) > 0 && x.publicada_en !== null && Date.parse(x.publicada_en) >= desde)
    .map((x) => x.vistas as number);
  if (vistas.length < 2) return null;
  const media = vistas.reduce((s, n) => s + n, 0) / vistas.length;
  return media > 0 ? media : null;
}

const aPost = (x: ReelLista) => ({ id: x.id, vistas: x.vistas, publicado_en: x.publicada_en });

export function conVsMedia(reels: ReelLista[], ahora: Date): ReelCalculado[] {
  const media = mediaReferencia(reels, ahora);
  return reels.map((x) => ({
    ...x,
    vsMedia: x.vistas !== null && media !== null ? x.vistas / media : null,
    engagement: engagement({ ...x, publicacion_id: x.id, leida_en: x.leida_en ?? "" }),
    tiron: tiron24h(x),
    outlier: puntuacionOutlier(aPost(x), reels.filter((o) => o.cuenta_social_id === x.cuenta_social_id && o.cuenta === x.cuenta).map(aPost), ahora),
  }));
}

const media = (ns: number[]) => (ns.length ? ns.reduce((s, n) => s + n, 0) / ns.length : null);

export function resumenReels(reels: ReelCalculado[]) {
  const conVistas = reels.filter((x) => x.vistas !== null);
  const vistas = conVistas.map((x) => x.vistas as number);
  const mejor = [...conVistas].sort((a, b) => (b.vistas as number) - (a.vistas as number))[0];
  return {
    reels: reels.length,
    vistas_total: vistas.length ? vistas.reduce((s, n) => s + n, 0) : null,
    vistas_media: media(vistas),
    engagement_medio: media(reels.map((x) => x.engagement).filter((n): n is number => n !== null)),
    mejor: mejor?.id ?? null,
  };
}

/** Los `n` reels con más vistas (sin null ni 0), con `fraccion` = vistas / las del primero (la barra del ranking). */
export function topReels(reels: ReelCalculado[], n: number): (ReelCalculado & { fraccion: number })[] {
  const con = reels.filter((x) => (x.vistas ?? 0) > 0);
  // A igualdad de vistas, el más reciente primero; luego por id para que el orden no dependa de la entrada.
  con.sort((a, b) => (b.vistas as number) - (a.vistas as number) || (b.publicada_en ?? "").localeCompare(a.publicada_en ?? "") || a.id.localeCompare(b.id));
  const primero = con[0]?.vistas ?? 0;
  return con.slice(0, n).map((x) => ({ ...x, fraccion: (x.vistas as number) / primero }));
}

/** Cuántos reels llegan a ×3 o más de tu media (el contador de «virales» de Arko); null si no hay media. */
export function cuantosTriplican(reels: ReelCalculado[]): number | null {
  if (!reels.some((x) => x.vsMedia !== null)) return null;
  return reels.filter((x) => x.vsMedia !== null && x.vsMedia >= 3).length;
}

/** Franja de 6 h: 0 = 0–6, 1 = 6–12, 2 = 12–18, 3 = 18–24. */
export function franjaDe(hora: number): number {
  return Math.min(3, Math.max(0, Math.floor(hora / 6)));
}

/** Día (lunes = 0 … domingo = 6) y hora en la zona horaria de este equipo. */
export function horaLocal(iso: string): { dia: number; hora: number } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return { dia: (d.getDay() + 6) % 7, hora: d.getHours() };
}

/** 7 filas (lunes a domingo) × 4 franjas. Un reel sin vistas cuenta en `reels` pero no en la media. */
export function mapaCalor(reels: ReelCalculado[], local: (iso: string) => { dia: number; hora: number } | null = horaLocal): CasillaCalor[][] {
  const vistas: number[][][] = Array.from({ length: 7 }, () => Array.from({ length: 4 }, () => []));
  const cuenta = Array.from({ length: 7 }, () => [0, 0, 0, 0]);
  for (const x of reels) {
    const l = x.publicada_en ? local(x.publicada_en) : null;
    if (!l) continue;
    const f = franjaDe(l.hora);
    cuenta[l.dia][f]++;
    if (x.vistas !== null) vistas[l.dia][f].push(x.vistas);
  }
  return cuenta.map((fila, d) => fila.map((n, f) => ({ reels: n, vistas_media: media(vistas[d][f]) })));
}

/** null al final, siempre; a igualdad, el más reciente primero. */
function porNumero(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}
const reciente = (a: ReelLista, b: ReelLista) => (b.publicada_en ?? "").localeCompare(a.publicada_en ?? "") || b.id.localeCompare(a.id);

export function filtrarOrdenar(reels: ReelCalculado[], tipo: FiltroTipo, orden: OrdenReels): ReelCalculado[] {
  const lista = reels.filter((x) => tipo === "todos" || x.tipo === tipo);
  const clave: Record<Exclude<OrdenReels, "recientes">, (x: ReelCalculado) => number | null> = {
    vistas: (x) => x.vistas,
    engagement: (x) => x.engagement,
    vs_media: (x) => x.vsMedia,
    tiron: (x) => x.tiron,
  };
  if (orden === "recientes") return lista.sort(reciente);
  return lista.sort((a, b) => porNumero(clave[orden](a), clave[orden](b)) || reciente(a, b));
}
