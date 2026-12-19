// Ganchos que aprenden en el trabajo «versiones» (decisión 3.6; diseño 2026-12-16-ganchos-que-aprenden §4 y §7): como
// primer paso, antes del motor, Claude escribe los 5 ganchos con la transcripción del clip y los 6 mejores y 4 peores
// ganchos medidos a 24 h. En local, de la marca; en modo central, del cliente entero (función ganchos_medidos del central,
// sin persona ni cuenta) y, si el central no responde, de la base local. Si algo falla, el motor usa sus plantillas.
import type Database from "better-sqlite3";
import { leerClip } from "./brutos";
import { leerMarca } from "./marca";
import { marcaEnPrompt } from "./guiones";
import { transcripcionDelClip } from "./versiones-opciones";
import {
  ajustesGanchos,
  elegirMedidos,
  llamadasClaudeHoy,
  mediaPorOrigen,
  medidasDePublicaciones,
  pedirGanchos,
  publicacionesMedibles,
  MINIMO_MEDIDOS,
  type AspectoGancho,
  type MedidaGancho,
  type MediaPorOrigen,
  type Medidos,
} from "./ganchos-aprenden";
import { hayCentral } from "./central/config";
import { crearClienteCentral } from "./central/cliente";
import { tokenCentralDeAlguna } from "./central/sesion-central";

/** Lee del central las medidas de los ganchos del cliente (gancho, tipo, publicada_en, vistas_24h). */
export type LectorCentralGanchos = (cliente: string, senal?: AbortSignal) => Promise<MedidaGancho[]>;

let lectorInyectado: LectorCentralGanchos | null = null;
/** Solo para pruebas: un lector del central falso (vale también sin modo central). `null` vuelve al de verdad. */
export function fijarLectorCentralGanchos(l: LectorCentralGanchos | null): void {
  lectorInyectado = l;
}

/** La respuesta de ganchos_medidos(cliente) (central 20261223000100), comprobada fila a fila. */
export function leerMedidasCentral(datos: unknown): MedidaGancho[] {
  if (!Array.isArray(datos)) throw new Error("ganchos_medidos no devolvió una lista");
  return datos
    .filter((d): d is Record<string, unknown> => !!d && typeof d === "object")
    .filter((d) => typeof d.gancho === "string" && typeof d.publicada_en === "string" && typeof d.vistas_24h === "number")
    .map((d) => ({
      gancho: d.gancho as string,
      tipo: typeof d.tipo === "string" ? d.tipo : null,
      origen: typeof d.origen === "string" ? d.origen : null,
      publicada_en: d.publicada_en as string,
      vistas_24h: d.vistas_24h as number,
    }));
}

function lectorCentral(db: Database.Database): LectorCentralGanchos | null {
  if (lectorInyectado) return lectorInyectado;
  if (!hayCentral()) return null;
  return async (cliente, senal) => {
    const sesion = await tokenCentralDeAlguna(db);
    if (!sesion) throw new Error("sin sesión del central");
    const q = crearClienteCentral(sesion.token).rpc("ganchos_medidos", { cliente });
    const r = await (senal ? q.abortSignal(senal) : q);
    if (r.error) throw new Error(r.error.message);
    return leerMedidasCentral(r.data);
  };
}

/** Las medidas de los ganchos de la marca (local) o del cliente entero (central; si falla, las locales). */
export async function medidasDeLaMarca(db: Database.Database, marca_id: string, senal?: AbortSignal): Promise<MedidaGancho[]> {
  const leer = lectorCentral(db);
  if (leer) {
    try {
      return await leer(marca_id, senal);
    } catch {
      /* sin central: se aprende de lo que hay en este equipo */
    }
  }
  return medidasDePublicaciones(publicacionesMedibles(db, marca_id));
}

/** Los 6 mejores y 4 peores de la marca o del cliente entero (diseño §3). */
export async function medidosDeLaMarca(db: Database.Database, marca_id: string, ahora: Date = new Date()): Promise<Medidos> {
  return elegirMedidos(await medidasDeLaMarca(db, marca_id), ahora);
}

/** Recortar (tanda 3 §15): solo lo que se dice al empezar el clip (primera_frase; decisión del dueño 18-dic: ia y manual
 * son texto en pantalla), al menos 10 y sin esperar al central más de 3 s (si se agota, la base local). */
const ORIGENES_RECORTAR = new Set(["primera_frase"]);
export const MINIMO_RECORTAR = 10;
export const ESPERA_CENTRAL_MS = 3000;

