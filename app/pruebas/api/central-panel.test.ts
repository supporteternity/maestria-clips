// F5a (A6): GET /api/central/panel (Inicio por rol) y GET /api/central/publicado (Contenido publicado).
// Doble del central: las cuentas que salen las decide el central (kpis y metricas_por con RLS, probadas en central/);
// aquí, que la app pide lo correcto (cliente activo, ventanas) y arma bien la respuesta.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import * as sesion from "@/app/api/sesion/route";
import * as panel from "@/app/api/central/panel/route";
import * as publicado from "@/app/api/central/publicado/route";
import { diaLocalDe } from "@/lib/central/panel";

let doble: DobleCentral;
let pedidas: { nombre: string; args: Record<string, unknown> }[];

const KPIS = { subidos: 3, editados: 4, pegando: 1, vistas: 16000, likes: 500, comentarios: 39, compartidos: 16, cuentas_activas: 3 };
const fila = (clave: string, extra: Record<string, unknown> = {}) => ({
  clave,
  nombre: clave,
  red: null,
  tipo: null,
  publicada_en: null,
  publicados: 1,
  vistas: 0,
  likes: 0,
  comentarios: 0,
  compartidos: 0,
  ...extra,
});

function rpcDoble(nombre: string, args: Record<string, unknown>) {
  pedidas.push({ nombre, args });
  if (nombre === "kpis") return { data: [KPIS], error: null };
  if (nombre === "resumen_clippers")
    return { data: [{ persona_id: MATEO.id, nombre: "Mateo", cuentas: 2, clips: 3, trials: 4, vistas: 11000, en_prueba: true }], error: null };
  if (nombre === "metricas_por") {
    const por = args.por as string;
    if (por === "red") return { data: [fila("instagram", { vistas: 11000 }), fila("tiktok", { vistas: 5000 })], error: null };
    if (por === "clipper") return { data: [fila(MATEO.id, { nombre: "Mateo", vistas: 11000 })], error: null };
    if (por === "cuenta") return { data: [fila("CUENTA-M", { nombre: "hugo.clips.mateo", red: "instagram", vistas: 11000 })], error: null };
    if (por === "cliente") {
      if (!conPorCliente) return { data: null, error: { message: "Desglose desconocido: cliente", code: "22023" } };
      return { data: [fila(ID_HUGO, { nombre: "Hugo · Digital Guidance", publicados: 2, vistas: 16000 }), fila("CLI-CRIS", { nombre: "Fernando Ortiz", vistas: 5000 })], error: null };
    }
    if (muchosTrials) return { data: Array.from({ length: muchosTrials }, (_, i) => fila(`T-${i}`, { nombre: "hugo.clips.mateo", red: "instagram", tipo: "trial", vistas: 1 })), error: null };
    return {
      data: [
        fila("PUB-1", { nombre: "hugo.clips.mateo", red: "instagram", tipo: "trial", publicada_en: new Date().toISOString(), vistas: 11000 }),
        fila("PUB-2", { nombre: "hugo.clips.lucia", red: "tiktok", tipo: "feed", publicada_en: "2026-01-01T00:00:00Z", vistas: 5000 }),
      ],
      error: null,
    };
  }
  if (nombre === "vistas_por_dia") {
    if (!conVistasPorDia) return { data: null, error: { message: "Could not find the function public.vistas_por_dia", code: "PGRST202" } };
    const c = args.cortes as string[];
    return { data: c.slice(0, -1).map((d, i) => ({ n: i + 1, desde: d, hasta: c[i + 1], vistas: args.solo_trial ? 11000 : 16000 })), error: null };
  }
  return { data: null, error: { message: `función desconocida ${nombre}`, code: "42883" } };
}
/** >0: metricas_por «publicacion» da tantos trials (hallazgo 19). */
let muchosTrials = 0;
/** Cuántos ids lleva cada `.in` a `publicacion` (hallazgo 19). */
let inPublicacion: number[] = [];
/** false: un central sin la migración de vistas_por_dia (la app vuelve a una metricas_por por día). */
let conVistasPorDia = true;
/** false: un central sin la migración 20261222000100 (metricas_por no admite por = 'cliente'). */
let conPorCliente = true;

