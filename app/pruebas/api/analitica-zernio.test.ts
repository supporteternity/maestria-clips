// A5: GET /api/metricas/zernio → mejores horas y seguidores por día con el periodo anterior, leídos de Zernio.
// Con 402 o 403 (analíticas sin contratar) esa parte sale null sin error ni Logs. Fetch falso: nunca sale a internet.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as zernioRuta from "@/app/api/metricas/zernio/route";
import { leerAnaliticaZernio } from "@/lib/metricas";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type Database from "better-sqlite3";

const g = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });
const HORAS = { slots: [{ day_of_week: 2, hour: 18, avg_engagement: 510.3, post_count: 15 }] };
const PANEL = { followers: { current: 1250, gained: 18 }, previousFollowers: { current: 1232, gained: 12 }, daily: [{ date: "2026-12-20", followersGained: 3 }] };
const zernio = (horas: { status: number; cuerpo: unknown }, panel: { status: number; cuerpo: unknown }) =>
  fetchFalso((_m, url) => (url.pathname.endsWith("/best-time") ? g(horas.status, horas.cuerpo) : url.pathname.endsWith("/dashboard") ? g(panel.status, panel.cuerpo) : g(404, {})));

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const errores = () => (db.prepare("SELECT COUNT(*) AS n FROM error_app").get() as { n: number }).n;

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

describe("leerAnaliticaZernio", () => {
  const hoy = new Date("2026-12-21T10:00:00Z");

  it("con acceso: las horas y los seguidores de los últimos 30 días frente a los 30 anteriores", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_a5_1234");
    const f = zernio(g(200, HORAS), g(200, PANEL));
    const a = await leerAnaliticaZernio(db, ids, { fetch: f.fetch, simular: false, ahora: hoy });
    expect(a).toEqual({
      horas: [{ dia: 2, hora: 18, interaccion: 510.3, publicaciones: 15 }],
      seguidores: { dias: [{ dia: "2026-12-20", ganados: 3 }], seguidores: { actual: 1250, ganados: 18 }, antes: { actual: 1232, ganados: 12 } },
    });
    const panel = f.llamadas.find((l) => l.url.pathname.endsWith("/dashboard"))!.url.searchParams;
    expect([panel.get("fromDate"), panel.get("toDate")]).toEqual(["2026-11-22", "2026-12-21"]);
  });

  it.each([402, 403])("con %i (add-on sin contratar) esa parte es null, sin error y sin Logs", async (status) => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_a5_1234");
    const f = zernio(g(status, { error: "Analytics access required" }), g(200, PANEL));
    const a = await leerAnaliticaZernio(db, ids, { fetch: f.fetch, simular: false, ahora: hoy });
    expect(a.horas).toBeNull();
    expect(a.seguidores?.seguidores).toEqual({ actual: 1250, ganados: 18 });
    expect(errores()).toBe(0);
  });

  it("otro fallo (500) también la oculta, pero queda en Logs", async () => {
    guardarClave(db, ids, "zernio", "zk_clave_de_prueba_a5_1234");
    const a = await leerAnaliticaZernio(db, ids, { fetch: zernio(g(200, HORAS), g(500, {})).fetch, simular: false, ahora: hoy });
    expect(a.seguidores).toBeNull();
    expect(errores()).toBe(1);
  });

  it("sin clave de Zernio no llama a nada", async () => {
    const f = zernio(g(200, HORAS), g(200, PANEL));
    expect(await leerAnaliticaZernio(db, ids, { fetch: f.fetch, simular: false })).toEqual({ horas: null, seguidores: null });
    expect(f.llamadas).toHaveLength(0);
  });
});

describe("GET /api/metricas/zernio", () => {
  it("en simulación responde con las grabadas", async () => {
    const r = await zernioRuta.GET(peticion("GET", "/api/metricas/zernio", { cookie }));
    expect(r.status).toBe(200);
    const { analitica } = await r.json();
    expect(analitica.horas).toHaveLength(3);
    expect(analitica.seguidores.seguidores).toEqual({ actual: 1250, ganados: 18 });
  });
});
