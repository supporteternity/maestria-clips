// F5b (v2): pagos por clipper y mes, metas de hoy y Ajustes globales contra el central, con el JWT de la persona.
// El cálculo y los permisos de verdad están en el central (migración 20261216006700_pagos.sql y su RLS); aquí solo se
// llama, se junta con los nombres y se traducen los errores. La app no mueve dinero.
import { ErrorApiLocal } from "../api";
import { puede } from "../permisos";
import { crearClienteCentral } from "./cliente";
import { clienteActivoDe } from "./clientes";
import type { SesionRuta } from "./ruta";
import type { Rol } from "./tipos";
import type Database from "better-sqlite3";
import { existeUbicacion } from "../ubicaciones";
import { ubicacionLocal, type UbicacionCentral } from "./cuentas-central";
import { avisoMeta, mesValido, mesAcabado, validarAjustesGlobales, type AjustesLeidos, type Falta, type Metas } from "../pagos-ui";

interface ErrorCentral {
  message?: string;
  code?: string;
}

/** Error del central → error de la API local (42501 = sin permiso, 22023 = dato no válido, P0002 = no existe). */
function traducir(e: ErrorCentral): ErrorApiLocal {
  if (e.code === "42501") return new ErrorApiLocal("sin_permiso", "No tienes permiso para hacer esto.", 403, { mensaje_en: "You don't have permission to do this." });
  if (e.code === "22023") return new ErrorApiLocal("datos_invalidos", e.message || "Ese dato no es válido.", 400, { mensaje_en: "That value is not valid." });
  if (e.code === "P0002") return new ErrorApiLocal("no_encontrado", "Ese pago no existe.", 404, { mensaje_en: "That payment does not exist." });
  return new ErrorApiLocal("sin_conexion", `No puedo hablar con el servidor central${e.message ? ` (${e.message})` : ""}.`, 503, {
    mensaje_en: "I can't reach the central server.",
  });
}

/** Cliente activo y rol de la sesión; sin cliente elegido, 409 como el resto de rutas. */
export function contexto(s: SesionRuta): { cliente: string; rol: Rol | null } {
  const c = clienteActivoDe(s.db, s.tokenLocal);
  if (!c?.cliente_activo) {
    throw new ErrorApiLocal("sin_cliente", "Elige primero un cliente.", 409, { mensaje_en: "Choose a client first." });
  }
  return { cliente: c.cliente_activo, rol: c.rol_activo };
}

export function exigirMes(texto: unknown): string {
  const mes = mesValido(texto);
  if (!mes) throw new ErrorApiLocal("datos_invalidos", "Elige un mes válido (AAAA-MM).", 400, { mensaje_en: "Choose a valid month (YYYY-MM).", campo: "mes" });
  return mes;
}

export interface FilaPago {
  id: string;
  clipper_id: string;
  nombre: string;
  vistas: number;
  publicaciones: number;
  tarifa_por_mil: number;
  importe: number;
  estado: "abierto" | "cerrado" | "pagado";
}

export interface DatosPagos {
  mes: string;
  filas: FilaPago[];
  /** La tarifa del mes: la fijada si está cerrado; si no, la vigente. */
  tarifa: number;
  total_vistas: number;
  total_importe: number;
  trials_cuentan: boolean;
  cerrado: boolean;
  puede_cerrar: boolean;
  puede_marcar: boolean;
}

async function leerAjustes(token: string): Promise<AjustesLeidos> {
  const r = await crearClienteCentral(token)
    .from("ajuste_global")
    .select("tarifa_por_mil, umbral_pegando, meta_clips_dia, meta_trials_dia, ubicacion_modo, trials_cuentan_pago, ubicacion_global")
    .eq("id", "global")
    .maybeSingle();
  if (r.error) throw traducir(r.error);
  const a = r.data as Record<string, unknown> | null;
  if (!a) throw traducir({ message: "sin ajuste_global" });
  return {
    tarifa_por_mil: Number(a.tarifa_por_mil),
    umbral_pegando: Number(a.umbral_pegando),
    meta_clips_dia: Number(a.meta_clips_dia),
    meta_trials_dia: Number(a.meta_trials_dia),
    ubicacion_modo: a.ubicacion_modo as AjustesLeidos["ubicacion_modo"],
    trials_cuentan_pago: !!a.trials_cuentan_pago,
    ubicacion_global: ubicacionLocal((a.ubicacion_global ?? null) as UbicacionCentral | null, "global"),
  };
}