beforeEach(() => {
  prepararApp();
  activarModoCentral();
  pedidas = [];
  conVistasPorDia = true;
  conPorCliente = true;
  muchosTrials = 0;
  inPublicacion = [];
  doble = new DobleCentral();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "usuario");
  doble.poner("ajuste_global", { id: "global", umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10 });
  // El doble común no conoce kpis ni metricas_por: se añaden aquí sin tocarlo.
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t) as unknown as Record<string, unknown> & { from: (n: string) => { in: (col: string, vs: unknown[]) => unknown } };
    const from = (n: string) => {
      const q = c.from(n);
      if (n !== "publicacion") return q;
      const original = q.in.bind(q);
      q.in = (col: string, vs: unknown[]) => (inPublicacion.push(vs.length), original(col, vs));
      return q;
    };
    return { ...c, from, rpc: async (n: string, a: Record<string, unknown>) => rpcDoble(n, a) } as unknown as SupabaseClient;
  });
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function entrar(): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: MATEO.email, contrasena: MATEO.contrasena } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

describe("GET /api/central/panel", () => {
  it("sin sesión, 401", async () => {
    expect((await panel.GET(peticion("GET", "/api/central/panel"))).status).toBe(401);
  });

  it("da los 8 KPIs, los desgloses, «pegando» con el umbral y los objetivos, con el rol del cliente activo", async () => {
    const cookie = await entrar();
    const r = await panel.GET(peticion("GET", "/api/central/panel", { cookie }));
    expect(r.status).toBe(200);
    const d = (await r.json()) as Record<string, unknown> & { kpis: typeof KPIS; pegando: { clave: string }[]; objetivos: Record<string, number>; por_red: unknown[] };
    expect(d.rol).toBe("usuario");
    expect(d.kpis).toEqual(KPIS);
    expect(d.umbral_pegando).toBe(10000);
    expect(d.por_red).toHaveLength(2);
    expect(d.pegando.map((p) => p.clave)).toEqual(["PUB-1"]);
    // 2.4 de DECISIONES-dueño-2026-12-16: la meta de clips cuenta los editados (como el aviso y D2), no los subidos.
    expect(d.objetivos).toEqual({ clips_hoy: 4, trials_hoy: 1, meta_clips_dia: 5, meta_trials_dia: 10 });
    // Todas las llamadas con el cliente activo; los KPIs de vistas, en las últimas 24 h.
    expect(pedidas.every((p) => p.args.cliente === ID_HUGO)).toBe(true);
    const k24 = pedidas.filter((p) => p.nombre === "kpis").map((p) => Date.parse(p.args.hasta as string) - Date.parse(p.args.desde as string));
    expect(k24).toContain(24 * 3_600_000);
    expect([...new Set(pedidas.filter((p) => p.nombre === "metricas_por").map((p) => p.args.por as string))].sort()).toEqual(["clipper", "cuenta", "publicacion", "red"]);
  });

  it("si el central falla, 503 con el mensaje en los dos idiomas", async () => {
    const cookie = await entrar();
    doble.caido = true;
    fijarFabricaCentral((t) => {
      const c = doble.clienteCon(t) as unknown as Record<string, unknown>;
      return { ...c, rpc: async () => ({ data: null, error: { message: "TypeError: fetch failed" } }) } as unknown as SupabaseClient;
    });
    const r = await panel.GET(peticion("GET", "/api/central/panel", { cookie }));
    expect(r.status).toBe(503);
  });
});

