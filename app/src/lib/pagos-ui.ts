// F5b (v2): ayudas puras de metas diarias, pagos por mes y Ajustes globales. Las usan la interfaz y las rutas
// /api/central/{pagos,metas,ajustes-globales}. Sin dependencias de servidor.

export interface Metas {
  clips: number;
  trials: number;
  meta_clips: number;
  meta_trials: number;
}

export interface Falta {
  faltan_clips: number;
  faltan_trials: number;
  /** Lo hecho sobre la meta, 0–100 (la barra `prog` del aviso). */
  pct_clips: number;
  pct_trials: number;
}

const pct = (hecho: number, meta: number) => (meta > 0 ? Math.max(0, Math.min(100, Math.round((hecho / meta) * 100))) : 100);

/** Lo que falta para la meta de hoy; null si no falta nada (entonces el aviso no sale). */
export function avisoMeta(m: Metas): Falta | null {
  const faltan_clips = Math.max(0, m.meta_clips - m.clips);
  const faltan_trials = Math.max(0, m.meta_trials - m.trials);
  if (!faltan_clips && !faltan_trials) return null;
  return { faltan_clips, faltan_trials, pct_clips: pct(m.clips, m.meta_clips), pct_trials: pct(m.trials, m.meta_trials) };
}

/** «AAAA-MM» o «AAAA-MM-DD» → «AAAA-MM-01»; null si no es un mes válido. */
export function mesValido(texto: unknown): string | null {
  if (typeof texto !== "string") return null;
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(texto.trim());
  if (!m) return null;
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) return null;
  return `${m[1]}-${m[2]}-01`;
}

/** Los últimos `n` meses (en UTC, como el central), el actual primero. */
export function mesesRecientes(ahora: Date = new Date(), n = 12): string[] {
  const salida: string[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - i, 1));
    salida.push(d.toISOString().slice(0, 10));
  }
  return salida;
}

/** ¿Ha acabado ya ese mes? Solo un mes acabado se puede cerrar. */
export function mesAcabado(mes: string, ahora: Date = new Date()): boolean {
  return mes < mesesRecientes(ahora, 1)[0];
}

/** «Diciembre 2026» / «December 2026». */
export function nombreMes(mes: string, idioma: string): string {
  const d = new Date(`${mes}T12:00:00Z`);
  const t = d.toLocaleDateString(idioma === "en" ? "en-GB" : "es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).replace(" de ", " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const local = (idioma: string) => (idioma === "en" ? "en-US" : "es-ES");

/** Importe como en la maqueta: «$3,50». La app no mueve dinero: solo lo enseña. */
export function dinero(v: number, idioma: string): string {
  return "$" + v.toLocaleString(local(idioma), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" } as Intl.NumberFormatOptions);
}

export function numero(v: number, idioma: string): string {
  return v.toLocaleString(local(idioma), { useGrouping: "always" } as Intl.NumberFormatOptions);
}

export const UBICACIONES = ["por_cuenta", "global"] as const;
export type Ubicacion = (typeof UBICACIONES)[number];

export interface AjustesGlobales {
  tarifa_por_mil: number;
  umbral_pegando: number;
  meta_clips_dia: number;
  meta_trials_dia: number;
  ubicacion_modo: Ubicacion;
  trials_cuentan_pago: boolean;
}

export type CampoAjuste = keyof AjustesGlobales;

/**
 * C4: la ubicación de todas las cuentas en modo 'global' (`ajuste_global.ubicacion_global` del central, el mismo
 * formato que `cuenta_social.ubicacion`). Va aparte de AjustesGlobales: no es un campo del formulario que se valida,
 * se elige de la lista de ubicaciones y la ruta la manda al central como objeto.
 */
export interface UbicacionGlobal {
  id: string;
  ciudad: string;
  estado: string | null;
  pais: string;
  codigo: string | null;
  latitud: number;
  longitud: number;
}

/** Lo que devuelve GET /api/central/ajustes-globales: los ajustes y la ubicación global (null = sin elegir). */
export interface AjustesLeidos extends AjustesGlobales {
  ubicacion_global: UbicacionGlobal | null;
}

/**
 * Cuerpo de PUT /api/central/ajustes-globales: los ajustes validados y, solo si cambió, `ubicacion_global_id`
 * (null = quitarla). Si no cambió no se manda: la elegida puede venir de otro equipo y no estar en esta base.
 */
export function cuerpoAjustesGlobales(valores: AjustesGlobales, inicial: string | null, elegida: string): Record<string, unknown> {
  const nueva = elegida || null;
  return nueva === inicial ? { ...valores } : { ...valores, ubicacion_global_id: nueva };
}

function aNumero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v.trim().replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/** Valida el cuerpo de PUT /api/central/ajustes-globales (y el formulario). Tarifa con decimales; el resto, enteros ≥ 0. */
export function validarAjustesGlobales(c: Record<string, unknown>): { ok: true; valores: AjustesGlobales } | { ok: false; campo: CampoAjuste } {
  const tarifa = aNumero(c.tarifa_por_mil);
  if (tarifa === null || tarifa < 0 || tarifa > 1_000_000) return { ok: false, campo: "tarifa_por_mil" };
  const enteros: Partial<Record<CampoAjuste, number>> = {};
  for (const campo of ["umbral_pegando", "meta_clips_dia", "meta_trials_dia"] as const) {
    const n = aNumero(c[campo]);
    if (n === null || n < 0 || !Number.isInteger(n) || n > 2_000_000_000) return { ok: false, campo };
    enteros[campo] = n;
  }
  if (!UBICACIONES.includes(c.ubicacion_modo as Ubicacion)) return { ok: false, campo: "ubicacion_modo" };
  if (typeof c.trials_cuentan_pago !== "boolean") return { ok: false, campo: "trials_cuentan_pago" };
  return {
    ok: true,
    valores: {
      tarifa_por_mil: tarifa,
      umbral_pegando: enteros.umbral_pegando!,
      meta_clips_dia: enteros.meta_clips_dia!,
      meta_trials_dia: enteros.meta_trials_dia!,
      ubicacion_modo: c.ubicacion_modo as Ubicacion,
      trials_cuentan_pago: c.trials_cuentan_pago,
    },
  };
}
