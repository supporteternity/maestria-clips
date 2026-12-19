// T4 (diseño 2026-12-18 §1.2 y §8): DELETE /api/competencia/[id] deja de vigilar una cuenta (borrado lógico de la cuenta y sus vídeos).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as competencia from "@/app/api/competencia/route";
import * as unaCuenta from "@/app/api/competencia/[id]/route";
import * as videos from "@/app/api/videos-competencia/route";
import type Database from "better-sqlite3";

// Modo central fingido solo donde se pide: la sesión local no trae rol central, así que exigirEditar debe dar 403.
const central = vi.hoisted(() => ({ activo: false }));
vi.mock("@/lib/central/config", async (original) => ({ ...(await original<typeof import("@/lib/central/config")>()), hayCentral: () => central.activo }));
afterEach(() => {
  central.activo = false;
});

const T = "2026-12-01T00:00:00Z";
let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { usuario: "rival" } }))).json()).cuenta.id;
  db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, vistas, creado_en, actualizado_en) VALUES ('V1', ?, ?, ?, 'https://www.instagram.com/reel/a/', 300, ?, ?)").run(ids.marca_id, ids.persona_id, cuenta, T, T);
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, video_competencia_id, creado_en, actualizado_en) VALUES ('E1', ?, ?, 'Edición de @rival', 'e1', 'reelkit', 'V1', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
});

const borrar = (id: string) => unaCuenta.DELETE(peticion("DELETE", `/api/competencia/${id}`, { cookie }), params({ id }));
const listar = async () => (await (await competencia.GET(peticion("GET", "/api/competencia", { cookie }))).json()).competencia;
const listarVideos = async () => (await (await videos.GET(peticion("GET", "/api/videos-competencia", { cookie }))).json()).videos;

describe("DELETE /api/competencia/[id]", () => {
  it("oculta la cuenta y sus vídeos y no toca los estilos clonados", async () => {
    expect(await listarVideos()).toHaveLength(1);
    const r = await borrar(cuenta);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(await listar()).toEqual([]);
    expect(await listarVideos()).toEqual([]);
    expect(db.prepare("SELECT eliminado_en IS NOT NULL b FROM video_competencia WHERE id = 'V1'").get()).toEqual({ b: 1 });
    expect(db.prepare("SELECT eliminado_en, video_competencia_id FROM estilo WHERE id = 'E1'").get()).toEqual({ eliminado_en: null, video_competencia_id: "V1" });
  });

  it("una cuenta de otra marca, una que no existe o ya borrada → 404", async () => {
    const otra = "MARCA_OTRA";
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
    db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('K_OTRA', ?, ?, 'instagram', 'ajena', ?, ?)").run(otra, ids.persona_id, T, T);
    expect((await borrar("K_OTRA")).status).toBe(404);
    expect(db.prepare("SELECT eliminado_en FROM cuenta_competencia WHERE id = 'K_OTRA'").get()).toEqual({ eliminado_en: null });
    expect((await borrar("NO_EXISTE")).status).toBe(404);
    expect((await borrar(cuenta)).status).toBe(200);
    expect((await borrar(cuenta)).status).toBe(404);
  });

  it("en modo central, un rol que no puede editar → 403 sin_permiso y la cuenta sigue", async () => {
    central.activo = true;
    const r = await borrar(cuenta);
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
    expect(db.prepare("SELECT eliminado_en FROM cuenta_competencia WHERE id = ?").get(cuenta)).toEqual({ eliminado_en: null });
  });

  it("se puede volver a vigilar tras dejar de hacerlo", async () => {
    await borrar(cuenta);
    const r = await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { usuario: "@rival" } }));
    expect(r.status).toBe(201);
    expect(await listar()).toEqual([expect.objectContaining({ usuario: "rival", red: "instagram" })]);
  });
});
