// GET /api/clips/:id/versiones (contrato, reglas 17 y 28): solo lectura, las versiones de un clip con su gancho y su descripción.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function clipNuevo(): string {
  const bruto = nuevoId(), clip = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 10, 'clips/x.mp4', ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, T, T);
  return clip;
}
function versionNueva(clip: string, formato: string, limpio: number, creado: string, eliminada = false): string {
  const id = nuevoId();
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, 'v.mp4', ?, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, clip, formato, limpio, creado, creado, eliminada ? creado : null,
  );
  return id;
}
const leer = (clip: string, conSesion = true) => versiones.GET(peticion("GET", `/api/clips/${clip}/versiones`, conSesion ? { cookie } : {}), params({ id: clip }));

describe("GET /api/clips/:id/versiones", () => {
  it("devuelve { id, formato, limpio } de las versiones no eliminadas, en orden estable", async () => {
    const clip = clipNuevo();
    const b = versionNueva(clip, "franjas_titulo", 1, "2026-12-01T00:00:02Z");
    const a = versionNueva(clip, "vertical_completo", 1, "2026-12-01T00:00:01Z");
    versionNueva(clip, "titulo_subrayado", 1, "2026-12-01T00:00:03Z", true);
    versionNueva(clipNuevo(), "titulo_desaparece", 1, "2026-12-01T00:00:04Z"); // de otro clip
    const r = await leer(clip);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      versiones: [
        { id: a, formato: "vertical_completo", limpio: true, gancho: null, descripcion: null, gancho_pantalla: null, gancho_origen: null },
        { id: b, formato: "franjas_titulo", limpio: true, gancho: null, descripcion: null, gancho_pantalla: null, gancho_origen: null },
      ],
    });
  });

  it("regla 28: trae el gancho y la descripción guardados, o null si no hay", async () => {
    const clip = clipNuevo();
    const con = versionNueva(clip, "vertical_completo", 1, "2026-12-01T00:00:01Z");
    const sin = versionNueva(clip, "franjas_titulo", 0, "2026-12-01T00:00:02Z");
    db.prepare("UPDATE version SET gancho = ?, descripcion = ?, gancho_pantalla = ?, gancho_origen = 'ia' WHERE id = ?").run("El error que casi todos cometen", "Mira esto.\n\n#a #b #c #d #e", "Nadie te cuenta esto", con);
    const r = await leer(clip);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      versiones: [
        { id: con, formato: "vertical_completo", limpio: true, gancho: "El error que casi todos cometen", descripcion: "Mira esto.\n\n#a #b #c #d #e", gancho_pantalla: "Nadie te cuenta esto", gancho_origen: "ia" },
        { id: sin, formato: "franjas_titulo", limpio: false, gancho: null, descripcion: null, gancho_pantalla: null, gancho_origen: null },
      ],
    });
  });

  it("un clip sin versiones devuelve la lista vacía", async () => {
    const r = await leer(clipNuevo());
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ versiones: [] });
  });

  it("404 si el clip no existe, 401 sin sesión", async () => {
    expect((await leer("NOEXISTE")).status).toBe(404);
    expect((await leer(clipNuevo(), false)).status).toBe(401);
  });

  it("no cambia nada en la base (solo lectura)", async () => {
    const clip = clipNuevo();
    versionNueva(clip, "vertical_completo", 0, T);
    const antes = JSON.stringify(db.prepare("SELECT * FROM version").all());
    await leer(clip);
    expect(JSON.stringify(db.prepare("SELECT * FROM version").all())).toBe(antes);
  });
});
