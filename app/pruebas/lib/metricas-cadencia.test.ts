// B5 §4 y §7: con `cadencia`, cada pasada solo lee (y comprueba en Zernio) las publicaciones a las que les toca; si no
// toca ninguna, no se llama a Zernio. «Leer ahora» (sin `cadencia`) lee todas. Y la próxima lectura de la marca.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as metricas from "@/app/api/metricas/route";
import { leerMetricasAhora, proximaLecturaMarca } from "@/lib/metricas";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

const central = vi.hoisted(() => ({ activo: false }));
vi.mock("@/lib/central/config", async (original) => ({ ...(await original<typeof import("@/lib/central/config")>()), hayCentral: () => central.activo }));

const AHORA = new Date("2026-12-10T12:00:00.000Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000).toISOString();
const g = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'x', 'Z1', 'a', 'a')").run(cuenta, ids.marca_id, ids.persona_id);
  guardarClave(db, ids, "zernio", "zk_clave_de_prueba_b5");
});
afterEach(() => {
  vi.useRealTimers();
  central.activo = false;
});

/** Publicada hace `publicada_hace_h`, con sus lecturas (horas atrás, la más reciente primero, todas con las mismas cifras). */
function pub(zernio: string, publicada_hace_h: number, lecturas_hace_h: number[] = []): string {
  const p = nuevoId(), bruto = nuevoId(), clip = nuevoId(), v = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', 'a', 'a')").run(bruto, ids.marca_id, ids.persona_id);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, 'a', 'a')").run(clip, ids.marca_id, ids.persona_id, bruto);
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 1, 'a', 'a')").run(v, ids.marca_id, ids.persona_id, clip);
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'normal', 'publicada', ?, ?, 'a', 'a')").run(
    p, ids.marca_id, ids.persona_id, v, cuenta, zernio, hace(publicada_hace_h),
  );
  for (const h of lecturas_hace_h)
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, likes, comentarios, compartidos, guardados, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 100, 5, 1, 0, NULL, 'a', 'a')").run(
      nuevoId(), ids.marca_id, ids.persona_id, p, hace(h),
    );
  return p;
}

/** Zernio falso: los posts siguen vivos y las analíticas traen cifras para `zernios`. */
function zernioFalso(zernios: string[]) {
  return fetchFalso((metodo, url) => {
    const m = url.pathname.match(/^\/api\/v1\/posts\/([^/]+)$/);
    if (metodo === "GET" && m) return g(200, { post: { _id: decodeURIComponent(m[1]), status: "published", platforms: [{ platform: "instagram", status: "published" }] } });
    if (url.pathname === "/api/v1/analytics")
      return g(200, { posts: zernios.map((id) => ({ _id: id, platform: "instagram", analytics: { views: 200, likes: 9, comments: 2, shares: 1, saves: 3 } })), pagination: { page: 1, limit: 50, total: zernios.length, pages: 1 } });
    return g(404, { error: "no previsto" });
  });
}

const filasDe = (p: string) => (db.prepare("SELECT COUNT(*) n FROM metrica WHERE publicacion_id = ?").get(p) as { n: number }).n;
const consultadas = (f: ReturnType<typeof zernioFalso>) => f.llamadas.filter((l) => l.url.pathname.startsWith("/api/v1/posts/")).map((l) => decodeURIComponent(l.url.pathname.split("/").pop()!));

describe("leerMetricasAhora con cadencia", () => {
  it("solo comprueba y lee las que tocan; desde = la publicada_en más antigua de las que tocan; cuenta N de M", async () => {
    const reciente = pub("ZR", 2, [0.2]); // leída hace 12 min con 2 h: la siguiente, en 48 min
    const nueva = pub("ZN", 1); // nunca leída: toca
    const vieja = pub("ZV", 100, [25]); // 100 h, leída hace 25 h: le tocaba a las 12 h
    const f = zernioFalso(["ZR", "ZN", "ZV"]);
    const r = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false, cadencia: true, ahora: AHORA });
    expect(r).toMatchObject({ lecturas: 2, tocaban: 2, vivas: 3 });
    expect(consultadas(f).sort()).toEqual(["ZN", "ZV"]);
    expect(filasDe(reciente)).toBe(1); // viene en la respuesta, pero no le tocaba: sin fila nueva
    expect(filasDe(nueva)).toBe(1);
    expect(filasDe(vieja)).toBe(2);
    const analiticas = f.llamadas.find((l) => l.url.pathname === "/api/v1/analytics")!;
    expect(analiticas.url.searchParams.get("fromDate")).toBe(hace(100).slice(0, 10));
  });

  it("si no toca ninguna, no llama a Zernio", async () => {
    pub("ZR", 2, [0.2]);
    const f = zernioFalso(["ZR"]);
    const r = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false, cadencia: true, ahora: AHORA });
    expect(r).toMatchObject({ lecturas: 0, tocaban: 0, vivas: 1 });
    expect(f.llamadas).toEqual([]);
  });

  it("sin cadencia («Leer ahora») lee todas, también las que no tocan, y no añade los recuentos", async () => {
    const reciente = pub("ZR", 2, [0.2]);
    const f = zernioFalso(["ZR"]);
    const r = await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false, ahora: AHORA });
    expect(r).toEqual({ lecturas: 1, sin_datos: [], actualizadas: 0, retiradas: [], a_cero: [] });
    expect(filasDe(reciente)).toBe(2);
  });

  it("la racha sale de las 4 últimas lecturas: 4 iguales con 100 h dan 8 días", async () => {
    pub("ZV", 100, [24, 25, 26, 27]); // sin cambios ×3 → 1440 × 8: aún no toca
    const f = zernioFalso(["ZV"]);
    expect(await leerMetricasAhora(db, ids, { fetch: f.fetch, simular: false, cadencia: true, ahora: AHORA })).toMatchObject({ tocaban: 0 });
  });
});

describe("proximaLecturaMarca y GET /api/metricas", () => {
  it("null sin vivas; ahora si alguna toca ya; si no, la más cercana", async () => {
    expect(proximaLecturaMarca(db, ids.marca_id, AHORA)).toBeNull();
    pub("ZR", 2, [0.2]);
    pub("ZV", 100, [1]);
    expect(proximaLecturaMarca(db, ids.marca_id, AHORA)).toBe(new Date(AHORA.getTime() + 48 * 60_000).toISOString());
    pub("ZN", 1);
    expect(proximaLecturaMarca(db, ids.marca_id, AHORA)).toBe(AHORA.toISOString());
  });

  it("GET /api/metricas trae proxima_lectura_en en modo local", async () => {
    pub("ZR", 2, [0.2]);
    const j = await (await metricas.GET(peticion("GET", "/api/metricas", { cookie }))).json();
    expect(j.proxima_lectura_en).toBe(new Date(AHORA.getTime() + 48 * 60_000).toISOString());
  });

  it("en modo central no trae proxima_lectura_en (las lee el central, esta app no sabe cuándo)", async () => {
    pub("ZR", 2, [0.2]);
    central.activo = true;
    const j = await (await metricas.GET(peticion("GET", "/api/metricas", { cookie }))).json();
    expect(j).not.toHaveProperty("proxima_lectura_en");
    expect(j.metricas).toBeDefined();
  });
});
