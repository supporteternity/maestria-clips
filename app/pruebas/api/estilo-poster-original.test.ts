// Front fácil (Fase 5, «la foto del gancho siempre visible»): GET /api/estilos/:id/poster da la foto de su vídeo de prueba
// (prueba.mp4; si aún no la hay, muestra.mp4; con ?gancho=1, la galería, antes el gancho del reel original) y GET /api/estilos/:id/original y /original/foto, el reel copiado (o uno de sus
// fotogramas si el reel ya no está) para compararlo lado a lado. La misma protección que /video: sesión, marca y vivo.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as poster from "@/app/api/estilos/[id]/poster/route";
import * as lista from "@/app/api/estilos/route";
import * as original from "@/app/api/estilos/[id]/original/route";
import * as foto from "@/app/api/estilos/[id]/original/foto/route";
import { fijarEjecutorPosteres } from "@/lib/posteres";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ffmpeg: string[];
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ffmpeg = [];
  // ffmpeg falso: el JPG dice de qué vídeo salió.
  fijarEjecutorPosteres(async (_cmd, args) => {
    const entrada = args[args.indexOf("-i") + 1];
    ffmpeg.push(path.basename(entrada));
    fs.writeFileSync(args[args.length - 1], `JPG de ${path.basename(entrada)}`);
    return { codigo: 0, salida: "" };
  });
});
afterEach(() => fijarEjecutorPosteres(null));

function estilo(archivos: Record<string, string>, eliminado = false): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  for (const [nombre, contenido] of Object.entries(archivos)) {
    fs.mkdirSync(path.dirname(path.join(datos, rel, nombre)), { recursive: true });
    fs.writeFileSync(path.join(datos, rel, nombre), contenido);
  }
  fs.mkdirSync(path.join(datos, rel), { recursive: true });
  const m = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
  const p = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?)").run(id, m, p, `E${id}`, rel, T, T, eliminado ? T : null);
  return id;
}
const pedir = (ruta: { GET: typeof poster.GET }, id: string, opciones: { rango?: string; sinSesion?: boolean; consulta?: string } = {}) => {
  const req = peticion("GET", `/api/estilos/${id}/x${opciones.consulta ?? ""}`, opciones.sinSesion ? {} : { cookie });
  if (opciones.rango) req.headers.set("range", opciones.rango);
  return ruta.GET(req, params({ id }));
};

describe("GET /api/estilos/:id/poster", () => {
  it("la foto de la prueba; sin prueba, la de la muestra; se guarda y no vuelve a llamar a ffmpeg", async () => {
    const e = estilo({ "muestra.mp4": "M", "prueba.mp4": "P" });
    const r = await pedir(poster, e);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(await r.text()).toBe("JPG de prueba.mp4");
    await pedir(poster, e);
    expect(ffmpeg).toEqual(["prueba.mp4"]);
    expect(await (await pedir(poster, estilo({ "muestra.mp4": "M" }))).text()).toBe("JPG de muestra.mp4");
  });

  // Auditoría 22-dic (C4): /poster es también el de «tu vídeo» (Comparar, ficha): sin ?gancho=1 nunca es el reel de otro.
  it("con ?gancho=1 (la galería) y fotogramas del reel original, la foto es el primero (su gancho), aunque haya prueba; sin ffmpeg", async () => {
    const e = estilo({ "prueba.mp4": "P", "referencia/fotogramas/f_01_1.47s.jpg": "B", "referencia/fotogramas/f_00_0.00s.jpg": "A", "referencia/fotogramas/otro.png": "X" });
    const r = await pedir(poster, e, { consulta: "?gancho=1" });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(await r.text()).toBe("A");
    expect(ffmpeg).toEqual([]);
  });

  it("sin ?gancho=1 es la foto de la prueba aunque haya fotogramas del original; con ?gancho=1 y sin ellos, también", async () => {
    const e = estilo({ "prueba.mp4": "P", "referencia/fotogramas/f_00_0.00s.jpg": "A" });
    expect(await (await pedir(poster, e)).text()).toBe("JPG de prueba.mp4");
    expect(await (await pedir(poster, estilo({ "prueba.mp4": "P" }), { consulta: "?gancho=1" })).text()).toBe("JPG de prueba.mp4");
  });

  // C5: un reel que entra desde negro (look.entrada_negro_s) daría un cuadro negro: el gancho es el primero ya con imagen.
  it("con look.entrada_negro_s, el gancho es el primer fotograma desde ese segundo; si no hay ninguno, el primero", async () => {
    const spec = (s: number) => JSON.stringify({ look: { entrada_negro_s: s } });
    const fotos = { "referencia/fotogramas/f_00_0.00s.jpg": "A", "referencia/fotogramas/f_01_0.47s.jpg": "B", "referencia/fotogramas/f_02_1.47s.jpg": "C" };
    expect(await (await pedir(poster, estilo({ ...fotos, "spec.json": spec(0.5) }), { consulta: "?gancho=1" })).text()).toBe("C");
    expect(await (await pedir(poster, estilo({ ...fotos, "spec.json": spec(0.4) }), { consulta: "?gancho=1" })).text()).toBe("B");
    expect(await (await pedir(poster, estilo({ ...fotos, "spec.json": spec(1.5) }), { consulta: "?gancho=1" })).text()).toBe("A");
  });

  it("una prueba nueva (validar otra vez) da foto nueva", async () => {
    const e = estilo({ "prueba.mp4": "P" });
    await pedir(poster, e);
    const ruta = path.join(datos, "estilos", e, "prueba.mp4");
    fs.writeFileSync(ruta, "P2");
    fs.utimesSync(ruta, new Date(), new Date(Date.now() + 5000));
    await pedir(poster, e);
    expect(ffmpeg).toHaveLength(2);
  });

  it("404 sin vídeo, si no existe, borrado; 401 sin sesión", async () => {
    const sin = await pedir(poster, estilo({ "spec.json": "{}" }));
    expect(sin.status).toBe(404);
    expect((await sin.json()).error.codigo).toBe("archivo_falta");
    expect((await pedir(poster, "NO")).status).toBe(404);
    expect((await pedir(poster, estilo({ "prueba.mp4": "P" }, true))).status).toBe(404);
    expect((await pedir(poster, estilo({ "prueba.mp4": "P" }), { sinSesion: true })).status).toBe(401);
  });
});

