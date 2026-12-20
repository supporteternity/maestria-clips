// F5a (A6): datos del Inicio por rol y de Contenido publicado, leídos del central con el JWT de la persona. Las cuentas
// las hace el central (kpis y metricas_por, con la RLS del rol): la app solo elige ventanas y cliente y las junta.
import { ErrorApiLocal } from "../api";
import { crearClienteCentral } from "./cliente";

export interface KpisPanel {
  subidos: number;
  editados: number;
  pegando: number;
  vistas: number;
  likes: number;
  comentarios: number;
  compartidos: number;
  cuentas_activas: number;
}

export interface FilaDesglose {
  clave: string;
  nombre: string;
  red: string | null;
  tipo: string | null;
  publicada_en: string | null;
  publicados: number;
  vistas: number;
  likes: number;
  comentarios: number;
  compartidos: number;
}

export interface Panel {
  desde: string;
  hasta: string;
  kpis: KpisPanel;
  umbral_pegando: number;
  por_red: FilaDesglose[];
  por_clipper: FilaDesglose[];
  por_cuenta: FilaDesglose[];
  /** Fase 9 (V2-FR-013): una fila por cliente, solo con «Todos los clientes»; si no, vacío. */
  por_cliente: FilaDesglose[];
  pegando: FilaDesglose[];
  objetivos: { clips_hoy: number; trials_hoy: number; meta_clips_dia: number; meta_trials_dia: number };
}

export interface Publicado {
  umbral_pegando: number;
  publicaciones: FilaDesglose[];
  pegando: FilaDesglose[];
}

const DIA_MS = 24 * 3_600_000;
/** «Desde siempre» para Contenido publicado. */
const SIEMPRE = "1970-01-01T00:00:00.000Z";

function falloCentral(error: { message?: string } | null): ErrorApiLocal {
  return new ErrorApiLocal("sin_conexion", `No puedo leer las métricas del servidor central${error?.message ? ` (${error.message})` : ""}.`, 503, {
    mensaje_en: "I can't read the metrics from the central server.",
  });
}

const n = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0)) || 0;
const s = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

function aFila(f: Record<string, unknown>): FilaDesglose {
  return {
    clave: String(f.clave ?? ""),
    nombre: String(f.nombre ?? ""),
    red: s(f.red),
    tipo: s(f.tipo),
    publicada_en: s(f.publicada_en),
    publicados: n(f.publicados),
    vistas: n(f.vistas),
    likes: n(f.likes),
    comentarios: n(f.comentarios),
    compartidos: n(f.compartidos),
  };
}

