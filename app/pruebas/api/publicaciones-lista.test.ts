// T8-5 (auditoría 17-dic): GET /api/publicaciones con tope y cursor (antes bajaba todas las filas de la marca) y
// marcarBorrada que lee solo su fila (antes volvía a listar toda la marca).
import { describe, it, expect, beforeEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as ruta from "@/app/api/publicaciones/route";
import { listarPublicaciones, marcarBorrada } from "@/lib/publicaciones";

let db: Database.Database;
let cookie: string;
let marca: string;
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
  const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES ('C1', ?, ?, 'instagram', 'maestria', 'Z1', ?, ?)").run(marca, persona, T, T);
  db.prepare("INSERT INTO carrusel (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'instagram', ?, ?)").run(marca, persona, T, T);
  for (const id of ["P1", "P2", "P3", "P4", "P5"]) {
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, carrusel_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, 'K1', 'C1', 'normal', 'publicada', 'Z', ?, ?, ?)").run(
      id, marca, persona, T, T, T,
    );
  }
});

describe("lista de publicaciones con tope y cursor (T8-5)", () => {
  it("listarPublicaciones da las más recientes hasta el tope y sigue desde el cursor", () => {
    expect(listarPublicaciones(db, marca).map((p) => p.id)).toEqual(["P5", "P4", "P3", "P2", "P1"]);
    expect(listarPublicaciones(db, marca, { limite: 2 }).map((p) => p.id)).toEqual(["P5", "P4"]);
    expect(listarPublicaciones(db, marca, { limite: 2, antes: "P4" }).map((p) => p.id)).toEqual(["P3", "P2"]);
  });

  it("GET ?limite=&antes= devuelve la página y `siguiente` (null en la última); sin parámetros, como antes", async () => {
    const pedir = async (q: string) => (await ruta.GET(peticion("GET", `/api/publicaciones${q}`, { cookie }))).json();
    const a = await pedir("?limite=2");
    expect(a.publicaciones.map((p: { id: string }) => p.id)).toEqual(["P5", "P4"]);
    expect(a.siguiente).toBe("P4");
    const b = await pedir(`?limite=3&antes=${a.siguiente}`);
    expect(b.publicaciones.map((p: { id: string }) => p.id)).toEqual(["P3", "P2", "P1"]);
    expect(b.siguiente).toBe("P1");
    const c = await pedir("?limite=3&antes=P1");
    expect(c).toEqual({ publicaciones: [], siguiente: null, ultimos_tipos: {} });
    const todo = await pedir("");
    expect(todo.publicaciones).toHaveLength(5);
    expect(todo.siguiente).toBeNull();
    for (const malo of ["?limite=0", "?limite=abc", "?limite=5000"]) {
      expect((await ruta.GET(peticion("GET", `/api/publicaciones${malo}`, { cookie }))).status, malo).toBe(400);
    }
  });

  it("front fácil P: cada publicación trae el gancho de su versión (null en un carrusel o sin gancho)", async () => {
    const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B1', ?, ?, 'archivo', ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES ('CL1', ?, ?, 'B1', 0, 10, 'c.mp4', ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, gancho, creado_en, actualizado_en) VALUES ('V1', ?, ?, 'CL1', 'base', 'v.mp4', 1, 'Nadie te cuenta esto', ?, ?)").run(marca, persona, T, T);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES ('P6', ?, ?, 'V1', 'C1', 'normal', 'pendiente', ?, ?)").run(marca, persona, T, T);
    const r = await (await ruta.GET(peticion("GET", "/api/publicaciones", { cookie }))).json();
    const g = Object.fromEntries(r.publicaciones.map((p: { id: string; gancho: string | null }) => [p.id, p.gancho]));
    expect(g.P6).toBe("Nadie te cuenta esto");
    expect(g.P5).toBeNull();
  });

  it("marcarBorrada devuelve la misma fila que la lista, leyendo solo la suya", () => {
    const p = marcarBorrada(db, marca, "P2");
    expect(p).toEqual(listarPublicaciones(db, marca).find((f) => f.id === "P2"));
    expect(p?.retirada_en).toBeTruthy();
  });
});
