// Métricas de las publicaciones (Zernio) y ganadores. Se leen con la app abierta (al abrirla se recupera lo que falte) o,
// si se activa, cada hora con la app cerrada (B5); cada pasada automática lee solo las que tocan (cadencia-metricas.ts).
import type Database from "better-sqlite3";
import { leerSecreto, simulando } from "./conexiones";
import { conIntegracion } from "./integraciones";
import { ErrorApiLocal } from "./api";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { registrarError } from "./registro";
import { huellasParecidas, exigirClaveZernio } from "./publicaciones";
import { crearClienteZernio, retiradaEn, type AnaliticaPost } from "@/integraciones/zernio/cliente";
import { aplicarEstadoPost } from "./estado-publicacion";
import { ErrorIntegracion, type Fetch } from "@/integraciones/comun/http";
import { proximaLecturaEn, toca, type LecturaCadencia } from "./cadencia-metricas";

/** FR-030: valor por defecto (el de la migración 0004). El que manda es `marca.umbral_pegando` (regla 31). */
export const UMBRAL_PEGANDO = 10_000;
export const HORAS_MINIMAS_GANADOR = 48;
export const MINIMO_PARA_P80 = 5;
/** Tanda 2 §11: el P80 solo mira las publicadas en los últimos 30 días. */
export const DIAS_VENTANA_GANADOR = 30;
/** Lectura de analíticas: páginas de 50 (lo que trae Zernio por defecto) y como mucho 10 por lectura (H28). */
const POR_PAGINA_ANALITICAS = 50;
const MAX_PAGINAS_ANALITICAS = 10;

export interface MetricaPublica {
  id: string;
  publicacion_id: string;
  leida_en: string;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  compartidos: number | null;
  guardados: number | null;
  /** null = no disponible (Zernio no la da para Instagram: no se inventa). */
  retencion: number | null;
}

const COLUMNAS = "id, publicacion_id, leida_en, vistas, likes, comentarios, compartidos, guardados, retencion";

export function listarMetricas(db: Database.Database, marca_id: string, publicacion_id?: string): MetricaPublica[] {
  const sql = `SELECT ${COLUMNAS} FROM metrica WHERE marca_id = ? AND eliminado_en IS NULL ${publicacion_id ? "AND publicacion_id = ?" : ""} ORDER BY leida_en DESC, id DESC`;
  return (publicacion_id ? db.prepare(sql).all(marca_id, publicacion_id) : db.prepare(sql).all(marca_id)) as MetricaPublica[];
}