type Rpc = (nombre: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;

async function llamarRpc(rpc: Rpc, nombre: string, args: Record<string, unknown>): Promise<unknown> {
  let r: { data: unknown; error: { message?: string } | null };
  try {
    r = await rpc(nombre, args);
  } catch (e) {
    throw falloCentral({ message: (e as Error).message });
  }
  if (r.error) throw falloCentral(r.error);
  return r.data;
}

async function kpis(rpc: Rpc, cliente: string | null, desde: string, hasta: string): Promise<KpisPanel> {
  const d = await llamarRpc(rpc, "kpis", { cliente, desde, hasta });
  const f = ((Array.isArray(d) ? d[0] : d) ?? {}) as Record<string, unknown>;
  return {
    subidos: n(f.subidos),
    editados: n(f.editados),
    pegando: n(f.pegando),
    vistas: n(f.vistas),
    likes: n(f.likes),
    comentarios: n(f.comentarios),
    compartidos: n(f.compartidos),
    cuentas_activas: n(f.cuentas_activas),
  };
}

async function desglose(rpc: Rpc, cliente: string | null, desde: string, hasta: string, por: "red" | "clipper" | "cuenta" | "publicacion"): Promise<FilaDesglose[]> {
  const d = await llamarRpc(rpc, "metricas_por", { cliente, desde, hasta, por });
  return ((Array.isArray(d) ? d : []) as Record<string, unknown>[]).map(aFila);
}

/**
 * Fase 9: lo ganado por cliente (metricas_por con por = 'cliente', migración 20261222000100). Un central sin esa
 * migración contesta «Desglose desconocido» (22023): el panel sale igual, sin el desglose.
 */
async function desglosePorCliente(rpc: Rpc, desde: string, hasta: string): Promise<FilaDesglose[]> {
  let r: { data: unknown; error: ({ message?: string; code?: string }) | null };
  try {
    r = await rpc("metricas_por", { cliente: null, desde, hasta, por: "cliente" });
  } catch (e) {
    throw falloCentral({ message: (e as Error).message });
  }
  if (r.error) {
    if (r.error.code === "22023" && /desglose desconocido/i.test(r.error.message ?? "")) return [];
    throw falloCentral(r.error);
  }
  return ((Array.isArray(r.data) ? r.data : []) as Record<string, unknown>[]).map(aFila);
}

async function ajustes(access: string): Promise<{ umbral_pegando: number; meta_clips_dia: number; meta_trials_dia: number }> {
  const r = await crearClienteCentral(access).from("ajuste_global").select("umbral_pegando, meta_clips_dia, meta_trials_dia").eq("id", "global").maybeSingle();
  if (r.error) throw falloCentral(r.error);
  const a = (r.data ?? {}) as Record<string, unknown>;
  // Los valores por defecto del central (contrato): si la fila no se puede leer, los mismos.
  return { umbral_pegando: n(a.umbral_pegando ?? 10000), meta_clips_dia: n(a.meta_clips_dia ?? 5), meta_trials_dia: n(a.meta_trials_dia ?? 10) };
}

/** Medianoche local de `ahora` (los «hoy» de la maqueta: subidos y editados hoy). */
function inicioDelDia(ahora: Date): Date {
  const d = new Date(ahora);
  d.setHours(0, 0, 0, 0);
  return d;
}

const pegan = (filas: FilaDesglose[], umbral: number) => filas.filter((f) => f.vistas > 0 && f.vistas >= umbral);

/** Periodos de la portada (C1, como la maqueta): Hoy, Ayer, Semana, Mes, Todo y unas fechas elegidas. */
export const PERIODOS = ["hoy", "ayer", "semana", "mes", "todo", "fechas"] as const;
export type Periodo = (typeof PERIODOS)[number];

export interface OpcionesPanel {
  periodo?: Periodo;
  /** Solo con periodo «fechas»: días «AAAA-MM-DD» (los dos incluidos, en la hora de este equipo). */
  desde?: string;
  hasta?: string;
  /** Interruptor «Solo Trial Reels»: las métricas de publicaciones, solo con los trials. */
  soloTrial?: boolean;
  /** Rol en el cliente activo: el usuario no ve «Clippers hoy». */
  rol?: string | null;
  /** «Todos los clientes» (?cliente=todos): la ruta lo deja solo a superadmin y admin. */
  todos?: boolean;
}

export interface Tramo {
  desde: string;
  hasta: string;
}

/** Ventanas de un periodo: la de los eventos (subidos/editados), la de las métricas y las del periodo anterior. */
export interface Ventanas {
  eventos: Tramo;
  metricas: Tramo;
  antes: { eventos: Tramo; metricas: Tramo } | null;
}

export interface VistasDia {
  /** «AAAA-MM-DD» en la hora de este equipo. */
  dia: string;
  vistas: number;
}

export interface FilaClipperHoy {
  persona_id: string;
  nombre: string;
  cuentas: number;
  clips_hoy: number;
  trials_hoy: number;
  en_prueba: boolean;
}

export interface PortadaPanel {
  periodo: Periodo;
  /** Fase 9: los datos son de «Todos los clientes» (cliente null), con el desglose `por_cliente`. */
  todos: boolean;
  solo_trial: boolean;
  /** Los KPIs del periodo anterior (para «+12 % vs ayer»); null con «todo». */
  kpis_antes: KpisPanel | null;
  /** Vistas ganadas cada día de los 14 que acaban con el periodo. */
  vistas_dia: VistasDia[];
  /** Los 3 clippers con más vistas en 30 días (el podio). */
  top_clippers: { clave: string; nombre: string; vistas: number }[];
  /** Clips y trials de hoy por clipper; null para el usuario o sin cliente elegido. */
  clippers_hoy: FilaClipperHoy[] | null;
  /** Última lectura de métricas que ve esta persona (para «actualizadas hace 12 min»). */
  actualizado_en: string | null;
}

const DIAS_GRAFICO = 14;
const DIAS_PODIO = 30;

/** Día local «AAAA-MM-DD» de una fecha. */
export function diaLocalDe(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** «AAAA-MM-DD» → medianoche local de ese día; null si no es una fecha real. */
function diaDe(texto: string | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? "");
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return diaLocalDe(d) === texto ? d : null;
}

const conDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
const tramo = (desde: Date, hasta: Date): Tramo => ({ desde: desde.toISOString(), hasta: hasta.toISOString() });

function periodoInvalido(mensaje: string, mensaje_en: string): ErrorApiLocal {
  return new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo: "periodo" });
}