describe("GET /api/estilos · tiene_poster (S2: sin 404 del póster en la galería)", () => {
  it("true con fotogramas del original, prueba.mp4 o muestra.mp4 (el criterio de /poster); false sin nada", async () => {
    const [f, p, m, n] = [estilo({ "referencia/fotogramas/f_00_0.00s.jpg": "A" }), estilo({ "prueba.mp4": "P" }), estilo({ "muestra.mp4": "M" }), estilo({ "spec.json": "{}" })];
    const r = await lista.GET(peticion("GET", "/api/estilos", { cookie }));
    const de = new Map(((await r.json()).estilos as { id: string; tiene_poster: boolean }[]).map((e) => [e.id, e.tiene_poster]));
    expect([de.get(f), de.get(p), de.get(m), de.get(n)]).toEqual([true, true, true, false]);
    // Y coincide con lo que responde /poster.
    expect((await pedir(poster, n)).status).toBe(404);
  });

  it("EC-3: tiene_video solo con prueba.mp4 (lo único que sirve /video)", async () => {
    const [p, m, n] = [estilo({ "prueba.mp4": "P" }), estilo({ "muestra.mp4": "M" }), estilo({ "spec.json": "{}" })];
    const r = await lista.GET(peticion("GET", "/api/estilos", { cookie }));
    const de = new Map(((await r.json()).estilos as { id: string; tiene_video: boolean }[]).map((e) => [e.id, e.tiene_video]));
    expect([de.get(p), de.get(m), de.get(n)]).toEqual([true, false, false]);
  });
});

describe("GET /api/estilos/:id/original y /original/foto", () => {
  it("el reel copiado, con Range", async () => {
    const e = estilo({ "referencia/reel.mp4": "0123456789" });
    const r = await pedir(original, e, { rango: "bytes=0-3" });
    expect(r.status).toBe(206);
    expect(await r.text()).toBe("0123");
  });

  it("sin reel (se borra tras el análisis): 404 archivo_falta, y la foto da un fotograma del medio", async () => {
    const e = estilo({ "referencia/fotogramas/f_00_0.00s.jpg": "A", "referencia/fotogramas/f_01_0.50s.jpg": "B", "referencia/fotogramas/f_02_1.00s.jpg": "C" });
    const r = await pedir(original, e);
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("archivo_falta");
    const f = await pedir(foto, e);
    expect(f.status).toBe(200);
    expect(f.headers.get("content-type")).toBe("image/jpeg");
    expect(await f.text()).toBe("B");
  });

  it("404 sin fotogramas, si no existe o está borrado; 401 sin sesión", async () => {
    expect((await pedir(foto, estilo({ "spec.json": "{}" }))).status).toBe(404);
    expect((await pedir(foto, "NO")).status).toBe(404);
    expect((await pedir(original, estilo({ "referencia/reel.mp4": "R" }, true))).status).toBe(404);
    expect((await pedir(original, estilo({ "referencia/reel.mp4": "R" }), { sinSesion: true })).status).toBe(401);
    expect((await pedir(foto, estilo({ "referencia/fotogramas/f_00_0.00s.jpg": "A" }), { sinSesion: true })).status).toBe(401);
  });
});