/** Recalcula el mes en el central (solo toca lo abierto) y devuelve las filas que la RLS deja ver en este cliente. */
export async function leerPagos(token: string, cliente: string, mes: string, rol: Rol | null): Promise<DatosPagos> {
  const c = crearClienteCentral(token);
  const calc = (await c.rpc("calcular_pagos", { mes })) as { error: ErrorCentral | null };
  if (calc.error) throw traducir(calc.error);
  const r = await c
    .from("pago_mes")
    .select("id, clipper_id, vistas, publicaciones, tarifa_por_mil, importe, estado")
    .eq("cliente_id", cliente)
    .eq("mes", mes)
    .is("eliminado_en", null);
  if (r.error) throw traducir(r.error);
  const filas = (r.data ?? []) as Omit<FilaPago, "nombre">[];
  const nombres = new Map<string, string>();
  if (filas.length) {
    const p = await c.from("persona").select("id, nombre").in("id", [...new Set(filas.map((f) => f.clipper_id))]);
    for (const x of (p.data ?? []) as { id: string; nombre: string }[]) nombres.set(x.id, x.nombre);
  }
  const ajustes = await leerAjustes(token);
  const lista: FilaPago[] = filas
    .map((f) => ({
      id: f.id,
      clipper_id: f.clipper_id,
      nombre: nombres.get(f.clipper_id) ?? "—",
      vistas: Number(f.vistas),
      publicaciones: Number(f.publicaciones ?? 0),
      tarifa_por_mil: Number(f.tarifa_por_mil),
      importe: Number(f.importe),
      estado: f.estado,
    }))
    .sort((a, b) => b.importe - a.importe || a.nombre.localeCompare(b.nombre, "es"));
  const cerrado = lista.length > 0 && lista.every((f) => f.estado !== "abierto");
  const configura = puede(rol, "metas_pagos_configurar");
  return {
    mes,
    filas: lista,
    tarifa: cerrado ? lista[0].tarifa_por_mil : ajustes.tarifa_por_mil,
    total_vistas: lista.reduce((a, f) => a + f.vistas, 0),
    total_importe: Math.round(lista.reduce((a, f) => a + f.importe, 0) * 100) / 100,
    trials_cuentan: ajustes.trials_cuentan_pago,
    cerrado,
    puede_cerrar: configura && !cerrado && mesAcabado(mes),
    puede_marcar: configura,
  };
}

export async function cerrarMes(token: string, mes: string): Promise<void> {
  const r = (await crearClienteCentral(token).rpc("cerrar_mes", { mes })) as { error: ErrorCentral | null };
  if (r.error) throw traducir(r.error);
}

export async function marcarPagado(token: string, pago: string): Promise<void> {
  const r = (await crearClienteCentral(token).rpc("marcar_pagado", { pago })) as { error: ErrorCentral | null };
  if (r.error) throw traducir(r.error);
}

/** Metas de hoy de la persona (globales) y lo que le falta. */
export async function metasHoy(token: string, persona: string, zona: string): Promise<Metas & { falta: Falta | null }> {
  const r = (await crearClienteCentral(token).rpc("metas_hoy", { persona, zona })) as { data: unknown; error: ErrorCentral | null };
  if (r.error) throw traducir(r.error);
  const f = (Array.isArray(r.data) ? r.data[0] : r.data) as Partial<Metas> | null;
  const m: Metas = { clips: Number(f?.clips ?? 0), trials: Number(f?.trials ?? 0), meta_clips: Number(f?.meta_clips ?? 0), meta_trials: Number(f?.meta_trials ?? 0) };
  return { ...m, falta: avisoMeta(m) };
}

/** Meta por persona (diseño 2026-12-19): entero 0–1000 o null (= la global). */
function metaValida(v: unknown, campo: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1000) return v;
  throw new ErrorApiLocal("datos_invalidos", "La meta va de 0 a 1000 al día (vacía = la global).", 400, {
    mensaje_en: "The goal goes from 0 to 1000 a day (empty = the global one).", campo,
  });
}