/**
 * Ventanas de cada periodo. «hoy» es el de la F5a: subidos y editados desde medianoche y el resto en 24 h, frente a la
 * misma franja de ayer. «ayer», de medianoche a medianoche; «semana» y «mes», los últimos 7 y 30 días; «todo», desde
 * siempre (sin comparación); «fechas», del primer día a las 00:00 al día siguiente del último.
 */
export function ventanasDe(periodo: Periodo, ahora: Date, desde?: string, hasta?: string): Ventanas {
  const hoy = inicioDelDia(ahora);
  const atras = (n: number): Ventanas => {
    const t = tramo(new Date(ahora.getTime() - n * DIA_MS), ahora);
    const a = tramo(new Date(ahora.getTime() - 2 * n * DIA_MS), new Date(ahora.getTime() - n * DIA_MS));
    return { eventos: t, metricas: t, antes: { eventos: a, metricas: a } };
  };
  switch (periodo) {
    case "hoy":
      return {
        eventos: tramo(hoy, ahora),
        metricas: tramo(new Date(ahora.getTime() - DIA_MS), ahora),
        antes: { eventos: tramo(conDias(hoy, -1), conDias(ahora, -1)), metricas: tramo(new Date(ahora.getTime() - 2 * DIA_MS), new Date(ahora.getTime() - DIA_MS)) },
      };
    case "ayer": {
      const t = tramo(conDias(hoy, -1), hoy);
      const a = tramo(conDias(hoy, -2), conDias(hoy, -1));
      return { eventos: t, metricas: t, antes: { eventos: a, metricas: a } };
    }
    case "semana":
      return atras(7);
    case "mes":
      return atras(30);
    case "todo": {
      const t = { desde: SIEMPRE, hasta: ahora.toISOString() };
      return { eventos: t, metricas: t, antes: null };
    }
    case "fechas": {
      const d = diaDe(desde);
      const h = diaDe(hasta);
      if (!d || !h) throw periodoInvalido("Elige las fechas con el formato AAAA-MM-DD.", "Pick the dates as YYYY-MM-DD.");
      if (d > h) throw periodoInvalido("La fecha de inicio va antes que la de fin.", "The start date must come before the end date.");
      const fin = conDias(h, 1);
      const dias = Math.round((fin.getTime() - d.getTime()) / DIA_MS);
      const t = tramo(d, fin);
      const a = tramo(conDias(d, -dias), d);
      return { eventos: t, metricas: t, antes: { eventos: a, metricas: a } };
    }
  }
}

/** Lee el periodo de la consulta (?periodo=…&desde=…&hasta=…&trial=1); sin periodo, «hoy». */
export function opcionesDeConsulta(q: URLSearchParams): OpcionesPanel {
  const p = q.get("periodo") ?? "hoy";
  if (!(PERIODOS as readonly string[]).includes(p)) throw periodoInvalido(`Periodo desconocido: ${p}.`, `Unknown period: ${p}.`);
  return { periodo: p as Periodo, desde: q.get("desde") ?? undefined, hasta: q.get("hasta") ?? undefined, soloTrial: q.get("trial") === "1", todos: q.get("cliente") === "todos" };
}

const esTrial = (f: FilaDesglose) => f.tipo === "trial";
const suma = (filas: FilaDesglose[], k: "vistas" | "likes" | "comentarios" | "compartidos") => filas.reduce((s, f) => s + f[k], 0);

