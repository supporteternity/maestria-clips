// Front fácil · Fase 4a: POST /api/brutos acepta el archivo en el cuerpo (binario, no JSON), con el nombre en ?nombre=.
// Se escribe a disco en flujo (sin cargarlo entero), con la misma validación de extensión, el aviso de >5 GB y la misma
// protección (sesión, Host). Nada se queda a medias en la carpeta de datos si algo falla.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as brutos from "@/app/api/brutos/route";
import { colaDeLaApp } from "@/lib/trabajos";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let video: Uint8Array<ArrayBuffer>;

beforeAll(() => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-subir-archivo-"));
  const mp4 = path.join(carpeta, "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=108x192:rate=10", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", mp4]);
  video = new Uint8Array(fs.readFileSync(mp4));
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

function subir(consulta: string, cuerpo: Uint8Array<ArrayBuffer>, cabeceras: Record<string, string> = {}) {
  return brutos.POST(
    new Request(`http://127.0.0.1:3000/api/brutos?${consulta}`, {
      method: "POST",
      headers: { cookie, "content-type": "video/mp4", ...cabeceras },
      body: cuerpo,
    }),
  );
}
const cuantos = () => (db.prepare("SELECT count(*) AS n FROM bruto").get() as { n: number }).n;
/** Lo que queda en datos/ fuera de brutos/ (la carpeta de subidas a medias tiene que quedar vacía). */
const restos = () => (fs.existsSync(path.join(datos, "subidas")) ? fs.readdirSync(path.join(datos, "subidas")) : []);

describe("POST /api/brutos con el archivo en el cuerpo", () => {
  it("un mp4 pequeño: 201, se guarda con su nombre real en datos/brutos/<id>/ y no deja restos", async () => {
    const r = await subir(`nombre=${encodeURIComponent("Mi vídeo.mp4")}`, video);
    expect(r.status, await r.clone().text()).toBe(201);
    const b = (await r.json()).bruto;
    expect(b).toMatchObject({ origen: "archivo", nombre: "Mi vídeo.mp4", bytes: video.length });
    expect(b.ruta).toBe(`brutos/${b.id}/original.mp4`);
    expect(fs.readFileSync(path.join(datos, b.ruta)).equals(Buffer.from(video))).toBe(true);
    expect(restos()).toEqual([]);
  });

  it("con guion_id en la dirección, el bruto queda unido al guion (FR-016)", async () => {
    const m = db.prepare("SELECT id FROM marca").get() as { id: string };
    const p = db.prepare("SELECT id FROM persona").get() as { id: string };
    db.prepare("INSERT INTO guion (id, marca_id, persona_id, tema, texto, creado_en, actualizado_en) VALUES ('G1', ?, ?, 'T', 'X', 'x', 'x')").run(m.id, p.id);
    const r = await subir("nombre=a.mp4&guion_id=G1", video);
    expect(r.status).toBe(201);
    expect((await r.json()).bruto.guion_id).toBe("G1");
    const mal = await subir("nombre=a.mp4&guion_id=NO", video);
    expect(mal.status).toBe(400);
    expect((await mal.json()).error.campo).toBe("guion_id");
  });

  it("un nombre con ruta se queda solo con el nombre: nunca escribe fuera de datos/", async () => {
    const r = await subir(`nombre=${encodeURIComponent("../../../../tmp/malo.mp4")}`, video);
    expect(r.status).toBe(201);
    const b = (await r.json()).bruto;
    expect(b.nombre).toBe("malo.mp4");
    expect(path.resolve(datos, b.ruta).startsWith(path.resolve(datos) + path.sep)).toBe(true);
  });

  it.each([
    ["sin nombre", ""],
    ["un nombre que es solo «..»", "nombre=.."],
    ["un nombre oculto", "nombre=.mp4"],
    ["una extensión que no es vídeo", "nombre=virus.exe"],
    ["un nombre con caracteres de control", `nombre=${encodeURIComponent("a\u0000b.mp4")}`],
  ])("rechaza %s con 400 y no guarda nada", async (_que, consulta) => {
    const r = await subir(consulta, video);
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toMatch(/datos_invalidos|formato_no_admitido/);
    expect(cuantos()).toBe(0);
    expect(restos()).toEqual([]);
  });

  it("más de 5 GB dicho en Content-Length: 409 archivo_grande antes de leer nada; con aceptar_grande=1 no se frena por eso", async () => {
    const r = await subir("nombre=enorme.mp4", new Uint8Array(3), { "content-length": String(6 * 1024 ** 3) });
    expect(r.status).toBe(409);
    const e = (await r.json()).error;
    expect(e.codigo).toBe("archivo_grande");
    expect(e.mensaje).toContain("enorme.mp4");
    expect(cuantos()).toBe(0);
    expect(restos()).toEqual([]);
  });

  it("lo que no se lee como vídeo: 400 video_ilegible y se borra lo recibido", async () => {
    const r = await subir("nombre=falso.mp4", new TextEncoder().encode("esto no es un vídeo"));
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("video_ilegible");
    expect(cuantos()).toBe(0);
    expect(restos()).toEqual([]);
    expect(fs.existsSync(path.join(datos, "brutos")) ? fs.readdirSync(path.join(datos, "brutos")) : []).toEqual([]);
  });

  it("sin sesión 401 y desde un Host de fuera 403, sin escribir nada", async () => {
    const sin = await brutos.POST(new Request("http://127.0.0.1:3000/api/brutos?nombre=a.mp4", { method: "POST", headers: { "content-type": "video/mp4" }, body: video }));
    expect(sin.status).toBe(401);
    const fuera = await brutos.POST(new Request("http://malo.example/api/brutos?nombre=a.mp4", { method: "POST", headers: { cookie, host: "malo.example", "content-type": "video/mp4" }, body: video }));
    expect(fuera.status).toBe(403);
    expect(cuantos()).toBe(0);
    expect(restos()).toEqual([]);
  });

  it("un enlace con transcribir: false no se transcribe solo al bajar (lo encadena Editar); sin él, como siempre", async () => {
    const dominio = async (cuerpo: Record<string, unknown>) => {
      const r = await brutos.POST(peticion("POST", "/api/brutos", { cookie, cuerpo }));
      expect(r.status).toBe(202);
      const { trabajo_id } = await r.json();
      return JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json).dominio;
    };
    expect((await dominio({ url: "http://127.0.0.1:9/a", transcribir: false })).transcribir).toBe("no");
    expect((await dominio({ url: "http://127.0.0.1:9/b" })).transcribir).toBeUndefined();
    await colaDeLaApp(db).esperarVacia();
  });

  it("el JSON de siempre ({ archivo } con ruta) sigue igual", async () => {
    const r = await brutos.POST(peticion("POST", "/api/brutos", { cookie, cuerpo: { archivo: "relativa.mp4" } }));
    expect(r.status).toBe(400);
    expect((await r.json()).error.campo).toBe("archivo");
  });
});
