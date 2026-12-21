// Trial Reels (v2, F4b, V2-FR-028): «Trials activos» y «Ganadores» para la pantalla /trials, y «Al feed».
// Al feed lo decide y lo marca una persona: Zernio no lo hace por API ([sin comprobar] en la spec), así que se explica
// cómo hacerlo en Instagram. Desde entonces deja «Trials activos» y cuenta como feed en el aviso 6:1 (V2-FR-027).
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { ahoraIso } from "./fechas";
import { calcularGanadores } from "./metricas";
import { crearClienteCentral } from "./central/cliente";
import { leerGanadoresCentral } from "./central/ganadores";

export interface FilaTrial {
  publicacion_id: string;
  version_id: string | null;
  titulo: string;
  usuario: string;
  red: string;
  publicada_en: string | null;
  vistas: number | null;
  retencion: number | null;
  compartidos: number | null;
  comentarios: number | null;
  pegando: boolean;
  al_feed_en: string | null;
}

/** Front fácil 2c: una versión limpia aún sin subir (ni publicada ni programada), para «Subir como Trial». */
export interface PorSubir {
  version_id: string;
  clip_id: string;
  titulo: string;
  creado_en: string;
}

export interface ListaTrials {
  activos: FilaTrial[];
  ganadores: FilaTrial[];
  /** Front fácil 2c: Trial programados o a la espera de Zernio (publicada_en = la hora programada, si la hay). */
  pendientes: FilaTrial[];
  por_subir: PorSubir[];
  umbral_pegando: number;
}

interface FilaBase {
  id: string;
  version_id: string | null;
  tipo: string;
  publicada_en: string | null;
  al_feed_en: string | null;
  usuario: string;
  red: string;
  gancho: string | null;
  descripcion: string | null;
  formato: string | null;
}

/** El nombre de la fila: el gancho; si no, la primera línea de la descripción; si no, el formato. */
function titulo(f: Pick<FilaBase, "gancho" | "descripcion" | "formato">): string {
  const linea = (f.descripcion ?? "").split("\n")[0].trim();
  return (f.gancho?.trim() || linea || f.formato || "—").slice(0, 120);
}

export function listarTrials(db: Database.Database, marca_id: string, ahora: Date = new Date()): ListaTrials {
  const sqlFilas = `SELECT p.id, p.version_id, p.tipo, p.publicada_en, p.al_feed_en, c.usuario, c.red, v.gancho, v.descripcion, v.formato
         FROM publicacion p JOIN cuenta_social c ON c.id = p.cuenta_social_id LEFT JOIN version v ON v.id = p.version_id
        WHERE p.marca_id = ? AND p.estado = ? AND p.eliminado_en IS NULL AND p.retirada_en IS NULL
        ORDER BY p.publicada_en DESC, p.id DESC`;
  const filas = db.prepare(sqlFilas).all(marca_id, "publicada") as FilaBase[];
  const ultimas = new Map<string, { vistas: number | null; retencion: number | null; compartidos: number | null; comentarios: number | null }>();
  const sql = `SELECT publicacion_id, vistas, retencion, compartidos, comentarios FROM (
      SELECT publicacion_id, vistas, retencion, compartidos, comentarios, ROW_NUMBER() OVER (PARTITION BY publicacion_id ORDER BY leida_en DESC, id DESC) AS n
        FROM metrica WHERE marca_id = ? AND eliminado_en IS NULL
    ) WHERE n = 1`;
  for (const m of db.prepare(sql).all(marca_id) as { publicacion_id: string; vistas: number | null; retencion: number | null; compartidos: number | null; comentarios: number | null }[]) {
    ultimas.set(m.publicacion_id, m);
  }
  const g = calcularGanadores(db, marca_id, ahora);
  const pegando = new Set(g.pegando);
  const aFila = (f: FilaBase): FilaTrial => {
    const m = ultimas.get(f.id);
    return {
      publicacion_id: f.id,
      version_id: f.version_id,
      titulo: titulo(f),
      usuario: f.usuario,
      red: f.red,
      publicada_en: f.publicada_en,
      vistas: m?.vistas ?? null,
      retencion: m?.retencion ?? null,
      compartidos: m?.compartidos ?? null,
      comentarios: m?.comentarios ?? null,
      pegando: pegando.has(f.id),
      al_feed_en: f.al_feed_en,
    };
  };
  const porId = new Map(filas.map((f) => [f.id, f]));
  const activos = filas.filter((f) => f.tipo === "trial" && !f.al_feed_en).map(aFila);
  const ganadores = g.ganadores
    .filter((x) => x.publicacion_id && porId.has(x.publicacion_id))
    .map((x) => ({ ...aFila(porId.get(x.publicacion_id!)!), vistas: x.vistas ?? ultimas.get(x.publicacion_id!)?.vistas ?? null, pegando: x.pegando }))
    .sort((a, b) => (b.vistas ?? -1) - (a.vistas ?? -1));
  const pendientes = (db.prepare(sqlFilas).all(marca_id, "pendiente") as FilaBase[]).filter((f) => f.tipo === "trial").map(aFila);
  return { activos, ganadores, pendientes, por_subir: versionesPorSubir(db, marca_id), umbral_pegando: g.umbral_pegando };
}

