// POST /api/clips/:id/versiones con `titulo` opcional (contrato, regla 16): llega al motor como opciones.titulo_texto.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let muestra: string;
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-vt-"));
  muestra = path.join(c, "muestra.mp4");
  // 4 s: el motor dirá «video_corto» enseguida; aquí solo se mira qué se le pidió
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=160x288:rate=15", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", muestra]);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

function unClip(): string {
  const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
  const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
  const bruto = nuevoId(), clip = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, marca, persona, `brutos/${bruto}/original.mp4`, T, T);
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  fs.copyFileSync(muestra, path.join(datos, `clips/${clip}.mp4`));
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 4, ?, ?, ?)").run(clip, marca, persona, bruto, `clips/${clip}.mp4`, T, T);
  return clip;
}

const pedir = (clip: string, cuerpo?: unknown) => versiones.POST(peticion("POST", `/api/clips/${clip}/versiones`, { cookie, cuerpo }), params({ id: clip }));

async function opcionesDelTrabajo(r: Response) {
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  const fila = db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string };
  return JSON.parse(fila.entrada_json).opciones;
}

describe("título opcional en las versiones", () => {
  it("con `titulo`, el motor recibe opciones.titulo_texto (sin espacios sobrantes)", async () => {
    expect(await opcionesDelTrabajo(await pedir(unClip(), { titulo: "  Tres errores que frenan tus ventas " }))).toEqual({ titulo_texto: "Tres errores que frenan tus ventas" });
  });

  it("sin `titulo` (sin cuerpo o con cuerpo vacío) todo sigue como antes: sin opciones", async () => {
    expect(await opcionesDelTrabajo(await pedir(unClip()))).toEqual({});
    expect(await opcionesDelTrabajo(await pedir(unClip(), {}))).toEqual({});
  });

  it("un título que no es texto de 1 a 120 caracteres da 400 y no encola nada", async () => {
    const clip = unClip();
    for (const malo of [5, "", "   ", "x".repeat(121), ["a"], null]) {
      const r = await pedir(clip, { titulo: malo });
      expect(r.status, JSON.stringify(malo)).toBe(400);
      expect((await r.json()).error.codigo).toBe("datos_invalidos");
    }
    expect(db.prepare("SELECT COUNT(*) n FROM trabajo").pluck().get()).toBe(0);
  });

  it("decisión 3.6: con título, el dominio dice que el gancho sale de las plantillas; sin nada, no dice origen", async () => {
    const dominio = async (r: Response) => {
      const { trabajo_id } = await r.json();
      await colaDeLaApp(db).esperarVacia();
      return JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json).dominio;
    };
    const clip = unClip();
    expect(await dominio(await pedir(clip, { titulo: "Hola" }))).toEqual({ clip_id: clip, gancho_origen: "plantilla" });
    expect(await dominio(await pedir(clip))).toEqual({ clip_id: clip });
  });

  it("clip inexistente sigue dando 404 aunque venga título", async () => {
    expect((await pedir("NOEXISTE", { titulo: "Hola" })).status).toBe(404);
  });
});

describe("D3-5: una tanda de versiones a la vez por clip", () => {
  it("con otra tanda del mismo clip en cola o en curso, 409 versiones_en_curso (aunque el título cambie); otro clip sí entra", async () => {
    const clip = unClip();
    const primera = await pedir(clip, { titulo: "Uno" });
    expect(primera.status).toBe(202);
    const r = await pedir(clip, { titulo: "Otro" });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("versiones_en_curso");
    expect((await pedir(unClip())).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect((await pedir(clip, { titulo: "Ya terminó" })).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
  });
});
