// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §6): los ajustes de la marca (interruptor, tope diario de Claude y
// aspecto del gancho) por PUT /api/marca, y GET /api/ganchos/aprenden con lo que ve el usuario: cuántos medidos, los 6
// mejores y los 4 peores (lo mismo que ve Claude), las llamadas de hoy y la media por origen. Solo lee: 0 llamadas.
import { describe, it, expect, beforeEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as marca from "@/app/api/marca/route";
import * as aprenden from "@/app/api/ganchos/aprenden/route";

let db: Database.Database;
let cookie: string;

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const put = (cuerpo: unknown) => marca.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo }));

describe("ajustes de Ganchos que aprenden en PUT /api/marca", () => {
  it("por defecto: apagado, tope 20 y aspecto Maestria", async () => {
    const r = await marca.GET(peticion("GET", "/api/marca", { cookie }));
    expect(await r.json()).toMatchObject({ ganchos_ia: false, claude_tope_dia: 20, gancho_aspecto: "maestria" });
  });

  it("se guardan y vuelven", async () => {
    const r = await put({ ganchos_ia: true, claude_tope_dia: 5, gancho_aspecto: "classic" });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ganchos_ia: true, claude_tope_dia: 5, gancho_aspecto: "classic" });
    expect(db.prepare("SELECT ganchos_ia, claude_tope_dia, gancho_aspecto FROM marca").get()).toEqual({ ganchos_ia: 1, claude_tope_dia: 5, gancho_aspecto: "classic" });
  });

  it.each([
    [{ ganchos_ia: 1 }, "ganchos_ia"],
    [{ ganchos_ia: "sí" }, "ganchos_ia"],
    [{ claude_tope_dia: -1 }, "claude_tope_dia"],
    [{ claude_tope_dia: 201 }, "claude_tope_dia"],
    [{ claude_tope_dia: 2.5 }, "claude_tope_dia"],
    [{ gancho_aspecto: "neon" }, "gancho_aspecto"],
  ])("%j no vale: 400 con su campo", async (cuerpo, campo) => {
    const r = await put(cuerpo);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo });
  });
});

describe("GET /api/ganchos/aprenden", () => {
  it("sin nada medido: 0 medidos, sin ejemplos, llamadas de hoy y ajustes", async () => {
    const r = await aprenden.GET(peticion("GET", "/api/ganchos/aprenden", { cookie }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      ganchos_ia: false,
      claude_tope_dia: 20,
      gancho_aspecto: "maestria",
      llamadas_hoy: 0,
      quedan_hoy: 20,
      medidos: 0,
      minimo: 5,
      mejores: [],
      peores: [],
      por_origen: [],
    });
  });

  it("con 6 medidos: mejores, peores y la media de vistas por origen", async () => {
    const m = db.prepare("SELECT id FROM marca").pluck().get() as string;
    const p = db.prepare("SELECT id FROM persona").pluck().get() as string;
    const T = "2026-12-01T00:00:00.000Z";
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', ?, ?, 'archivo', ?, ?)").run(m, p, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C', ?, ?, 'B', 0, 30, ?, ?)").run(m, p, T, T);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('CS', ?, ?, 'instagram', 'yo', ?, ?)").run(m, p, T, T);
    for (let i = 1; i <= 6; i++) {
      const publicada = new Date(Date.now() - 72 * 3_600_000).toISOString();
      const origen = i <= 3 ? "ia" : "plantilla";
      db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho_pantalla, gancho_origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'C', 'base', ?, ?, ?, ?)").run(`V${i}`, m, p, `Gancho ${i}`, origen, T, T);
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'CS', 'trial', 'publicada', ?, ?, ?)").run(`P${i}`, m, p, `V${i}`, publicada, T, T);
      db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(`M${i}`, m, p, `P${i}`, new Date(Date.parse(publicada) + 24 * 3_600_000).toISOString(), i * 100, T, T);
    }
    const d = await (await aprenden.GET(peticion("GET", "/api/ganchos/aprenden", { cookie }))).json();
    expect(d.medidos).toBe(6);
    expect(d.mejores.map((x: { gancho: string }) => x.gancho)).toEqual(["Gancho 6", "Gancho 5", "Gancho 4", "Gancho 3", "Gancho 2", "Gancho 1"]);
    expect(d.peores).toEqual([]);
    expect(d.por_origen).toEqual([
      { origen: "ia", medidos: 3, media_vistas_24h: 200 },
      { origen: "plantilla", medidos: 3, media_vistas_24h: 500 },
    ]);
  });
});