// C1: la portada de la maqueta (periodos, «Solo Trial Reels», vistas por día, podio y «Clippers hoy») con datos del central.
describe("GET /api/central/panel · portada C1", () => {
  const HORA = 3_600_000;
  const pedir = async (consulta = "") => {
    const cookie = await entrar();
    const r = await panel.GET(peticion("GET", `/api/central/panel${consulta}`, { cookie }));
    return { r, d: (await r.json()) as Record<string, unknown> & Record<string, never> };
  };
  const ventanasKpis = () => pedidas.filter((p) => p.nombre === "kpis").map((p) => Date.parse(p.args.hasta as string) - Date.parse(p.args.desde as string));

  it("sin parámetros: periodo «hoy», KPIs del periodo anterior, 14 días de vistas, podio de 30 días", async () => {
    const { r, d } = await pedir();
    expect(r.status).toBe(200);
    expect(d.periodo).toBe("hoy");
    expect(d.solo_trial).toBe(false);
    expect(d.kpis_antes).toEqual(KPIS);
    const dias = d.vistas_dia as unknown as { dia: string; vistas: number }[];
    expect(dias).toHaveLength(14);
    expect(dias.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.dia) && x.vistas === 16000)).toBe(true);
    expect(new Set(dias.map((x) => x.dia)).size).toBe(14);
    // El podio: metricas_por por clipper en 30 días, como mucho 3.
    expect(pedidas.some((p) => p.nombre === "metricas_por" && p.args.por === "clipper" && Date.parse(p.args.hasta as string) - Date.parse(p.args.desde as string) === 30 * 24 * HORA)).toBe(true);
    expect(d.top_clippers).toEqual([{ clave: MATEO.id, nombre: "Mateo", vistas: 11000 }]);
    // El usuario no ve «Clippers hoy».
    expect(d.clippers_hoy).toBeNull();
  });

  it("«semana» y «mes»: los KPIs en 7 y 30 días, comparados con los 7 y 30 anteriores", async () => {
    await pedir("?periodo=semana");
    expect(ventanasKpis().filter((v) => v === 7 * 24 * HORA)).toHaveLength(2);
    pedidas = [];
    await pedir("?periodo=mes");
    expect(ventanasKpis().filter((v) => v === 30 * 24 * HORA)).toHaveLength(2);
  });

  it("las vistas de los 14 días salen de una sola vistas_por_dia con 15 cortes, y ninguna llamada se repite", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "director");
    for (const consulta of ["", "?periodo=ayer", "?periodo=semana", "?periodo=mes", "?periodo=todo", "?trial=1"]) {
      pedidas = [];
      const { r, d } = await pedir(consulta);
      expect(r.status).toBe(200);
      const v = pedidas.filter((p) => p.nombre === "vistas_por_dia");
      expect(v).toHaveLength(1);
      const cortes = v[0].args.cortes as string[];
      expect(cortes).toHaveLength(15);
      expect(v[0].args.solo_trial).toBe(consulta === "?trial=1");
      expect((d.vistas_dia as unknown as { dia: string }[]).map((x) => x.dia)).toEqual(cortes.slice(0, -1).map((c) => diaLocalDe(new Date(c))));
      const firmas = pedidas.map((p) => JSON.stringify([p.nombre, p.args]));
      expect(new Set(firmas).size, consulta).toBe(firmas.length);
      expect(pedidas.length, consulta).toBeLessThanOrEqual(13);
    }
  });

  it("con un central sin vistas_por_dia, las vistas por día salen como antes (una metricas_por por día)", async () => {
    conVistasPorDia = false;
    const { r, d } = await pedir();
    expect(r.status).toBe(200);
    const dias = d.vistas_dia as unknown as { vistas: number }[];
    expect(dias).toHaveLength(14);
    expect(dias.every((x) => x.vistas === 16000)).toBe(true);
    expect(pedidas.filter((p) => p.nombre === "metricas_por" && p.args.por === "publicacion").length).toBeGreaterThanOrEqual(14);
  });

  it("«todo»: desde siempre y sin comparación", async () => {
    const { d } = await pedir("?periodo=todo");
    expect(d.periodo).toBe("todo");
    expect(d.kpis_antes).toBeNull();
    expect(pedidas.some((p) => p.nombre === "kpis" && Date.parse(p.args.desde as string) < Date.parse("2000-01-01"))).toBe(true);
  });

  it("«fechas»: del primer día a las 00:00 al día siguiente del último; mal escritas, 400", async () => {
    const { d } = await pedir("?periodo=fechas&desde=2026-12-01&hasta=2026-12-07");
    expect(d.periodo).toBe("fechas");
    const k = pedidas.find((p) => p.nombre === "kpis")!;
    expect(k.args.desde).toBe(new Date(2026, 11, 1).toISOString());
    expect(k.args.hasta).toBe(new Date(2026, 11, 8).toISOString());
    expect((await pedir("?periodo=fechas&desde=ayer")).r.status).toBe(400);
    expect((await pedir("?periodo=fechas&desde=2026-12-09&hasta=2026-12-01")).r.status).toBe(400);
    expect((await pedir("?periodo=siglo")).r.status).toBe(400);
  });

  it("«Solo Trial Reels»: vistas, pegando y desgloses solo con los trials", async () => {
    doble.poner("publicacion", { id: "PUB-1", persona_id: MATEO.id, cliente_id: ID_HUGO });
    doble.poner("publicacion", { id: "PUB-2", persona_id: "otra", cliente_id: ID_HUGO });
    const { d } = await pedir("?trial=1");
    expect(d.solo_trial).toBe(true);
    const k = d.kpis as unknown as typeof KPIS;
    expect(k).toMatchObject({ vistas: 11000, pegando: 1, subidos: 3, editados: 4, cuentas_activas: 3 });
    expect((d.por_red as unknown as { clave: string; vistas: number }[]).map((f) => [f.clave, f.vistas])).toEqual([["instagram", 11000]]);
    expect((d.por_cuenta as unknown as { nombre: string }[]).map((f) => f.nombre)).toEqual(["hugo.clips.mateo"]);
    expect((d.por_clipper as unknown as { clave: string; nombre: string; vistas: number }[]).map((f) => [f.nombre, f.vistas])).toEqual([["Mateo", 11000]]);
    expect((d.vistas_dia as unknown as { vistas: number }[]).every((x) => x.vistas === 11000)).toBe(true);
    expect(d.top_clippers).toEqual([{ clave: MATEO.id, nombre: "Mateo", vistas: 11000 }]);
  });

  it("«Solo Trial Reels» con 450 trials: pide quién es cada uno en trozos de ≤200 ids y los junta todos (hallazgo 19)", async () => {
    muchosTrials = 450;
    for (let i = 0; i < 450; i++) doble.poner("publicacion", { id: `T-${i}`, persona_id: MATEO.id, cliente_id: ID_HUGO });
    const { d } = await pedir("?trial=1");
    expect(inPublicacion).toEqual([200, 200, 50]);
    expect((d.por_clipper as unknown as { nombre: string; publicados: number }[]).map((f) => [f.nombre, f.publicados])).toEqual([["Mateo", 450]]);
  });

  it("director: «Clippers hoy» con las metas del día (resumen_clippers de hoy)", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "director");
    const { d } = await pedir();
    expect(d.clippers_hoy).toEqual([{ persona_id: MATEO.id, nombre: "Mateo", cuentas: 2, clips_hoy: 3, trials_hoy: 4, en_prueba: true }]);
    const rc = pedidas.find((p) => p.nombre === "resumen_clippers")!;
    expect(rc.args.cliente).toBe(ID_HUGO);
    expect(Date.parse(rc.args.hasta as string) - Date.parse(rc.args.desde as string)).toBeGreaterThanOrEqual(23 * HORA);
  });
});