export async function leerMetricasAhora(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  /** B5: `cadencia` (la lectura horaria) lee solo las que tocan según su edad y su racha; «Leer ahora» no la pasa y lee todas. */
  opciones: { fetch?: Fetch; simular?: boolean; ahora?: Date; cadencia?: boolean } = {},
): Promise<{ lecturas: number; sin_datos: string[]; actualizadas: number; retiradas: string[]; a_cero: string[]; tocaban?: number; vivas?: number }> {
  const simular = opciones.simular ?? simulando();
  const ahora = opciones.ahora ?? new Date();
  const actualizadas = await actualizarPendientes(db, ids, simular, opciones.fetch);
  const vivas = vivasDe(db, ids.marca_id);
  let elegidas = vivas;
  let recuento: { tocaban?: number; vivas?: number } = {};
  if (opciones.cadencia) {
    const ultimas = ultimasLecturas(db, ids.marca_id);
    elegidas = vivas.filter((p) => toca(proximaLecturaEn(p.publicada_en, ultimas.get(p.id) ?? []), ahora));
    recuento = { tocaban: elegidas.length, vivas: vivas.length };
  }
  // Si no toca ninguna, no se llama a Zernio (ni a ver si se borró alguna).
  if (!elegidas.length) return { lecturas: 0, sin_datos: [], actualizadas, retiradas: [], a_cero: [], ...recuento };
  exigirClaveZernio(db, ids.marca_id, simular);
  const retiradas = await marcarRetiradas(db, ids, elegidas, simular, opciones.fetch);
  const pubs = elegidas.filter((p) => !retiradas.includes(p.id));
  if (!pubs.length) return { lecturas: 0, sin_datos: [], actualizadas, retiradas, a_cero: [], ...recuento };

  const desde = pubs.map((p) => p.publicada_en).filter((x): x is string => !!x).sort()[0] ?? ahoraIso();
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch: opciones.fetch });
  const posts = await conIntegracion(db, ids, "metricas.leer", async () => {
    const todas: AnaliticaPost[] = [];
    for (let pagina = 1; pagina <= MAX_PAGINAS_ANALITICAS; pagina++) {
      const lote = await zernio.leerAnaliticas({ plataforma: "instagram", desde: desde.slice(0, 10), hasta: ahora.toISOString().slice(0, 10), pagina, ids: pubs.map((p) => p.zernio_post_id) });
      todas.push(...lote);
      if (lote.length < POR_PAGINA_ANALITICAS) return todas;
    }
    // H28: la última página vino llena; puede que queden publicaciones sin leer. Que quede en Logs, no en silencio.
    registrarError(db, {
      ...ids,
      sitio: "metricas.leer",
      texto: `Zernio tiene más analíticas de las que leo de una vez (${MAX_PAGINAS_ANALITICAS} páginas de ${POR_PAGINA_ANALITICAS} desde el ${desde.slice(0, 10)}): puede que alguna publicación se quede sin lectura.`,
    });
    return todas;
  });

  let lecturas = 0;
  const sin_datos: string[] = [];
  const a_cero: string[] = [];
  const t = ahoraIso();
  db.transaction(() => {
    for (const p of pubs) {
      const a = posts.find((x) => x.postId === p.zernio_post_id || x.latePostId === p.zernio_post_id);
      const vacia = !a || [a.vistas, a.likes, a.comentarios, a.compartidos, a.guardados].every((v) => v === null);
      if (!a || vacia) {
        sin_datos.push(p.id);
        continue;
      }
      // Mejora 2 de R3-11: las vistas de Zernio son el total del Reel; si ya tenía y ahora da 0, casi seguro se borró en
      // Instagram y Zernio aún no lo sabe (tarda horas). No se guarda la fila; se avisa (un aviso por publicación).
      const antes = a.vistas === 0 ? vistasMaximas(db, p.id) : 0;
      if (antes > 0) {
        a_cero.push(p.id);
        const usuario = (db.prepare("SELECT c.usuario FROM publicacion p JOIN cuenta_social c ON c.id = p.cuenta_social_id WHERE p.id = ?").get(p.id) as { usuario: string } | undefined)?.usuario ?? "?";
        registrarError(db, {
          ...ids,
          sitio: "metricas.a_cero",
          texto: `La publicación ${p.id} de @${usuario} tenía ${antes} vistas y Zernio ahora da 0: puede que la hayas borrado en Instagram. Si es así, pulsa «Marcar como borrada» en Publicar. Mientras tanto, esas lecturas a 0 no se guardan.`,
        });
        continue;
      }
      db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, likes, comentarios, compartidos, guardados, retencion, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
        nuevoId(), ids.marca_id, ids.persona_id, p.id, t, a.vistas, a.likes, a.comentarios, a.compartidos, a.guardados, a.retencion, t, t,
      );
      lecturas++;
    }
  })();
  return { lecturas, sin_datos, actualizadas, retiradas, a_cero, ...recuento };
}

type Viva = { id: string; zernio_post_id: string; publicada_en: string | null };

/** Las publicaciones que se siguen midiendo: publicadas en Zernio, sin retirar ni borrar (el único «no volver a leer»). */
function vivasDe(db: Database.Database, marca_id: string): Viva[] {
  return db
    .prepare("SELECT id, zernio_post_id, publicada_en FROM publicacion WHERE marca_id = ? AND estado = 'publicada' AND zernio_post_id IS NOT NULL AND retirada_en IS NULL AND eliminado_en IS NULL ORDER BY publicada_en DESC, id DESC")
    .all(marca_id) as Viva[];
}