/** Versiones limpias de clips vivos sin ninguna publicación publicada o pendiente (una fallida no cuenta). */
function versionesPorSubir(db: Database.Database, marca_id: string): PorSubir[] {
  // shortcut: solo las 48 más nuevas; si hiciera falta ver más, paginar.
  const filas = db
    .prepare(
      `SELECT v.id, v.clip_id, v.gancho, v.descripcion, v.formato, v.creado_en
         FROM version v JOIN clip c ON c.id = v.clip_id AND c.eliminado_en IS NULL
        WHERE v.marca_id = ? AND v.limpio = 1 AND v.eliminado_en IS NULL
          AND NOT EXISTS (SELECT 1 FROM publicacion p WHERE p.version_id = v.id AND p.eliminado_en IS NULL AND p.estado IN ('publicada', 'pendiente'))
        ORDER BY v.creado_en DESC, v.id DESC LIMIT 48`,
    )
    .all(marca_id) as (Pick<FilaBase, "gancho" | "descripcion" | "formato"> & { id: string; clip_id: string; creado_en: string })[];
  return filas.map((v) => ({ version_id: v.id, clip_id: v.clip_id, titulo: titulo(v), creado_en: v.creado_en }));
}

/** Cómo se pasa un Trial Reel al feed en Instagram (la app no puede: Zernio no lo hace por API). */
export const COMO_AL_FEED =
  "Hazlo en Instagram: abre el Trial Reel desde tu perfil (pestaña de Reels → Trial Reels), pulsa «Compartir con los seguidores» y confírmalo. La app solo lo anota.";
export const COMO_AL_FEED_EN =
  "Do it in Instagram: open the Trial Reel from your profile (Reels tab → Trial Reels), tap “Share to followers” and confirm. The app only records it.";

export function pasarAlFeed(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  publicacion_id: unknown,
): { publicacion_id: string; al_feed_en: string; como: string; como_en: string } {
  if (typeof publicacion_id !== "string" || !publicacion_id.trim()) {
    throw new ErrorApiLocal("datos_invalidos", "Indica el Trial Reel que pasas al feed.", 400, { mensaje_en: "Choose the Trial Reel you are moving to the feed.", campo: "publicacion_id" });
  }
  const p = db
    .prepare("SELECT id, tipo, estado, al_feed_en FROM publicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL")
    .get(publicacion_id.trim(), ids.marca_id) as { id: string; tipo: string; estado: string; al_feed_en: string | null } | undefined;
  if (!p) throw new ErrorApiLocal("no_encontrado", "No existe esa publicación.", 404, { mensaje_en: "That post does not exist." });
  if (p.tipo !== "trial" || p.estado !== "publicada") {
    throw new ErrorApiLocal("no_es_trial", "Solo se pasan al feed los Trial Reels publicados.", 409, { mensaje_en: "Only published Trial Reels can be moved to the feed." });
  }
  let cuando = p.al_feed_en;
  if (!cuando) {
    cuando = ahoraIso();
    db.prepare("UPDATE publicacion SET al_feed_en = ?, al_feed_por = ?, actualizado_en = ? WHERE id = ? AND al_feed_en IS NULL").run(cuando, ids.persona_id, cuando, p.id);
  }
  return { publicacion_id: p.id, al_feed_en: cuando, como: COMO_AL_FEED, como_en: COMO_AL_FEED_EN };
}

// ── Modo central (T6, 20261218001100_pasar_al_feed.sql) ────────────────────────────────────────────────────────────