/** Junta filas de publicaciones por una clave (desglose hecho en la app, para «Solo Trial Reels»). */
function juntar(filas: FilaDesglose[], clave: (f: FilaDesglose) => string | null, nombre: (f: FilaDesglose) => string, red: (f: FilaDesglose) => string | null): FilaDesglose[] {
  const m = new Map<string, FilaDesglose>();
  for (const f of filas) {
    const k = clave(f);
    if (k === null) continue;
    const x = m.get(k) ?? { clave: k, nombre: nombre(f), red: red(f), tipo: null, publicada_en: null, publicados: 0, vistas: 0, likes: 0, comentarios: 0, compartidos: 0 };
    x.publicados += 1;
    x.vistas += f.vistas;
    x.likes += f.likes;
    x.comentarios += f.comentarios;
    x.compartidos += f.compartidos;
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.vistas - a.vistas || a.clave.localeCompare(b.clave));
}

/** De qué clipper y de qué cliente es cada publicación (la RLS de `publicacion` decide qué se ve). */
async function personasDe(access: string, ids: string[]): Promise<{ persona: Map<string, string>; cliente: Map<string, string> }> {
  const filas: { id: string; persona_id: string; cliente_id: string }[] = [];
  // Por trozos de 200 ids: miles de ids en una sola URL pasan del tope de la pasarela de Supabase.
  for (let i = 0; i < ids.length; i += 200) {
    const r = await crearClienteCentral(access).from("publicacion").select("id, persona_id, cliente_id").in("id", ids.slice(i, i + 200));
    if (r.error) throw falloCentral(r.error);
    filas.push(...((r.data ?? []) as typeof filas));
  }
  return { persona: new Map(filas.map((x) => [x.id, String(x.persona_id)])), cliente: new Map(filas.map((x) => [x.id, String(x.cliente_id)])) };
}

/** Los KPIs de métricas (vistas, likes, comentarios, compartidos y pegando) con solo los trials. */
function kpisTrial(base: KpisPanel, pubs: FilaDesglose[], umbral: number): KpisPanel {
  const t = pubs.filter(esTrial);
  return { ...base, vistas: suma(t, "vistas"), likes: suma(t, "likes"), comentarios: suma(t, "comentarios"), compartidos: suma(t, "compartidos"), pegando: pegan(t, umbral).length };
}

async function ultimaLectura(access: string): Promise<string | null> {
  try {
    const r = await crearClienteCentral(access).from("metrica").select("leida_en").is("eliminado_en", null).order("leida_en", { ascending: false }).limit(1);
    const f = ((r.data ?? []) as { leida_en?: string }[])[0];
    return r.error ? null : s(f?.leida_en);
  } catch {
    return null; // Solo es el «actualizadas hace…»: sin él, la portada sigue.
  }
}

/** Una carga de la portada no repite llamadas: las que llevan el mismo nombre y argumentos se hacen una vez. */
function rpcSinRepetir(rpc: Rpc): Rpc {
  const hechas = new Map<string, PromiseLike<{ data: unknown; error: { message?: string } | null }>>();
  return (nombre, args) => {
    const firma = JSON.stringify([nombre, args]);
    let r = hechas.get(firma);
    if (!r) {
      r = Promise.resolve(rpc(nombre, args));
      hechas.set(firma, r);
    }
    return r;
  };
}

/** El central aún no tiene la función (proyecto sin la migración): PostgREST da PGRST202, Postgres 42883. */
const faltaFuncion = (e: { message?: string; code?: string } | null) => !!e && (e.code === "PGRST202" || e.code === "42883");

/**
 * Vistas ganadas en cada día del gráfico: una sola `vistas_por_dia` con los cortes (las medianoches locales y el último
 * sin pasar de ahora). Con un central que aún no la tiene, una `metricas_por` por día, como antes.
 */
async function vistasPorDia(rpc: Rpc, cliente: string | null, dias: Date[], ahora: Date, soloTrial: boolean): Promise<VistasDia[]> {
  const fines = dias.map((d) => new Date(Math.min(conDias(d, 1).getTime(), ahora.getTime())));
  const cortes = [dias[0].toISOString(), ...fines.map((f) => f.toISOString())];
  let r: { data: unknown; error: ({ message?: string; code?: string }) | null };
  try {
    r = await rpc("vistas_por_dia", { cliente, cortes, solo_trial: soloTrial });
  } catch (e) {
    throw falloCentral({ message: (e as Error).message });
  }
  if (!r.error) {
    const filas = (Array.isArray(r.data) ? r.data : []) as Record<string, unknown>[];
    const porN = new Map(filas.map((f) => [n(f.n), n(f.vistas)]));
    return dias.map((d, i) => ({ dia: diaLocalDe(d), vistas: porN.get(i + 1) ?? 0 }));
  }
  if (!faltaFuncion(r.error)) throw falloCentral(r.error);
  return Promise.all(
    dias.map(async (d, i) => {
      const filas = await desglose(rpc, cliente, d.toISOString(), fines[i].toISOString(), "publicacion");
      return { dia: diaLocalDe(d), vistas: suma(soloTrial ? filas.filter(esTrial) : filas, "vistas") };
    }),
  );
}