/** B5 §3: las 4 últimas lecturas de cada publicación de la marca (la más reciente primero): la racha sale de ahí. */
function ultimasLecturas(db: Database.Database, marca_id: string): Map<string, LecturaCadencia[]> {
  const filas = db
    .prepare(
      `SELECT publicacion_id, leida_en, vistas, likes, comentarios, compartidos, guardados FROM (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY publicacion_id ORDER BY leida_en DESC, id DESC) AS n
          FROM metrica WHERE marca_id = ? AND eliminado_en IS NULL) WHERE n <= 4 ORDER BY publicacion_id, n`,
    )
    .all(marca_id) as (LecturaCadencia & { publicacion_id: string })[];
  const porPub = new Map<string, LecturaCadencia[]>();
  for (const { publicacion_id, ...l } of filas) porPub.set(publicacion_id, [...(porPub.get(publicacion_id) ?? []), l]);
  return porPub;
}

/** B5 §7: la próxima lectura automática de la marca (ISO): `ahora` si alguna toca ya; null si no hay ninguna viva. */
export function proximaLecturaMarca(db: Database.Database, marca_id: string, ahora: Date): string | null {
  const vivas = vivasDe(db, marca_id);
  if (!vivas.length) return null;
  const ultimas = ultimasLecturas(db, marca_id);
  const primera = Math.min(...vivas.map((p) => Date.parse(proximaLecturaEn(p.publicada_en, ultimas.get(p.id) ?? []) ?? ahora.toISOString())));
  return new Date(Math.max(primera, ahora.getTime())).toISOString();
}

/** A5: días de la ventana de seguidores (y del periodo anterior con el que se compara). */
export const DIAS_ANALITICA_ZERNIO = 30;

export interface AnaliticaZernio {
  /** null = Zernio no la da (analíticas sin contratar: 402/403) o falló: la tarjeta no sale. */
  horas: Awaited<ReturnType<ReturnType<typeof crearClienteZernio>["mejoresHoras"]>> | null;
  seguidores: Awaited<ReturnType<ReturnType<typeof crearClienteZernio>["panelAnaliticas"]>> | null;
}

/**
 * A5: mejores horas y seguidores por día (frente al periodo anterior) según Zernio. Sin clave no llama. Un 402/403 es
 * «analíticas sin contratar»: esa parte sale null sin ruido; cualquier otro fallo también, pero queda en Logs.
 */
export async function leerAnaliticaZernio(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  opciones: { fetch?: Fetch; simular?: boolean; ahora?: Date } = {},
): Promise<AnaliticaZernio> {
  const simular = opciones.simular ?? simulando();
  if (!simular && !leerSecreto(db, ids.marca_id, "zernio")) return { horas: null, seguidores: null };
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch: opciones.fetch });
  const hasta = (opciones.ahora ?? new Date()).toISOString().slice(0, 10);
  const desde = new Date(Date.parse(hasta) - (DIAS_ANALITICA_ZERNIO - 1) * 86_400_000).toISOString().slice(0, 10);
  const oNull = async <T>(tarea: () => Promise<T>): Promise<T | null> => {
    try {
      return await tarea();
    } catch (e) {
      if (e instanceof ErrorIntegracion && (e.status === 402 || e.status === 403)) return null;
      registrarError(db, { ...ids, sitio: "metricas.zernio", texto: `No pude leer la analítica de Zernio: ${e instanceof Error ? e.message : String(e)}` });
      return null;
    }
  };
  const [horas, seguidores] = await Promise.all([oNull(() => zernio.mejoresHoras()), oNull(() => zernio.panelAnaliticas({ desde, hasta }))]);
  return { horas, seguidores };
}