function personaValida(v: unknown): string {
  if (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v)) return v;
  throw new ErrorApiLocal("datos_invalidos", "Falta la persona.", 400, { mensaje_en: "The person is missing.", campo: "persona_id" });
}

/** Fija la meta propia de una persona (los dos null la quitan). Quién puede, lo decide el central (42501 → 403). */
export async function fijarMetaPersona(token: string, persona: unknown, clips: unknown, trials: unknown): Promise<void> {
  const args = { persona: personaValida(persona), clips: metaValida(clips, "meta_clips_dia"), trials: metaValida(trials, "meta_trials_dia") };
  const r = (await crearClienteCentral(token).rpc("fijar_meta_persona", args)) as { error: ErrorCentral | null };
  if (r.error) throw traducir(r.error);
}

export interface MetaPersona {
  meta_clips_dia: number | null;
  meta_trials_dia: number | null;
  global_clips: number;
  global_trials: number;
}

/** La meta propia de una persona (null = no tiene; la RLS solo deja verla a quien puede fijarla) y la global. */
export async function leerMetaPersona(token: string, persona: unknown): Promise<MetaPersona> {
  const id = personaValida(persona);
  const c = crearClienteCentral(token);
  const [p, g] = (await Promise.all([
    c.from("meta_persona").select("meta_clips_dia, meta_trials_dia").eq("persona_id", id).maybeSingle(),
    c.from("ajuste_global").select("meta_clips_dia, meta_trials_dia").eq("id", "global").maybeSingle(),
  ])) as { data: { meta_clips_dia: number | null; meta_trials_dia: number | null } | null; error: ErrorCentral | null }[];
  if (p.error) throw traducir(p.error);
  if (g.error) throw traducir(g.error);
  return {
    meta_clips_dia: p.data?.meta_clips_dia ?? null,
    meta_trials_dia: p.data?.meta_trials_dia ?? null,
    global_clips: Number(g.data?.meta_clips_dia ?? 0),
    global_trials: Number(g.data?.meta_trials_dia ?? 0),
  };
}

export { leerAjustes as leerAjustesGlobales };

/**
 * Guarda los Ajustes globales. Solo el superadmin (lo repite la RLS: si no deja, no vuelve ninguna fila → 403).
 * C4: con `ubicacion_global_id` en el cuerpo (una ubicación de esta base, o null para quitarla) guarda también la
 * ubicación global en el central, como objeto con el formato de `cuenta_social.ubicacion`; sin la clave, no la toca.
 */
export async function guardarAjustesGlobales(token: string, rol: Rol | null, cuerpo: Record<string, unknown>, db?: Database.Database): Promise<AjustesLeidos> {
  if (!puede(rol, "ajustes_globales")) throw traducir({ code: "42501" });
  const v = validarAjustesGlobales(cuerpo);
  if (!v.ok) {
    throw new ErrorApiLocal("datos_invalidos", "Revisa ese ajuste: el valor no es válido.", 400, { mensaje_en: "Check that setting: the value is not valid.", campo: v.campo });
  }
  const cambios: Record<string, unknown> = { ...v.valores };
  if ("ubicacion_global_id" in cuerpo) {
    const id = cuerpo.ubicacion_global_id;
    if (id !== null && (!db || !existeUbicacion(db, id))) {
      throw new ErrorApiLocal("datos_invalidos", "Elige una ubicación de la lista (o ninguna).", 400, { mensaje_en: "Choose a location from the list (or none).", campo: "ubicacion_global_id" });
    }
    cambios.ubicacion_global = id === null ? null : db!.prepare("SELECT id, ciudad, estado, pais, codigo, latitud, longitud FROM ubicacion WHERE id = ?").get(id);
  }
  const r = await crearClienteCentral(token).from("ajuste_global").update(cambios).eq("id", "global").select("id");
  if (r.error) throw traducir(r.error);
  if (Array.isArray(r.data) && r.data.length === 0) throw traducir({ code: "42501" });
  return leerAjustes(token);
}
