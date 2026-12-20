// Metas diarias por cuenta (diseño 2026-12-19-mejoras-plataforma, decisión 1) y ubicación sin coordenadas (decisión del
// programador): migración 0037, PUT /api/cuentas/:id con las metas, GET con las versiones listas por cuenta.
import { describe, it, expect, beforeEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { crearUbicacion, ubicacionParaCuenta } from "@/lib/ubicaciones";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as cuenta from "@/app/api/cuentas/[id]/route";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-19T00:00:00Z";

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  const cu = db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', ?, ?, ?)");
  cu.run("CA", ids.marca_id, ids.persona_id, "cuenta.a", T, T);
  cu.run("CB", ids.marca_id, ids.persona_id, "cuenta.b", T, T);
});

const poner = (id: string, cuerpo: unknown) => cuenta.PUT(peticion("PUT", `/api/cuentas/${id}`, { cookie, cuerpo }), params({ id }));

describe("metas diarias por cuenta", () => {
  it("la migración 0037 añade las dos metas (NULL por defecto, 0–50)", () => {
    expect(db.prepare("SELECT meta_reels_dia, meta_trials_dia FROM cuenta_social WHERE id = 'CA'").get()).toEqual({ meta_reels_dia: null, meta_trials_dia: null });
    expect(() => db.prepare("UPDATE cuenta_social SET meta_trials_dia = 51 WHERE id = 'CA'").run()).toThrow(/CHECK/);
  });

  it("PUT guarda las metas (enteros 0–50 o null) y GET las devuelve; no toca la ubicación", async () => {
    const r = await poner("CA", { meta_reels_dia: 1, meta_trials_dia: 3 });
    expect(r.status).toBe(200);
    expect((await r.json()).cuenta).toMatchObject({ id: "CA", meta_reels_dia: 1, meta_trials_dia: 3, ubicacion_id: null });
    expect((await poner("CA", { meta_reels_dia: null })).status).toBe(200);
    const lista = (await (await cuentas.GET(peticion("GET", "/api/cuentas", { cookie }))).json()).cuentas;
    expect(lista.find((c: { id: string }) => c.id === "CA")).toMatchObject({ meta_reels_dia: null, meta_trials_dia: 3 });
  });

  it("rechaza metas que no son enteros de 0 a 50", async () => {
    for (const malo of [-1, 51, 2.5, "3", true]) {
      const r = await poner("CA", { meta_trials_dia: malo });
      expect(r.status, String(malo)).toBe(400);
      expect((await r.json()).error.campo).toBe("meta_trials_dia");
    }
    expect((await poner("CA", {})).status).toBe(400);
  });

  it("la ubicación se sigue cambiando como antes", async () => {
    const u = crearUbicacion(db, ids, { ciudad: "Madrid", pais: "España", latitud: 40.4, longitud: -3.7 });
    expect((await (await poner("CA", { ubicacion_id: u.id })).json()).cuenta.ubicacion_id).toBe(u.id);
    expect((await poner("CA", { ubicacion_id: "NO-EXISTE" })).status).toBe(400);
  });

  it("GET da las versiones listas de cada cuenta: vivas y sin publicar (ni pendientes) en esa cuenta", async () => {
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B1', ?, ?, 'archivo', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'B1', 0, 20, ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    const v = db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, 'K1', 'vertical_completo', ?, ?, ?)");
    for (const id of ["V1", "V2", "V3"]) v.run(id, ids.marca_id, ids.persona_id, T, T, null);
    v.run("V4", ids.marca_id, ids.persona_id, T, T, T); // borrada
    const p = db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', ?, ?, ?)");
    p.run("P1", ids.marca_id, ids.persona_id, "V1", "CA", "publicada", T, T);
    p.run("P2", ids.marca_id, ids.persona_id, "V2", "CA", "pendiente", T, T);
    p.run("P3", ids.marca_id, ids.persona_id, "V3", "CA", "fallida", T, T);
    const datos = await (await cuentas.GET(peticion("GET", "/api/cuentas", { cookie }))).json();
    expect(datos.versiones_listas).toEqual({ CA: 1, CB: 3 });
  });
});

describe("ubicación sin coordenadas", () => {
  it("solo ciudad y país son obligatorios; sin latitud ni longitud se guarda con null", () => {
    const u = crearUbicacion(db, ids, { ciudad: "Guadalajara", pais: "México" });
    expect(u).toMatchObject({ ciudad: "Guadalajara", pais: "México", latitud: null, longitud: null });
    expect(() => crearUbicacion(db, ids, { ciudad: "X", pais: "Y", latitud: 20 })).toThrow(/latitud/);
    expect(() => crearUbicacion(db, ids, { ciudad: "X", pais: "Y", latitud: 200, longitud: 0 })).toThrow(/latitud/);
  });

  it("al publicar, una ubicación sin coordenadas cuenta como ninguna (el vídeo sale sin GPS, sin fallar)", () => {
    const u = crearUbicacion(db, ids, { ciudad: "Guadalajara", pais: "México" });
    db.prepare("UPDATE cuenta_social SET ubicacion_id = ? WHERE id = 'CA'").run(u.id);
    expect(ubicacionParaCuenta(db, ids.marca_id, "CA")).toBeNull();
    const conGps = crearUbicacion(db, ids, { ciudad: "Madrid", pais: "España", latitud: 40.4, longitud: -3.7 });
    db.prepare("UPDATE cuenta_social SET ubicacion_id = ? WHERE id = 'CA'").run(conGps.id);
    expect(ubicacionParaCuenta(db, ids.marca_id, "CA")).toMatchObject({ latitud: 40.4, longitud: -3.7 });
  });
});
