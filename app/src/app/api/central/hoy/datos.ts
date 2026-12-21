// C2 · datos de la vista «Hoy» del clipper (hoyClipper() de docs/maqueta-v2.html). Reutiliza lo que ya leen el aviso de
// meta (metasHoy), Pagos (leerPagos), Contenido publicado (leerPublicado), Formación (leerOnboarding) y Clippers
// (cuentasDeClipper). Todo con el JWT de la persona: lo que ve lo decide la RLS del central.
import type Database from "better-sqlite3";
import { crearClienteCentral } from "@/lib/central/cliente";
import { errorDeCentral } from "@/lib/central/revision";
import { leerPagos, metasHoy } from "@/lib/central/pagos";
import { leerPublicado } from "@/lib/central/panel";
import type { Rol } from "@/lib/central/tipos";
import { mesesRecientes, type Metas } from "@/lib/pagos-ui";
import { leerOnboarding } from "../formacion/datos";
import { cuentasDeClipper } from "../clippers/datos";

export type EstadoClip = "trial" | "publicado" | "revision" | "cambios";

export interface ClipHoy {
  id: string;
  /** Versión de este equipo (su póster es la foto del gancho); null si no está aquí. */
  version_id: string | null;
  /** Gancho de la versión si está en este equipo; si no, null (la pantalla enseña la cuenta). */
  titulo: string | null;
  cuenta: string | null;
  red: string | null;
  estado: EstadoClip;
  /** Vistas de la última lectura (solo lo publicado). */
  vistas: number | null;
  fecha: string;
}

export interface DatosHoyClipper {
  metas: Metas;
  mes: { mes: string; vistas: number; importe: number; tarifa: number; vistas_anterior: number };
  estado: { en_prueba: boolean | null; onboarding_hecho: boolean; cuentas: number; aprobados: number };
  clips: ClipHoy[];
}

const MAX_CLIPS = 5;

interface FilaEnvio {
  id: string;
  cuenta_social_id: string;
  version_ids: string[] | null;
  estado: "pendiente" | "cambios" | "aprobado";
  creado_en: string;
}

/** Versión local y su gancho, de una versión o de la versión de una publicación (nulls si no está en este equipo). */
function versionLocal(db: Database.Database, sql: string, id: string | undefined): { version_id: string | null; titulo: string | null } {
  const f = id ? (db.prepare(sql).get(id) as { id: string; gancho: string | null } | undefined) : undefined;
  return { version_id: f?.id ?? null, titulo: f?.gancho?.trim() || null };
}
const GANCHO_VERSION = "SELECT id, gancho FROM version WHERE id = ? AND eliminado_en IS NULL";
const GANCHO_PUBLICACION = "SELECT v.id, v.gancho FROM publicacion p JOIN version v ON v.id = p.version_id WHERE p.id = ? AND v.eliminado_en IS NULL";

export async function leerHoyClipper(
  db: Database.Database,
  access: string,
  ctx: { persona_id: string; cliente_id: string; rol: Rol | null },
  zona: string,
  ahora: Date = new Date(),
): Promise<DatosHoyClipper> {
  const c = crearClienteCentral(access);
  const [mes, anterior] = mesesRecientes(ahora, 2);
  const [metas, pagos, pagosAnt, onboarding, cuentas, mem, envios, publicado] = await Promise.all([
    metasHoy(access, ctx.persona_id, zona),
    leerPagos(access, ctx.cliente_id, mes, ctx.rol),
    leerPagos(access, ctx.cliente_id, anterior, ctx.rol),
    leerOnboarding(access, ctx.persona_id, ctx.rol),
    cuentasDeClipper(access, ctx.cliente_id, ctx.persona_id),
    c.from("membresia").select("en_prueba").eq("persona_id", ctx.persona_id).eq("cliente_id", ctx.cliente_id).is("eliminado_en", null).maybeSingle(),
    c.from("envio_revision").select("id, cuenta_social_id, version_ids, estado, creado_en").eq("cliente_id", ctx.cliente_id).eq("clipper_id", ctx.persona_id).is("eliminado_en", null),
    leerPublicado(access, ctx.cliente_id, ahora),
  ]);
  for (const r of [mem, envios]) if (r.error) throw errorDeCentral(r.error);

  const mia = pagos.filas.find((f) => f.clipper_id === ctx.persona_id);
  const miaAnt = pagosAnt.filas.find((f) => f.clipper_id === ctx.persona_id);
  const filasEnvio = (envios.data ?? []) as FilaEnvio[];

  // Cuentas de los envíos que no son del clipper (p. ej. compartidas): se piden aparte.
  const nombres = new Map(cuentas.map((x) => [x.id, { red: x.red as string, usuario: x.usuario }]));
  const faltan = [...new Set(filasEnvio.map((e) => e.cuenta_social_id).filter((id) => !nombres.has(id)))];
  if (faltan.length) {
    const k = await c.from("cuenta_social").select("id, red, usuario").in("id", faltan);
    if (k.error) throw errorDeCentral(k.error);
    for (const x of (k.data ?? []) as { id: string; red: string; usuario: string }[]) nombres.set(x.id, { red: x.red, usuario: x.usuario });
  }

  // Los aprobados se vuelven publicaciones (encargos): en la lista salen como publicados, no dos veces.
  const enCurso: ClipHoy[] = filasEnvio
    .filter((e) => e.estado !== "aprobado")
    .map((e) => ({
      id: e.id,
      ...versionLocal(db, GANCHO_VERSION, e.version_ids?.[0]),
      cuenta: nombres.get(e.cuenta_social_id)?.usuario ?? null,
      red: nombres.get(e.cuenta_social_id)?.red ?? null,
      estado: e.estado === "cambios" ? "cambios" : "revision",
      vistas: null,
      fecha: e.creado_en,
    }));
  const publicados: ClipHoy[] = publicado.publicaciones.map((p) => ({
    id: p.clave,
    ...versionLocal(db, GANCHO_PUBLICACION, p.clave),
    cuenta: p.nombre || null,
    red: p.red,
    estado: p.tipo === "trial" ? "trial" : "publicado",
    vistas: p.vistas,
    fecha: p.publicada_en ?? "",
  }));

  return {
    metas: { clips: metas.clips, trials: metas.trials, meta_clips: metas.meta_clips, meta_trials: metas.meta_trials },
    mes: { mes, vistas: mia?.vistas ?? 0, importe: mia?.importe ?? 0, tarifa: pagos.tarifa, vistas_anterior: miaAnt?.vistas ?? 0 },
    estado: {
      en_prueba: (mem.data as { en_prueba?: boolean } | null)?.en_prueba ?? null,
      onboarding_hecho: onboarding.progreso.hechos.length === onboarding.pasos.length,
      cuentas: cuentas.length,
      aprobados: filasEnvio.filter((e) => e.estado === "aprobado").length,
    },
    clips: [...enCurso, ...publicados].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id)).slice(0, MAX_CLIPS),
  };
}