/** Las vistas más altas que se han leído de una publicación (0 si ninguna). */
function vistasMaximas(db: Database.Database, publicacion_id: string): number {
  const f = db.prepare("SELECT MAX(vistas) AS m FROM metrica WHERE publicacion_id = ? AND eliminado_en IS NULL").get(publicacion_id) as { m: number | null };
  return f.m ?? 0;
}

/**
 * Regla 37: las publicaciones `pendiente` con `zernio_post_id` (programadas o que Zernio dejó en cola) se consultan en
 * Zernio antes de leer analíticas: `published` → publicada (con su publishedAt o la hora de la lectura); `failed` →
 * fallida con su error en Logs (`metricas.estado`); lo demás (programada, en cola) no cambia. Devuelve cuántas cambiaron.
 */
async function actualizarPendientes(db: Database.Database, ids: { marca_id: string; persona_id: string }, simular: boolean, fetch?: Fetch): Promise<number> {
  const pendientes = db
    .prepare("SELECT id, zernio_post_id FROM publicacion WHERE marca_id = ? AND estado = 'pendiente' AND zernio_post_id IS NOT NULL AND eliminado_en IS NULL")
    .all(ids.marca_id) as { id: string; zernio_post_id: string }[];
  if (!pendientes.length) return 0;
  exigirClaveZernio(db, ids.marca_id, simular);
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch });
  const posts = await conIntegracion(db, ids, "metricas.estado", () => zernio.buscarPublicaciones({ ids: pendientes.map((p) => p.zernio_post_id) }));
  let cambiadas = 0;
  db.transaction(() => {
    for (const p of pendientes) {
      const post = posts.find((x) => x._id === p.zernio_post_id);
      if (post && aplicarEstadoPost(db, ids, p.id, post, "metricas.estado")) cambiadas++;
    }
  })();
  return cambiadas;
}

/** Como mucho se comprueban así de publicaciones por lectura (las más recientes): una consulta a Zernio por cada una. */
const MAX_COMPROBAR_RETIRADAS = 50;

/**
 * R3-11 (hallazgo 1): un Reel borrado en Instagram sigue «published» en Zernio, pero su entrada trae
 * removedFromPlatformAt (lo detecta con su propia sincronización: horas de retraso). Se guarda en retirada_en y
 * ya no se leen sus métricas. Si Zernio no responde, se sigue leyendo y el fallo queda en Logs una vez.
 */
async function marcarRetiradas(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  pubs: { id: string; zernio_post_id: string }[],
  simular: boolean,
  fetch?: Fetch,
): Promise<string[]> {
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch });
  const retiradas: string[] = [];
  let fallo: string | null = null;
  for (const p of pubs.slice(0, MAX_COMPROBAR_RETIRADAS)) {
    try {
      const post = await zernio.obtenerPublicacion(p.zernio_post_id);
      const cuando = post ? retiradaEn(post) : null;
      if (!cuando) continue;
      db.prepare("UPDATE publicacion SET retirada_en = ?, actualizado_en = ? WHERE id = ?").run(cuando, ahoraIso(), p.id);
      retiradas.push(p.id);
    } catch (e) {
      fallo ??= e instanceof Error ? e.message : String(e);
    }
  }
  if (fallo) registrarError(db, { ...ids, sitio: "metricas.retiradas", texto: `No pude comprobar en Zernio si alguna publicación se borró de Instagram: ${fallo}` });
  return retiradas;
}

export interface GanadorPublico {
  publicacion_id: string | null;
  huella_dhash: string;
  motivo: "p80" | "manual";
  vistas: number | null;
  pegando: boolean;
  /** FR-032 (regla 44): un ganador es un vídeo. Todas sus publicaciones no borradas (huella igual o parecida). */
  publicaciones: string[];
}