async function clippersHoy(rpc: Rpc, cliente: string, ahora: Date): Promise<FilaClipperHoy[]> {
  const hoy = inicioDelDia(ahora);
  const d = await llamarRpc(rpc, "resumen_clippers", { cliente, desde: hoy.toISOString(), hasta: conDias(hoy, 1).toISOString() });
  return ((Array.isArray(d) ? d : []) as Record<string, unknown>[]).map((f) => ({
    persona_id: String(f.persona_id ?? ""),
    nombre: String(f.nombre ?? ""),
    cuentas: n(f.cuentas),
    clips_hoy: n(f.clips),
    trials_hoy: n(f.trials),
    en_prueba: !!f.en_prueba,
  }));
}

/** Inicio por rol (V2-FR-041 y portada C1): KPIs del periodo y del anterior, desgloses, vistas por día, podio,
 *  «Clippers hoy» y objetivos del día. Con «Solo Trial Reels», lo que sale de publicaciones cuenta solo los trials. */
export async function leerPanel(access: string, cliente: string | null, ahora: Date = new Date(), opciones: OpcionesPanel = {}): Promise<Panel & PortadaPanel> {
  const c = crearClienteCentral(access);
  const rpc = rpcSinRepetir((nombre, args) => c.rpc(nombre, args));
  const periodo = opciones.periodo ?? "hoy";
  const soloTrial = !!opciones.soloTrial;
  const v = ventanasDe(periodo, ahora, opciones.desde, opciones.hasta);
  const hoy = inicioDelDia(ahora).toISOString();
  const m = v.metricas;
  // Los 14 días del gráfico acaban el día en que acaba el periodo (sin pasar de ahora).
  const finGrafico = new Date(Math.min(Date.parse(m.hasta), ahora.getTime()) - 1);
  const dias = Array.from({ length: DIAS_GRAFICO }, (_, i) => conDias(inicioDelDia(finGrafico), i - (DIAS_GRAFICO - 1)));
  const podio = tramo(new Date(ahora.getTime() - DIAS_PODIO * DIA_MS), ahora);
  const conKpis = async (t: { eventos: Tramo; metricas: Tramo }) => {
    const [ev, me] = await Promise.all([kpis(rpc, cliente, t.eventos.desde, t.eventos.hasta), kpis(rpc, cliente, t.metricas.desde, t.metricas.hasta)]);
    return { ...me, subidos: ev.subidos, editados: ev.editados };
  };
  // Fase 9: «Todos los clientes» pide el desglose por cliente (con un cliente elegido no hace falta).
  const conPorCliente = cliente === null && !!opciones.todos;
  const [k, kAntes, kHoy, por_red, por_clipper, por_cuenta, pubs, pubsAntes, porDia, clippers30, pubs30, a, actualizado_en, hoyClippers, por_cliente] = await Promise.all([
    conKpis(v),
    v.antes ? conKpis(v.antes) : Promise.resolve(null),
    kpis(rpc, cliente, hoy, ahora.toISOString()),
    desglose(rpc, cliente, m.desde, m.hasta, "red"),
    desglose(rpc, cliente, m.desde, m.hasta, "clipper"),
    desglose(rpc, cliente, m.desde, m.hasta, "cuenta"),
    desglose(rpc, cliente, m.desde, m.hasta, "publicacion"),
    soloTrial && v.antes ? desglose(rpc, cliente, v.antes.metricas.desde, v.antes.metricas.hasta, "publicacion") : Promise.resolve([]),
    vistasPorDia(rpc, cliente, dias, ahora, soloTrial),
    desglose(rpc, cliente, podio.desde, podio.hasta, "clipper"),
    soloTrial ? desglose(rpc, cliente, podio.desde, podio.hasta, "publicacion") : Promise.resolve([]),
    ajustes(access),
    ultimaLectura(access),
    cliente && opciones.rol !== "usuario" ? clippersHoy(rpc, cliente, ahora) : Promise.resolve(null),
    conPorCliente ? desglosePorCliente(rpc, m.desde, m.hasta) : Promise.resolve([] as FilaDesglose[]),
  ]);
  const enHoy = (f: FilaDesglose) => !!f.publicada_en && Date.parse(f.publicada_en) >= Date.parse(hoy);
  // Los trials de hoy (objetivos) salen de las publicaciones de hoy, sea cual sea el periodo.
  const pubsHoy = periodo === "hoy" ? pubs : await desglose(rpc, cliente, hoy, ahora.toISOString(), "publicacion");

  let datos = { kpis: k, kpis_antes: kAntes, por_red, por_clipper, por_cuenta, por_cliente, pegando: pegan(pubs, a.umbral_pegando), top: clippers30 };
  if (soloTrial) {
    const trials = pubs.filter(esTrial);
    const trials30 = pubs30.filter(esTrial);
    const { persona: personas, cliente: clientes } = await personasDe(access, [...new Set([...trials, ...trials30].map((f) => f.clave))]);
    const nombres = new Map([...por_clipper, ...clippers30].map((f) => [f.clave, f.nombre]));
    const nombresCliente = new Map(por_cliente.map((f) => [f.clave, f.nombre]));
    const porPersona = (filas: FilaDesglose[]) =>
      juntar(filas, (f) => personas.get(f.clave) ?? null, (f) => nombres.get(personas.get(f.clave) ?? "") ?? "—", () => null);
    datos = {
      kpis: kpisTrial(k, pubs, a.umbral_pegando),
      kpis_antes: kAntes ? kpisTrial(kAntes, pubsAntes, a.umbral_pegando) : null,
      por_red: juntar(trials, (f) => f.red, (f) => f.red ?? "", (f) => f.red),
      por_clipper: porPersona(trials),
      por_cuenta: juntar(trials, (f) => `${f.red ?? ""}:${f.nombre}`, (f) => f.nombre, (f) => f.red),
      por_cliente: conPorCliente ? juntar(trials, (f) => clientes.get(f.clave) ?? null, (f) => nombresCliente.get(clientes.get(f.clave) ?? "") ?? "—", () => null) : [],
      pegando: pegan(trials, a.umbral_pegando),
      top: porPersona(trials30),
    };
  }
  return {
    desde: m.desde,
    hasta: m.hasta,
    kpis: datos.kpis,
    umbral_pegando: a.umbral_pegando,
    por_red: datos.por_red,
    por_clipper: datos.por_clipper,
    por_cuenta: datos.por_cuenta,
    por_cliente: datos.por_cliente,
    pegando: datos.pegando,
    objetivos: {
      clips_hoy: kHoy.editados,
      trials_hoy: pubsHoy.filter((f) => esTrial(f) && enHoy(f)).length,
      meta_clips_dia: a.meta_clips_dia,
      meta_trials_dia: a.meta_trials_dia,
    },
    periodo,
    todos: conPorCliente,
    solo_trial: soloTrial,
    kpis_antes: datos.kpis_antes,
    vistas_dia: porDia,
    top_clippers: datos.top.filter((f) => f.vistas > 0).slice(0, 3).map((f) => ({ clave: f.clave, nombre: f.nombre, vistas: f.vistas })),
    clippers_hoy: hoyClippers,
    actualizado_en,
  };
}

/** Contenido publicado (usuario, solo lectura): todo lo publicado con su última lectura y lo que pega en 24 h. */
export async function leerPublicado(access: string, cliente: string | null, ahora: Date = new Date()): Promise<Publicado> {
  const c = crearClienteCentral(access);
  const rpc: Rpc = (nombre, args) => c.rpc(nombre, args);
  const hasta = ahora.toISOString();
  const [todas, ultimas24, a] = await Promise.all([
    desglose(rpc, cliente, SIEMPRE, hasta, "publicacion"),
    desglose(rpc, cliente, new Date(ahora.getTime() - DIA_MS).toISOString(), hasta, "publicacion"),
    ajustes(access),
  ]);
  return { umbral_pegando: a.umbral_pegando, publicaciones: todas, pegando: pegan(ultimas24, a.umbral_pegando) };
}
