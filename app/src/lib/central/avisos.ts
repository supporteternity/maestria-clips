// E2 · avisos de la campana de la cabecera (docs/maqueta-v2.html: «3 avisos: 2 clippers bajo la meta y 1 error de
// Zernio»). Solo junta lo que ya existe, según el rol (puede() de lib/permisos): resumen_clippers + la meta global,
// la cola de Revisión, los errores de Logs → Errores (SQLite de este equipo), las cuentas sin Zernio, la clave de
// Zernio de este equipo y, para el clipper, su meta de hoy (metas_hoy) y sus envíos con «pide cambios».
// Todo con el JWT de la persona: lo que ve lo decide la RLS del central. Cada fuente va por su lado: si una falla,
// las demás salen igual y la respuesta dice `incompleto` (la campana no debe romper la cabecera).
import type Database from "better-sqlite3";
import { puede } from "../permisos";
import { obtenerConexion } from "../conexiones";
import { crearClienteCentral } from "./cliente";
import { leerErroresCentral } from "./logs-central";
import { metasHoy } from "./pagos";
import type { Rol } from "./tipos";

export type TipoAviso = "mi_meta" | "cambios" | "meta_clippers" | "revision" | "errores" | "cuentas_sin_conectar" | "clave_zernio";

export interface Aviso {
  tipo: TipoAviso;
  /** Cuántas cosas cuenta (clippers, envíos, errores, cuentas); 1 en los avisos sueltos (meta propia, clave). */
  n: number;
  /** La pantalla que lo resuelve. */
  href: string;
  /** meta_clippers: los nombres (como mucho 3) de quien va por debajo. */
  nombres?: string[];
  /** mi_meta: lo que le falta hoy al clipper. */
  faltan_clips?: number;
  faltan_trials?: number;
}

export interface Avisos {
  /** La suma de `n`: el número del punto rojo. */
  total: number;
  avisos: Aviso[];
  /** Alguna fuente no respondió: lo que hay es parcial. */
  incompleto: boolean;
}

const MAX_NOMBRES = 3;
const DIA_MS = 24 * 3_600_000;

type Resultado = { data: unknown; error: { message?: string } | null };

async function datos<T>(p: PromiseLike<Resultado>): Promise<T> {
  const r = await p;
  if (r.error) throw new Error(r.error.message ?? "central");
  return r.data as T;
}

/** Medianoche local de `ahora`, como «Clippers hoy» del Inicio (lib/central/panel.ts): los mismos números. */
function inicioDelDia(ahora: Date): Date {
  const d = new Date(ahora);
  d.setHours(0, 0, 0, 0);
  return d;
}

async function clippersBajoMeta(access: string, cliente: string, ahora: Date): Promise<Aviso | null> {
  const c = crearClienteCentral(access);
  const desde = inicioDelDia(ahora);
  const [filas, ajuste] = await Promise.all([
    datos<Record<string, unknown>[] | null>(c.rpc("resumen_clippers", { cliente, desde: desde.toISOString(), hasta: new Date(desde.getTime() + DIA_MS).toISOString() })),
    datos<{ meta_clips_dia?: number; meta_trials_dia?: number } | null>(c.from("ajuste_global").select("meta_clips_dia, meta_trials_dia").eq("id", "global").maybeSingle()),
  ]);
  // Los valores por defecto del central (contrato), como el Inicio.
  const metaClips = Number(ajuste?.meta_clips_dia ?? 5);
  const metaTrials = Number(ajuste?.meta_trials_dia ?? 10);
  const bajo = (filas ?? []).filter((f) => Number(f.clips ?? 0) < metaClips || Number(f.trials ?? 0) < metaTrials);
  if (!bajo.length) return null;
  return { tipo: "meta_clippers", n: bajo.length, href: "/clippers", nombres: bajo.slice(0, MAX_NOMBRES).map((f) => String(f.nombre ?? "").trim() || "—") };
}

async function contarEnvios(access: string, cliente: string, estado: "pendiente" | "cambios", clipper?: string): Promise<number> {
  let q = crearClienteCentral(access).from("envio_revision").select("id").eq("cliente_id", cliente).eq("estado", estado);
  if (clipper) q = q.eq("clipper_id", clipper);
  return ((await datos<unknown[] | null>(q.is("eliminado_en", null))) ?? []).length;
}

async function cuentasSinConectar(access: string, cliente: string): Promise<number> {
  const q = crearClienteCentral(access).from("cuenta_social").select("id, zernio_cuenta_id").eq("cliente_id", cliente);
  const filas = (await datos<{ zernio_cuenta_id: string | null }[] | null>(q.is("eliminado_en", null))) ?? [];
  return filas.filter((f) => !f.zernio_cuenta_id).length;
}

export async function leerAvisos(
  db: Database.Database,
  access: string,
  ctx: { persona_id: string; cliente_id: string; rol: Rol | null },
  zona: string,
  ahora: Date = new Date(),
): Promise<Avisos> {
  const { persona_id, cliente_id, rol } = ctx;
  const esClipper = rol === "clipper";
  const fuentes: (() => Promise<Aviso | null>)[] = [];

  if (esClipper) {
    fuentes.push(async () => {
      const m = await metasHoy(access, persona_id, zona);
      return m.falta ? { tipo: "mi_meta", n: 1, href: "/", faltan_clips: m.falta.faltan_clips, faltan_trials: m.falta.faltan_trials } : null;
    });
    fuentes.push(async () => {
      const n = await contarEnvios(access, cliente_id, "cambios", persona_id);
      return n ? { tipo: "cambios", n, href: "/revision" } : null;
    });
  }
  // Quien ve los pagos y metas de los clippers (no el propio clipper: él tiene «mi_meta»).
  if (!esClipper && puede(rol, "metas_pagos_ver")) fuentes.push(() => clippersBajoMeta(access, cliente_id, ahora));
  if (puede(rol, "revisar")) {
    fuentes.push(async () => {
      const n = await contarEnvios(access, cliente_id, "pendiente");
      return n ? { tipo: "revision", n, href: "/revision" } : null;
    });
  }
  if (puede(rol, "ver_logs")) {
    fuentes.push(async () => {
      // Los mismos que enseña el menú Errores en modo central (hallazgo 13), no los de la base de este Mac.
      const n = (await leerErroresCentral(access, { soloPendientes: true })).length;
      return n ? { tipo: "errores", n, href: "/logs?pestana=errores" } : null;
    });
  }
  // Solo quien puede poner el id de Zernio (20261225000100): el clipper no puede arreglarlo, no se le avisa.
  if (puede(rol, "conectar_cuentas")) {
    fuentes.push(async () => {
      const n = await cuentasSinConectar(access, cliente_id);
      return n ? { tipo: "cuentas_sin_conectar", n, href: "/cuentas" } : null;
    });
  }
  if (puede(rol, "conectar_cuentas_propias")) {
    // La clave de Zernio de este equipo (Ajustes → Conexiones): sin ella no se publica ni se leen métricas desde aquí.
    fuentes.push(async () => (obtenerConexion(db, cliente_id, "zernio").configurada ? null : { tipo: "clave_zernio", n: 1, href: "/ajustes" }));
  }

  const hechas = await Promise.allSettled(fuentes.map((f) => f()));
  const avisos = hechas.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
  return { total: avisos.reduce((s, a) => s + a.n, 0), avisos, incompleto: hechas.some((r) => r.status === "rejected") };
}