/** El mismo vídeo: huella idéntica o parecida (la misma comparación que la regla de los 4 días). */
const mismoVideo = (a: string | null, b: string | null) => (a !== null && a === b) || huellasParecidas(a, b);

interface Lectura {
  publicacion_id: string;
  vistas: number | null;
  leida_en: string;
}

/** Percentil por rango más cercano: el valor por debajo del cual queda el p % de la muestra. */
export function percentil(valores: number[], p: number): number {
  const v = [...valores].sort((a, b) => a - b);
  return v[Math.max(0, Math.ceil((p / 100) * v.length) - 1)];
}

/** ¿Superó las vistas de «pegando» durante sus primeras 24 h? Solo cuentan lecturas hechas dentro de esas 24 h. */
function pegandoPublicaciones(db: Database.Database, marca_id: string, umbral: number): Set<string> {
  const filas = db
    .prepare(
      `SELECT p.id FROM publicacion p JOIN metrica m ON m.publicacion_id = p.id AND m.eliminado_en IS NULL
        WHERE p.marca_id = ? AND p.publicada_en IS NOT NULL AND m.vistas > ? AND m.leida_en <= strftime('%Y-%m-%dT%H:%M:%SZ', p.publicada_en, '+24 hours')
        GROUP BY p.id`,
    )
    .all(marca_id, umbral) as { id: string }[];
  return new Set(filas.map((f) => f.id));
}

/** Publicaciones (no borradas) con huella: primero las publicadas y, entre ellas, la más reciente. */
function publicacionesConHuella(db: Database.Database, marca_id: string): { id: string; huella_dhash: string }[] {
  return db
    .prepare(
      `SELECT p.id, v.huella_dhash FROM publicacion p JOIN version v ON v.id = p.version_id
        WHERE p.marca_id = ? AND p.eliminado_en IS NULL AND v.huella_dhash IS NOT NULL
        ORDER BY (p.estado = 'publicada') DESC, p.publicada_en DESC, p.id DESC`,
    )
    .all(marca_id) as { id: string; huella_dhash: string }[];
}

/** El umbral de «pegando» de la marca (regla 31); si la columna no tuviera valor, el de siempre. */
export function umbralPegando(db: Database.Database, marca_id: string): number {
  const f = db.prepare("SELECT umbral_pegando FROM marca WHERE id = ?").get(marca_id) as { umbral_pegando: number | null } | undefined;
  return f?.umbral_pegando ?? UMBRAL_PEGANDO;
}