/** Un Trial del central con su cuenta y su última lectura (la RLS del rol pone el alcance: el director ve todo). */
interface FilaCentral {
  id: string;
  estado: string;
  version_id: string | null;
  publicada_en: string | null;
  al_feed_en: string | null;
  cuenta_social: { usuario: string; red: string } | null;
  metrica: { leida_en: string; vistas: number | null; retencion: number | null; compartidos: number | null; comentarios: number | null }[] | null;
}

/**
 * /trials en modo central: «Trials activos» son los Trial publicados del cliente en el central que no están en el feed
 * (también los de otros equipos y clippers), más los locales que aún no han subido. Lo del central manda (al_feed_en y
 * lectura). Ganadores, del central (C3); si no los da, los locales. Si el central no responde, la lista local tal cual.
 */
export async function listarTrialsCentral(db: Database.Database, marca_id: string, token: string, ahora: Date = new Date()): Promise<ListaTrials> {
  const local = listarTrials(db, marca_id, ahora);
  let r: { data: unknown; error: { message?: string } | null };
  try {
    r = (await crearClienteCentral(token)
      .from("publicacion")
      .select("id, estado, version_id, publicada_en, al_feed_en, cuenta_social(usuario, red), metrica(leida_en, vistas, retencion, compartidos, comentarios)")
      .eq("cliente_id", marca_id)
      .eq("tipo", "trial")
      .in("estado", ["publicada", "pendiente"])
      .is("eliminado_en", null)
      .is("metrica.eliminado_en", null)
      .order("leida_en", { referencedTable: "metrica", ascending: false })
      .limit(1, { referencedTable: "metrica" })
      .order("publicada_en", { ascending: false })) as typeof r;
  } catch (e) {
    r = { data: null, error: { message: (e as Error)?.message } };
  }
  if (r.error) return local;
  const todas = (r.data ?? []) as FilaCentral[];
  const filas = todas.filter((f) => f.estado === "publicada");
  const umbral = local.umbral_pegando;
  const porId = new Map(local.activos.map((f) => [f.publicacion_id, f]));
  const versiones = new Map(
    (db.prepare("SELECT id, gancho, descripcion, formato FROM version WHERE marca_id = ?").all(marca_id) as { id: string; gancho: string | null; descripcion: string | null; formato: string | null }[]).map((v) => [v.id, v]),
  );
  const delCentral = new Set(filas.map((f) => f.id));
  const enFila = (f: FilaCentral): FilaTrial => {
    const ya = porId.get(f.id) ?? local.ganadores.find((g) => g.publicacion_id === f.id);
    const m = f.metrica?.[0];
    const v = f.version_id ? versiones.get(f.version_id) : undefined;
    const vistas = m?.vistas ?? ya?.vistas ?? null;
    // Pegando: lo que diga lo local; si no, más vistas que el umbral leídas en sus primeras 24 h.
    const en24 = !!(m && f.publicada_en && Date.parse(m.leida_en) - Date.parse(f.publicada_en) <= 24 * 3600_000);
    return {
      publicacion_id: f.id,
      version_id: f.version_id,
      titulo: ya?.titulo ?? titulo({ gancho: v?.gancho ?? null, descripcion: v?.descripcion ?? null, formato: v?.formato ?? null }),
      usuario: f.cuenta_social?.usuario ?? ya?.usuario ?? "—",
      red: f.cuenta_social?.red ?? ya?.red ?? "instagram",
      publicada_en: f.publicada_en,
      vistas,
      retencion: m?.retencion ?? ya?.retencion ?? null,
      compartidos: m?.compartidos ?? ya?.compartidos ?? null,
      comentarios: m?.comentarios ?? ya?.comentarios ?? null,
      pegando: (ya?.pegando ?? false) || (en24 && (vistas ?? 0) > umbral),
      al_feed_en: f.al_feed_en,
    };
  };
  const activos: FilaTrial[] = filas.filter((f) => !f.al_feed_en).map(enFila);
  // Las locales que el central aún no tiene (la bandeja no las ha subido) siguen.
  for (const f of local.activos) if (!delCentral.has(f.publicacion_id)) activos.push(f);
  activos.sort((a, b) => (b.publicada_en ?? "").localeCompare(a.publicada_en ?? "") || b.publicacion_id.localeCompare(a.publicacion_id));
  const enFeed = new Map(filas.filter((f) => f.al_feed_en).map((f) => [f.id, f.al_feed_en]));
  let ganadores = local.ganadores.map((g) => (enFeed.has(g.publicacion_id) ? { ...g, al_feed_en: enFeed.get(g.publicacion_id)! } : g));
  // C3: los ganadores salen del central (ganadores(cliente), con el alcance del rol): el director ve los de sus
  // clippers aunque se publicaran en otro equipo. Se enseñan los Trial que el central da (o, si no, la fila local).
  try {
    const delCliente = await leerGanadoresCentral(token, marca_id, ahora);
    const filaCentral = new Map(filas.map((f) => [f.id, f]));
    const filaLocal = new Map([...local.activos, ...local.ganadores].map((f) => [f.publicacion_id, f]));
    ganadores = delCliente.ganadores
      .filter((g) => g.publicacion_id && (filaCentral.has(g.publicacion_id) || filaLocal.has(g.publicacion_id)))
      .map((g) => {
        const c = filaCentral.get(g.publicacion_id!);
        const base = c ? enFila(c) : filaLocal.get(g.publicacion_id!)!;
        return { ...base, vistas: g.vistas ?? base.vistas, pegando: g.pegando };
      })
      .sort((a, b) => (b.vistas ?? -1) - (a.vistas ?? -1));
  } catch (e) {
    if (!(e instanceof ErrorApiLocal && e.codigo === "sin_conexion")) throw e;
  }
  // Front fácil 2c: las programadas del central (de cualquier equipo) más las locales que aún no ha subido la bandeja.
  const pendientesCentral = todas.filter((f) => f.estado === "pendiente");
  const idsPendientes = new Set(pendientesCentral.map((f) => f.id));
  const pendientes = [...pendientesCentral.map(enFila), ...local.pendientes.filter((f) => !idsPendientes.has(f.publicacion_id))];
  // Una versión local que el central ya tiene subida (publicada o programada) no está «por subir».
  const subidas = new Set(todas.map((f) => f.version_id));
  const por_subir = local.por_subir.filter((v) => !subidas.has(v.version_id));
  return { activos, ganadores, pendientes, por_subir, umbral_pegando: umbral };
}

