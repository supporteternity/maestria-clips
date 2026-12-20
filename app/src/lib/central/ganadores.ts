// C3: ganadores de MaesTrials en modo central. El cálculo (P80 por red de la última lectura, publicadas hace 48 h – 30 días, mínimo 5) lo hace la
// RPC ganadores(cliente) del central (20261220000100_ganadores.sql) con la RLS del rol: el clipper ve lo suyo y el
// director, todo el cliente. La «una por vídeo» (huellas parecidas) la agrupa agruparGanadores, la misma que en local.
// Marcar a mano escribe en la tabla ganador del central.
import { nuevoId } from "../ulid";
import { ErrorApiLocal } from "../api";
import { HORAS_MINIMAS_GANADOR, agruparGanadores, avisoGanadores, esMismoVideo, type GanadorPublico } from "../metricas";
import { crearClienteCentral } from "./cliente";

interface PubCentral {
  id: string;
  persona_id: string;
  huella_dhash: string;
  estado: string;
  publicada_en: string | null;
  vistas: number | null;
  elegible: boolean;
  ganadora_p80: boolean;
  pegando: boolean;
}

interface RespuestaCentral {
  p80: Record<string, number>;
  medidas: Record<string, number>;
  umbral_pegando: number;
  publicaciones: PubCentral[];
  manuales: { id: string; publicacion_id: string; huella_dhash: string; persona_id: string; marcado_en: string }[];
}

export interface GanadoresCalculados {
  ganadores: GanadorPublico[];
  p80: Record<string, number>;
  aviso: string | null;
  aviso_en: string | null;
  pegando: string[];
  umbral_pegando: number;
}

function sinConexion(detalle?: string): ErrorApiLocal {
  return new ErrorApiLocal("sin_conexion", `No puedo leer los ganadores del servidor central${detalle ? ` (${detalle})` : ""}.`, 503, {
    mensaje_en: "I can't read the winners from the central server.",
  });
}

async function leerCrudo(token: string, cliente: string): Promise<RespuestaCentral> {
  let r: { data: unknown; error: { message?: string } | null };
  try {
    r = (await crearClienteCentral(token).rpc("ganadores", { cliente })) as typeof r;
  } catch (e) {
    throw sinConexion((e as Error)?.message);
  }
  if (r.error || !r.data || typeof r.data !== "object") throw sinConexion(r.error?.message);
  const d = r.data as Partial<RespuestaCentral>;
  return {
    p80: d.p80 && typeof d.p80 === "object" ? d.p80 : {},
    medidas: d.medidas && typeof d.medidas === "object" ? d.medidas : {},
    umbral_pegando: Number(d.umbral_pegando ?? 10000),
    publicaciones: Array.isArray(d.publicaciones) ? d.publicaciones : [],
    manuales: Array.isArray(d.manuales) ? d.manuales : [],
  };
}

function armar(d: RespuestaCentral, ahora: Date): GanadoresCalculados {
  const limite = ahora.getTime() - HORAS_MINIMAS_GANADOR * 3_600_000;
  const vistas = new Map(d.publicaciones.map((p) => [p.id, p.vistas]));
  const pegando = new Set(d.publicaciones.filter((p) => p.pegando).map((p) => p.id));
  const ganadores = agruparGanadores({
    candidatas: d.publicaciones.filter((p) => p.ganadora_p80 && p.vistas !== null).map((p) => ({ id: p.id, huella_dhash: p.huella_dhash, vistas: p.vistas as number })),
    elegibles: d.publicaciones.filter((p) => p.estado === "publicada" && p.publicada_en && Date.parse(p.publicada_en) <= limite),
    todas: d.publicaciones,
    manuales: d.manuales.map((m) => m.huella_dhash),
    vistasDe: (id) => vistas.get(id) ?? null,
    pegando,
  });
  return { ganadores, p80: d.p80, ...avisoGanadores(d.p80, Object.values(d.medidas).reduce((a, n) => a + Number(n || 0), 0)), pegando: [...pegando], umbral_pegando: d.umbral_pegando };
}

/** GET /api/ganadores en modo central: lo mismo que calcularGanadores, con lo que el rol ve en el central. */
export async function leerGanadoresCentral(token: string, cliente: string, ahora: Date = new Date()): Promise<GanadoresCalculados> {
  return armar(await leerCrudo(token, cliente), ahora);
}

/**
 * POST /api/ganadores en modo central: marca a mano en la tabla ganador del central. La huella es la que el central
 * tiene de la publicación; si ese vídeo (huella igual o parecida) ya está marcado, no inserta otro.
 */
export async function marcarGanadorCentral(
  token: string,
  ids: { marca_id: string; persona_id: string },
  publicacion_id: unknown,
): Promise<GanadorPublico> {
  if (typeof publicacion_id !== "string" || !publicacion_id.trim()) {
    throw new ErrorApiLocal("datos_invalidos", "Indica la publicación que quieres marcar como ganadora.", 400, {
      mensaje_en: "Choose the post you want to mark as a winner.",
      campo: "publicacion_id",
    });
  }
  const id = publicacion_id.trim();
  const antes = await leerCrudo(token, ids.marca_id);
  // ganadores() solo lista los últimos 90 días (20261231000300): una más antigua se lee de la tabla, con su RLS.
  const pub = antes.publicaciones.find((p) => p.id === id) ?? (await publicacionAntigua(token, ids.marca_id, id));
  if (!pub) {
    throw new ErrorApiLocal("no_encontrado", "No existe esa publicación en el servidor central (si es nueva, aún no ha subido: prueba en un momento).", 404, {
      mensaje_en: "That post is not on the central server (if it is new, it has not been uploaded yet: try again in a moment).",
    });
  }
  if (!antes.manuales.some((m) => esMismoVideo(m.huella_dhash, pub.huella_dhash))) {
    let r: { error: { message?: string; code?: string } | null };
    try {
      r = (await crearClienteCentral(token)
        .from("ganador")
        .insert({ id: nuevoId(), cliente_id: ids.marca_id, publicacion_id: id, huella_dhash: pub.huella_dhash, persona_id: ids.persona_id })) as typeof r;
    } catch (e) {
      r = { error: { message: (e as Error)?.message, code: "" } };
    }
    // 23505: otro equipo lo marcó a la vez (misma huella); vale como hecho.
    if (r.error && r.error.code !== "23505") {
      if (r.error.code === "42501") throw new ErrorApiLocal("sin_permiso", "Tu rol no puede marcar esa publicación como ganadora.", 403, { mensaje_en: "Your role cannot mark that post as a winner." });
      throw sinConexion(r.error.message);
    }
  }
  const g = (await leerGanadoresCentral(token, ids.marca_id)).ganadores.find((x) => x.publicaciones.includes(id));
  return g ?? { publicacion_id: id, huella_dhash: pub.huella_dhash, motivo: "manual", vistas: pub.vistas, pegando: pub.pegando, publicaciones: [id] };
}

/** Una publicación fuera de la ventana de ganadores(): solo lo que hace falta para marcarla (sin vistas ni «pegando»). */
async function publicacionAntigua(token: string, cliente: string, id: string): Promise<Pick<PubCentral, "huella_dhash" | "vistas" | "pegando"> | null> {
  const r = (await crearClienteCentral(token).from("publicacion").select("id, huella_dhash").eq("id", id).eq("cliente_id", cliente).maybeSingle()) as {
    data: { huella_dhash: string } | null;
    error: { message?: string } | null;
  };
  if (r.error) throw sinConexion(r.error.message);
  return r.data ? { huella_dhash: r.data.huella_dhash, vistas: null, pegando: false } : null;
}