export function calcularGanadores(
  db: Database.Database,
  marca_id: string,
  ahora: Date = new Date(),
): { ganadores: GanadorPublico[]; p80: Record<string, number>; aviso: string | null; aviso_en: string | null; pegando: string[]; umbral_pegando: number } {
  const limite = new Date(ahora.getTime() - HORAS_MINIMAS_GANADOR * 3_600_000).toISOString();
  const desde = new Date(ahora.getTime() - DIAS_VENTANA_GANADOR * 86_400_000).toISOString();
  const pubs = db
    .prepare(
      `SELECT p.id, v.huella_dhash, c.red FROM publicacion p LEFT JOIN version v ON v.id = p.version_id LEFT JOIN cuenta_social c ON c.id = p.cuenta_social_id
        WHERE p.marca_id = ? AND p.estado = 'publicada' AND p.eliminado_en IS NULL AND p.publicada_en IS NOT NULL AND p.publicada_en <= ? AND p.publicada_en > ?`,
    )
    .all(marca_id, limite, desde) as { id: string; huella_dhash: string | null; red: string | null }[];
  // La última lectura de cada publicación, elegida en SQLite: la lectura horaria suma una fila por publicación y hora,
  // y traerlas todas a memoria para quedarse con la última crecía sin fin.
  const ultimas = new Map<string, Lectura>();
  const sqlUltimas = `SELECT publicacion_id, vistas, leida_en FROM (
      SELECT publicacion_id, vistas, leida_en, ROW_NUMBER() OVER (PARTITION BY publicacion_id ORDER BY leida_en DESC, id DESC) AS n
        FROM metrica WHERE marca_id = ? AND eliminado_en IS NULL AND vistas IS NOT NULL
    ) WHERE n = 1`;
  for (const m of db.prepare(sqlUltimas).all(marca_id) as Lectura[]) ultimas.set(m.publicacion_id, m);
  const medidas = pubs.filter((p) => ultimas.has(p.id)).map((p) => ({ ...p, vistas: ultimas.get(p.id)!.vistas as number }));
  const umbral_pegando = umbralPegando(db, marca_id);
  const pegando = pegandoPublicaciones(db, marca_id, umbral_pegando);
  // Tanda 2 §11: el P80 va por red (cada red tiene su escala de vistas); una red con menos de 5 medidas no lo tiene.
  const p80: Record<string, number> = {};
  const candidatas: { id: string; huella_dhash: string; vistas: number }[] = [];
  for (const red of new Set(medidas.map((m) => m.red))) {
    const deRed = medidas.filter((m) => m.red === red);
    if (red === null || deRed.length < MINIMO_PARA_P80) continue;
    const corte = percentil(deRed.map((m) => m.vistas), 80);
    p80[red] = corte;
    candidatas.push(...deRed.filter((m): m is typeof m & { huella_dhash: string } => m.vistas >= corte && m.vistas > 0 && !!m.huella_dhash));
  }
  const manuales = (db.prepare("SELECT huella_dhash FROM ganador WHERE marca_id = ? AND motivo = 'manual' AND eliminado_en IS NULL").all(marca_id) as { huella_dhash: string }[]).map((g) => g.huella_dhash);
  const ganadores = agruparGanadores({
    candidatas,
    elegibles: pubs,
    todas: publicacionesConHuella(db, marca_id),
    manuales,
    vistasDe: (id) => ultimas.get(id)?.vistas ?? null,
    pegando,
  });
  return { ganadores, p80, ...avisoGanadores(p80, medidas.length), pegando: [...pegando], umbral_pegando };
}

/** El aviso (regla 32: en español y en inglés) cuando no hay bastantes publicaciones para el P80; null si las hay. */
export function avisoGanadores(p80: Record<string, number>, medidas: number): { aviso: string | null; aviso_en: string | null } {
  if (Object.keys(p80).length > 0) return { aviso: null, aviso_en: null };
  return {
    aviso: `Hacen falta al menos ${MINIMO_PARA_P80} publicaciones con ${HORAS_MINIMAS_GANADOR} horas y métricas para calcular el 20 % mejor (hay ${medidas}).`,
    aviso_en: `At least ${MINIMO_PARA_P80} posts that are ${HORAS_MINIMAS_GANADOR} hours old and have metrics are needed to work out the top 20% (there are ${medidas}).`,
  };
}

export interface EntradaGanadores {
  /** Las publicaciones que llegan al P80 (vistas ≥ P80 y > 0, con huella). */
  candidatas: { id: string; huella_dhash: string; vistas: number }[];
  /** Las publicadas con 48 h (con o sin lectura): las primeras donde buscar la publicación de un manual. */
  elegibles: { id: string; huella_dhash: string | null }[];
  /** Todas las no borradas con huella, primero las publicadas y la más reciente (para reunir las de cada vídeo). */
  todas: { id: string; huella_dhash: string }[];
  /** Huellas de los marcados a mano (no borrados). */
  manuales: string[];
  vistasDe: (publicacion_id: string) => number | null;
  pegando: Set<string>;
}

/**
 * Una fila por vídeo (regla 44): las candidatas del mismo vídeo (huella igual o parecida) son un ganador, el de más
 * vistas; luego los manuales de otros vídeos; y a cada ganador, todas sus publicaciones y si alguna va «pegando».
 * La usan el modo local (calcularGanadores) y el central (lib/central/ganadores.ts): el parecido no se hace en SQL.
 */