/**
 * «Al feed» en modo central: `pasar_al_feed` del central (superadmin, admin o director: 42501 si no; solo un trial
 * publicado: 22023; no existe o sin acceso: P0002). Si la publicación está también en local, guarda la misma hora.
 */
export async function pasarAlFeedCentral(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  token: string,
  publicacion_id: unknown,
): Promise<{ publicacion_id: string; al_feed_en: string; como: string; como_en: string }> {
  if (typeof publicacion_id !== "string" || !publicacion_id.trim()) {
    throw new ErrorApiLocal("datos_invalidos", "Indica el Trial Reel que pasas al feed.", 400, { mensaje_en: "Choose the Trial Reel you are moving to the feed.", campo: "publicacion_id" });
  }
  const id = publicacion_id.trim();
  let r: { data: unknown; error: { message?: string; code?: string } | null };
  try {
    r = (await crearClienteCentral(token).rpc("pasar_al_feed", { publicacion: id })) as typeof r;
  } catch (e) {
    r = { data: null, error: { message: (e as Error)?.message, code: "" } };
  }
  if (r.error) {
    if (r.error.code === "42501") throw new ErrorApiLocal("sin_permiso", "Tu rol no puede pasar Trial Reels al feed.", 403, { mensaje_en: "Your role cannot move Trial Reels to the feed." });
    if (r.error.code === "22023") throw new ErrorApiLocal("no_es_trial", "Solo se pasan al feed los Trial Reels publicados.", 409, { mensaje_en: "Only published Trial Reels can be moved to the feed." });
    if (r.error.code === "P0002") throw new ErrorApiLocal("no_encontrado", "No existe esa publicación.", 404, { mensaje_en: "That post does not exist." });
    throw new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central para pasarlo al feed. Vuelve a intentarlo.", 503, {
      mensaje_en: "I can't reach the central server to move it to the feed. Try again.",
    });
  }
  const cuando = typeof r.data === "string" && r.data ? r.data : ahoraIso();
  db.prepare("UPDATE publicacion SET al_feed_en = ?, al_feed_por = ?, actualizado_en = ? WHERE id = ? AND marca_id = ? AND al_feed_en IS NULL").run(cuando, ids.persona_id, ahoraIso(), id, ids.marca_id);
  return { publicacion_id: id, al_feed_en: cuando, como: COMO_AL_FEED, como_en: COMO_AL_FEED_EN };
}
