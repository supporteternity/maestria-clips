// «Objetivos de hoy» en modo central (19-dic, opción A): las cuentas con sus metas (bajan del central a la SQLite,
// 20261229000100) y lo publicado HOY por todo el equipo en ellas (publicaciones_hoy_cuentas). El clipper, solo sus
// cuentas asignadas. Sin red, lo último que se leyó en esta app y `sin_conexion` para el aviso.
import type Database from "better-sqlite3";
import { listarCuentas, versionesListasPorCuenta, type CuentaPublica } from "../cuentas";
import type { PubDeHoy } from "../inicio-hoy";
import { crearClienteCentral } from "./cliente";
import { sincronizarSiToca } from "./cuentas-central";
import type { Rol } from "./tipos";

export interface ObjetivosCentral {
  cuentas: CuentaPublica[];
  /** null si nunca se pudo leer del central. */
  publicaciones: PubDeHoy[] | null;
  versiones_listas: Record<string, number>;
  puede_editar_metas: boolean;
  sin_conexion: boolean;
  /** Cuándo se leyeron las publicaciones del central (ISO); null si nunca. */
  leidas_en: string | null;
}

/** Lo último leído por cliente, persona y zona (en memoria del proceso). */
const ultimas = new Map<string, { publicaciones: PubDeHoy[]; leidas_en: string }>();

async function leerPublicaciones(token: string, cliente: string, zona: string): Promise<PubDeHoy[] | null> {
  try {
    const { data, error } = await crearClienteCentral(token).rpc("publicaciones_hoy_cuentas", { cliente, zona });
    if (error || !Array.isArray(data)) return null;
    return (data as { id: string; cuenta_social_id: string; tipo: string; publicada_en: string }[]).map((p) => ({
      id: p.id,
      estado: "publicada",
      // En el central, el Reel normal es «feed».
      tipo: p.tipo === "feed" ? "normal" : p.tipo,
      cuenta_social_id: p.cuenta_social_id,
      publicada_en: p.publicada_en,
    }));
  } catch {
    return null;
  }
}

export async function leerObjetivosCentral(
  db: Database.Database,
  token: string | null,
  ctx: { cliente: string; persona_id: string; rol: Rol | null },
  zona: string,
): Promise<ObjetivosCentral> {
  if (token) await sincronizarSiToca(db, token, ctx.cliente);
  const clave = `${ctx.cliente}|${ctx.persona_id}|${zona}`;
  const leidas = token ? await leerPublicaciones(token, ctx.cliente, zona) : null;
  if (leidas) ultimas.set(clave, { publicaciones: leidas, leidas_en: new Date().toISOString() });
  const ultima = ultimas.get(clave) ?? null;
  const todas = listarCuentas(db, ctx.cliente);
  return {
    cuentas: ctx.rol === "clipper" ? todas.filter((c) => c.clipper_id === ctx.persona_id) : todas,
    publicaciones: ultima?.publicaciones ?? null,
    versiones_listas: versionesListasPorCuenta(db, ctx.cliente),
    puede_editar_metas: !!ctx.rol && ["superadmin", "admin", "director"].includes(ctx.rol),
    sin_conexion: !leidas,
    leidas_en: ultima?.leidas_en ?? null,
  };
}