export function agruparGanadores(e: EntradaGanadores): GanadorPublico[] {
  const ganadores: GanadorPublico[] = [];
  for (const m of e.candidatas) {
    // Regla 44: otra publicación del mismo vídeo no es otro ganador; la de más vistas lo representa.
    const ya = ganadores.find((g) => mismoVideo(g.huella_dhash, m.huella_dhash));
    if (!ya) ganadores.push({ publicacion_id: m.id, huella_dhash: m.huella_dhash, motivo: "p80", vistas: m.vistas, pegando: false, publicaciones: [] });
    else if (m.vistas > (ya.vistas ?? 0)) Object.assign(ya, { publicacion_id: m.id, huella_dhash: m.huella_dhash, vistas: m.vistas });
  }
  for (const huella of e.manuales) {
    if (ganadores.some((x) => mismoVideo(x.huella_dhash, huella))) continue;
    // A6: si su publicación aún no tiene 48 h (o no está en el cálculo), se busca igualmente para unirla a su fila.
    const pub = e.elegibles.find((p) => mismoVideo(p.huella_dhash, huella)) ?? e.todas.find((p) => mismoVideo(p.huella_dhash, huella));
    ganadores.push({ publicacion_id: pub?.id ?? null, huella_dhash: huella, motivo: "manual", vistas: pub ? e.vistasDe(pub.id) : null, pegando: false, publicaciones: [] });
  }
  for (const g of ganadores) {
    const delVideo = e.todas.filter((p) => mismoVideo(p.huella_dhash, g.huella_dhash)).map((p) => p.id);
    if (g.publicacion_id && !delVideo.includes(g.publicacion_id)) delVideo.unshift(g.publicacion_id);
    g.publicaciones = delVideo;
    g.pegando = delVideo.some((id) => e.pegando.has(id));
  }
  return ganadores;
}

/** ¿Es el mismo vídeo? (para lib/central/ganadores.ts, que no marca dos veces el mismo). */
export const esMismoVideo = mismoVideo;

export function marcarGanadorManual(db: Database.Database, ids: { marca_id: string; persona_id: string }, publicacion_id: unknown): GanadorPublico {
  if (typeof publicacion_id !== "string" || !publicacion_id.trim()) throw new ErrorApiLocal("datos_invalidos", "Indica la publicación que quieres marcar como ganadora.", 400, {
    mensaje_en: "Choose the post you want to mark as a winner.",
    campo: "publicacion_id",
  });
  const f = db
    .prepare("SELECT p.id, v.huella_dhash FROM publicacion p LEFT JOIN version v ON v.id = p.version_id WHERE p.id = ? AND p.marca_id = ? AND p.eliminado_en IS NULL")
    .get(publicacion_id.trim(), ids.marca_id) as { id: string; huella_dhash: string | null } | undefined;
  if (!f) throw new ErrorApiLocal("no_encontrado", "No existe esa publicación.", 404);
  if (!f.huella_dhash) throw new ErrorApiLocal("sin_huella", "Esa publicación no tiene huella de vídeo, así que no se puede marcar como ganadora.");
  const marcadas = db.prepare("SELECT huella_dhash FROM ganador WHERE marca_id = ? AND motivo = 'manual' AND eliminado_en IS NULL").all(ids.marca_id) as { huella_dhash: string }[];
  if (!marcadas.some((m) => mismoVideo(m.huella_dhash, f.huella_dhash))) {
    const t = ahoraIso();
    db.prepare("INSERT INTO ganador (id, marca_id, persona_id, huella_dhash, motivo, marcado_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'manual', ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, f.huella_dhash, t, t, t);
  }
  const g = calcularGanadores(db, ids.marca_id).ganadores.find((x) => x.publicaciones.includes(f.id));
  return g ?? { publicacion_id: f.id, huella_dhash: f.huella_dhash, motivo: "manual", vistas: null, pegando: false, publicaciones: [f.id] };
}