// Fase 9 del plan v2 (V2-FR-013): con «Todos los clientes», la vista agregada y el desglose «Por cliente».
describe("GET /api/central/panel · Todos los clientes", () => {
  const pedir = async (consulta: string) => {
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: MATEO.email, contrasena: MATEO.contrasena } }));
    const cookie = cookieDe(r);
    const p = await panel.GET(peticion("GET", `/api/central/panel${consulta}`, { cookie }));
    return { r: p, d: (await p.json()) as Record<string, unknown> };
  };
  const porCliente = (d: Record<string, unknown>) => (d.por_cliente as { clave: string; nombre: string; vistas: number }[]).map((f) => [f.clave, f.nombre, f.vistas]);

  it("el admin con ?cliente=todos: todo con cliente null, el desglose por cliente y sin «Clippers hoy»", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    const { r, d } = await pedir("?cliente=todos");
    expect(r.status).toBe(200);
    expect(d.todos).toBe(true);
    expect(pedidas.every((p) => p.args.cliente === null)).toBe(true);
    expect(pedidas.filter((p) => p.nombre === "metricas_por" && p.args.por === "cliente")).toHaveLength(1);
    expect(porCliente(d)).toEqual([
      [ID_HUGO, "Hugo · Digital Guidance", 16000],
      ["CLI-CRIS", "Fernando Ortiz", 5000],
    ]);
    expect(d.clippers_hoy).toBeNull();
  });

  it("sin ?cliente=todos, el cliente activo y sin desglose por cliente (ni la llamada)", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    const { d } = await pedir("");
    expect(d.todos).toBe(false);
    expect(d.por_cliente).toEqual([]);
    expect(pedidas.some((p) => p.args.por === "cliente")).toBe(false);
  });

  it("el director, el clipper y el usuario no tienen «Todos los clientes»: se queda el cliente activo", async () => {
    for (const rol of ["director", "clipper", "usuario"] as const) {
      doble.membresia(MATEO.id, ID_HUGO, rol);
      pedidas = [];
      const { d } = await pedir("?cliente=todos");
      expect(d.todos, rol).toBe(false);
      expect(pedidas.every((p) => p.args.cliente === ID_HUGO), rol).toBe(true);
      expect(d.por_cliente, rol).toEqual([]);
    }
  });

  it("con un central sin por = 'cliente', el panel sale igual, sin el desglose", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    conPorCliente = false;
    const { r, d } = await pedir("?cliente=todos");
    expect(r.status).toBe(200);
    expect(d.por_cliente).toEqual([]);
  });

  it("con «Solo Trial Reels», el desglose por cliente cuenta solo los trials", async () => {
    doble.membresia(MATEO.id, ID_HUGO, "admin");
    doble.poner("publicacion", { id: "PUB-1", persona_id: MATEO.id, cliente_id: ID_HUGO });
    doble.poner("publicacion", { id: "PUB-2", persona_id: "otra", cliente_id: "CLI-CRIS" });
    const { d } = await pedir("?cliente=todos&trial=1");
    expect(porCliente(d)).toEqual([[ID_HUGO, "Hugo · Digital Guidance", 11000]]);
  });
});

describe("GET /api/central/publicado", () => {
  it("da todas las publicaciones (desde siempre) y las que pegan", async () => {
    const cookie = await entrar();
    const r = await publicado.GET(peticion("GET", "/api/central/publicado", { cookie }));
    expect(r.status).toBe(200);
    const d = (await r.json()) as { rol: string; publicaciones: { clave: string }[]; pegando: { clave: string }[] };
    expect(d.rol).toBe("usuario");
    expect(d.publicaciones.map((p) => p.clave)).toEqual(["PUB-1", "PUB-2"]);
    expect(d.pegando.map((p) => p.clave)).toEqual(["PUB-1"]);
    const desdeSiempre = pedidas.find((p) => p.nombre === "metricas_por" && Date.parse(p.args.desde as string) < Date.parse("2000-01-01"));
    expect(desdeSiempre?.args.por).toBe("publicacion");
  });

  it("sin central (modo local), la sesión central no vale: 401", async () => {
    const cookie = await entrar();
    desactivarModoCentral();
    const r = await publicado.GET(peticion("GET", "/api/central/publicado", { cookie }));
    expect(r.status).toBe(401);
  });
});
