// T2 (auditoría v2, hallazgo 5): «Editar con un estilo» no acepta un estilo validado cuya carpeta no pasa el validador
// (V2-FR-060, el que filtra el menú de Estilos, sin mirar imágenes ni huecos: ver editar.test.ts H41): 409 estilo_roto.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { crearVersion } from "../central-fixtura";
import { nuevoId } from "@/lib/ulid";
import * as sesion from "@/app/api/sesion/route";
import * as editar from "@/app/api/clips/[id]/editar/route";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

/** Clip con su vídeo (de mentira) y sin transcripción: si pasa la barrera del estilo, la ruta para en sin_transcripcion. */
function clip(): string {
  const { version, clip: c } = crearVersion(db, datos, ids);
  db.prepare("UPDATE clip SET ruta = ? WHERE id = ?").run(`versiones/${version}.mp4`, c);
  return c;
}

/** Estilo validado con estos archivos en su carpeta (ruta relativa → contenido). */
function estilo(archivos: Record<string, string | Buffer>): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  for (const [f, contenido] of Object.entries(archivos)) {
    fs.mkdirSync(path.dirname(path.join(datos, rel, f)), { recursive: true });
    fs.writeFileSync(path.join(datos, rel, f), contenido);
  }
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, 'Roto', ?, 'reelkit', 'validado', ?, ?)").run(id, ids.marca_id, ids.persona_id, rel, T, T);
  return id;
}

const pedir = (c: string, cuerpo: unknown) => editar.POST(peticion("POST", `/api/clips/${c}/editar`, { cookie, cuerpo }), params({ id: c }));
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("POST /api/clips/:id/editar con un estilo roto", () => {
  it("un JSON de la carpeta que no es JSON → 409 estilo_roto con el motivo; no se encola nada", async () => {
    const c = clip();
    const r = await pedir(c, { estilo_id: estilo({ "spec.json": JSON.stringify({ scenes: [] }), "ajustes.json": "{ roto" }) });
    expect(r.status).toBe(409);
    const { error } = await r.json();
    expect(error.codigo).toBe("estilo_roto");
    expect(error.mensaje).toContain("ajustes.json");
    expect(error.mensaje_en).toBeTruthy();
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 0 });
  });

  it("también con un spec propio en la petición: la carpeta del estilo tiene que estar en regla", async () => {
    const r = await pedir(clip(), { estilo_id: estilo({ "spec.json": "{ roto" }), spec: { scenes: [] } });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("estilo_roto");
  });

  it("un estilo con un motor que esta app no tiene → 409 estilo_roto", async () => {
    const id = estilo({ "spec.json": JSON.stringify({ scenes: [] }) });
    db.prepare("UPDATE estilo SET motor = 'otro' WHERE id = ?").run(id);
    const r = await pedir(clip(), { estilo_id: id });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("estilo_roto");
  });

  it("con la carpeta en regla pasa la barrera (y para después, por la transcripción que falta)", async () => {
    const r = await pedir(clip(), { estilo_id: estilo({ "spec.json": JSON.stringify({ scenes: [] }), "capturas/web.png": PNG }) });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_transcripcion");
  });

  // 3.5 de DECISIONES-dueño-2026-12-16 (sí del dueño): validador completo, también el contenido de las imágenes y los huecos.
  it("una captura que no es imagen de verdad → 409 estilo_roto con su nombre", async () => {
    const r = await pedir(clip(), { estilo_id: estilo({ "spec.json": JSON.stringify({ scenes: [] }), "capturas/web.png": "no soy un png" }) });
    expect(r.status).toBe(409);
    const { error } = await r.json();
    expect(error.codigo).toBe("estilo_roto");
    expect(error.mensaje).toContain("capturas/web.png");
  });

  it("un hueco del spec sin su captura en el estilo → 409 estilo_roto", async () => {
    const spec = { scenes: [{ layers: [{ type: "window", img: "producto" }] }] };
    const r = await pedir(clip(), { estilo_id: estilo({ "spec.json": JSON.stringify(spec) }) });
    expect(r.status).toBe(409);
    const { error } = await r.json();
    expect(error.codigo).toBe("estilo_roto");
    expect(error.mensaje).toContain("producto");
  });
});