export async function ganchosParaRecortar(
  db: Database.Database,
  marca_id: string,
  espera_ms = ESPERA_CENTRAL_MS,
): Promise<{ mejores: string[]; peores: string[] } | undefined> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const corte = new AbortController();
  const agotado = new Promise<null>((r) => (reloj = setTimeout(() => (corte.abort(), r(null)), espera_ms)));
  const medidas =
    (await Promise.race([medidasDeLaMarca(db, marca_id, corte.signal), agotado]).finally(() => clearTimeout(reloj))) ??
    medidasDePublicaciones(publicacionesMedibles(db, marca_id)); // el central se agotó: las de este equipo
  const m = elegirMedidos(medidas.filter((x) => ORIGENES_RECORTAR.has(x.origen ?? "")), new Date());
  if (m.medidos < MINIMO_RECORTAR) return undefined;
  return { mejores: m.mejores.map((g) => g.gancho), peores: m.peores.map((g) => g.gancho) };
}

export interface EntradaGanchos {
  opciones: Record<string, unknown>;
  dominio: Record<string, string>;
}

/**
 * Primer paso del trabajo «versiones»: con «Ganchos que aprenden» encendido y sin ganchos a mano, pide los 5 ganchos a
 * Claude. Si llegan, van al motor (opciones.ganchos) y el origen pasa a «ia». Nunca lanza: si algo falla, sigue igual
 * (plantillas o primera frase) con un aviso.
 */
export async function prepararGanchosDelTrabajo(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  e: EntradaGanchos,
): Promise<EntradaGanchos & { aviso: string | null }> {
  const sinCambios = { opciones: e.opciones, dominio: e.dominio, aviso: null };
  const clip_id = e.dominio.clip_id;
  if (!clip_id || Array.isArray(e.opciones.ganchos) || !ajustesGanchos(db, ids.marca_id).ganchos_ia) return sinCambios;
  try {
    const clip = leerClip(db, ids.marca_id, clip_id);
    if (!clip) return sinCambios;
    const tr = transcripcionDelClip(db, ids.marca_id, clip);
    const transcripcion = tr ? tr.palabras.map((p) => p.texto).join(" ") : "";
    const usados = (
      db
        .prepare("SELECT DISTINCT gancho_pantalla FROM version WHERE clip_id = ? AND marca_id = ? AND gancho_pantalla IS NOT NULL ORDER BY gancho_pantalla")
        .all(clip_id, ids.marca_id) as { gancho_pantalla: string }[]
    ).map((v) => v.gancho_pantalla);
    const medidos = await medidosDeLaMarca(db, ids.marca_id);
    const r = await pedirGanchos(db, ids, { clip_id, transcripcion, medidos, usados, marca: marcaEnPrompt(db, leerMarca(db, ids.marca_id)) });
    if (!r.ganchos) return { ...sinCambios, aviso: r.aviso };
    return { opciones: { ...e.opciones, ganchos: r.ganchos }, dominio: { ...e.dominio, gancho_origen: "ia" }, aviso: null };
  } catch (err) {
    return { ...sinCambios, aviso: `No pude preparar los ganchos con Claude (${(err as Error)?.message ?? "error"}): salen de las plantillas.` };
  }
}

export interface GanchosAprenden extends Medidos {
  ganchos_ia: boolean;
  claude_tope_dia: number;
  gancho_aspecto: AspectoGancho;
  llamadas_hoy: number;
  quedan_hoy: number;
  minimo: number;
  por_origen: MediaPorOrigen[];
}

/** GET /api/ganchos/aprenden: los ajustes, las llamadas de hoy y lo que verá Claude. Solo lee: 0 llamadas. */
export async function leerGanchosAprenden(db: Database.Database, marca_id: string, ahora: Date = new Date()): Promise<GanchosAprenden> {
  const ajustes = ajustesGanchos(db, marca_id);
  const llamadas_hoy = llamadasClaudeHoy(db, marca_id, ahora);
  const medidas = await medidasDeLaMarca(db, marca_id);
  return {
    ...ajustes,
    llamadas_hoy,
    quedan_hoy: Math.max(0, ajustes.claude_tope_dia - llamadas_hoy),
    ...elegirMedidos(medidas, ahora),
    minimo: MINIMO_MEDIDOS,
    por_origen: mediaPorOrigen(medidas, ahora),
  };
}
