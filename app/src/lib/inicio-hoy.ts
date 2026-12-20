// Inicio local (diseño 2026-12-19-mejoras-plataforma, tanda 1): objetivos de hoy por cuenta, «Toca publicar» (decisión 2:
// hay versiones listas Y alguna cuenta no ha cumplido su meta de hoy), avisos de contenido y de qué vídeo es cada trabajo.
// Lógica pura: Inicio.tsx la alimenta con lo que ya leen /api/cuentas, /api/publicaciones, /api/galeria, /api/brutos y /api/clips.
import { diaLocal } from "./crecimiento";

export type TipoPub = "trial" | "normal";

export interface CuentaConMetas {
  id: string;
  usuario: string;
  meta_reels_dia?: number | null;
  meta_trials_dia?: number | null;
}

export interface PubDeHoy {
  id: string;
  estado: string;
  tipo: string;
  cuenta_social_id?: string;
  publicada_en: string | null;
  carrusel_id?: string | null;
}

export interface MetaTipo {
  tipo: TipoPub;
  meta: number;
  hechas: number;
}

export interface ObjetivoCuenta {
  cuenta_id: string;
  usuario: string;
  metas: MetaTipo[];
  /** Los Reels publicados hoy en la cuenta (los dos tipos), para el desplegable. */
  publicadas: PubDeHoy[];
  cumplida: boolean;
}

/**
 * Una fila por cuenta con alguna meta > 0. Cuenta lo publicado HOY (día local de quien mira) desde la app: publicaciones
 * «publicada» de Reels (no carruseles), por tipo. Las pendientes y fallidas no cuentan.
 */
export function objetivosDeHoy(cuentas: CuentaConMetas[], publicaciones: PubDeHoy[], hoy: string, diaDe: (iso: string) => string = diaLocal): ObjetivoCuenta[] {
  const filas: ObjetivoCuenta[] = [];
  for (const c of cuentas) {
    const pedidas: [TipoPub, number | null | undefined][] = [["trial", c.meta_trials_dia], ["normal", c.meta_reels_dia]];
    const conMeta = pedidas.filter((p): p is [TipoPub, number] => typeof p[1] === "number" && p[1] > 0);
    if (!conMeta.length) continue;
    const publicadas = publicaciones.filter(
      (p) => p.cuenta_social_id === c.id && p.estado === "publicada" && !p.carrusel_id && !!p.publicada_en && diaDe(p.publicada_en) === hoy,
    );
    const metas = conMeta.map(([tipo, meta]) => ({ tipo, meta, hechas: publicadas.filter((p) => p.tipo === tipo).length }));
    filas.push({ cuenta_id: c.id, usuario: c.usuario, metas, publicadas, cumplida: metas.every((m) => m.hechas >= m.meta) });
  }
  return filas;
}

export interface FilaTocaPublicar {
  cuenta_id: string;
  usuario: string;
  tipo: TipoPub;
  faltan: number;
  versiones: number;
  href: string;
}

export interface TocaPublicar {
  /** sin_metas: no hay ninguna; cumplidas: todas hechas hoy; sin_versiones: faltan pero no hay versiones listas; toca: a publicar. */
  estado: "sin_metas" | "cumplidas" | "sin_versiones" | "toca";
  filas: FilaTocaPublicar[];
}

/** Decisión 2 del dueño: toca publicar si hay versiones listas en la cuenta Y su meta de hoy no está cumplida. */
export function tocaPublicar(objetivos: ObjetivoCuenta[], versionesListas: Record<string, number>): TocaPublicar {
  if (!objetivos.length) return { estado: "sin_metas", filas: [] };
  const filas: FilaTocaPublicar[] = [];
  for (const o of objetivos) {
    const versiones = versionesListas[o.cuenta_id] ?? 0;
    if (!versiones) continue;
    for (const m of o.metas) {
      if (m.hechas >= m.meta) continue;
      const q = new URLSearchParams({ cuenta: o.cuenta_id, tipo: m.tipo });
      filas.push({ cuenta_id: o.cuenta_id, usuario: o.usuario, tipo: m.tipo, faltan: m.meta - m.hechas, versiones, href: `/publicar?${q}` });
    }
  }
  if (filas.length) return { estado: "toca", filas };
  return { estado: objetivos.every((o) => o.cumplida) ? "cumplidas" : "sin_versiones", filas: [] };
}

export interface BrutoNombre {
  nombre: string | null;
  creado_en: string;
}

/** De qué vídeo es un trabajo (por `dominio.clip_id` o `dominio.bruto_id`) y a dónde lleva su enlace. */
export function destinoTrabajo(
  t: { tipo: string; dominio?: Record<string, unknown> | null },
  brutos: ({ id: string } & BrutoNombre)[],
  clips: { id: string; bruto_id?: string }[],
): { bruto: ({ id: string } & BrutoNombre) | null; href: string | null } {
  const d = t.dominio ?? {};
  const texto = (k: string) => (typeof d[k] === "string" ? (d[k] as string) : null);
  const clip = texto("clip_id");
  const brutoId = texto("bruto_id") ?? (clip ? (clips.find((c) => c.id === clip)?.bruto_id ?? null) : null);
  const bruto = brutos.find((b) => b.id === brutoId) ?? null;
  if (clip) return { bruto, href: `/versiones?clip=${encodeURIComponent(clip)}` };
  if (brutoId) return { bruto, href: "/videos" };
  if (texto("validar_estilo_id") || texto("estilo_id")) return { bruto: null, href: "/estilos" };
  return { bruto: null, href: null };
}

export interface AvisoContenido {
  tipo: "ediciones" | "versiones";
  bruto: BrutoNombre;
  n: number;
  href: string;
}

/**
 * Por vídeo (GET /api/galeria): «ya tiene N ediciones listas» (clips editados sin versiones; al primero) y «tiene versiones
 * listas para publicar» (clips con versiones sin publicar; N = clips, al primero).
 */
export function avisosContenido(galeria: ({ nombre: string | null; creado_en: string; clips: { id: string; estado: string; ediciones: number }[] })[]): AvisoContenido[] {
  const avisos: AvisoContenido[] = [];
  for (const b of galeria) {
    const bruto = { nombre: b.nombre, creado_en: b.creado_en };
    const editados = b.clips.filter((c) => c.estado === "editado" && c.ediciones > 0);
    if (editados.length) avisos.push({ tipo: "ediciones", bruto, n: editados.reduce((s, c) => s + c.ediciones, 0), href: `/versiones?clip=${encodeURIComponent(editados[0].id)}` });
    const conVersiones = b.clips.filter((c) => c.estado === "versiones");
    if (conVersiones.length) avisos.push({ tipo: "versiones", bruto, n: conVersiones.length, href: `/versiones?clip=${encodeURIComponent(conVersiones[0].id)}` });
  }
  return avisos;
}
