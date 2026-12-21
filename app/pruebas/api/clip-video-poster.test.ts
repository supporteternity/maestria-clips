// Versiones v2 · F1 (diseño 2026-12-13 §9 y §10): ver los vídeos en la galería.
// GET /api/clips/:id/video (mp4 con Range), GET /api/clips/:id/poster y GET /api/versiones/:id/poster (JPG de 360 px,
// sacado con ffmpeg la primera vez y guardado en datos/posteres/). ffmpeg es falso: nunca se ejecuta en las pruebas.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as clipVideo from "@/app/api/clips/[id]/video/route";
import * as clipPoster from "@/app/api/clips/[id]/poster/route";
import * as clipVistazo from "@/app/api/clips/[id]/vistazo/route";
import * as versionPoster from "@/app/api/versiones/[id]/poster/route";
import { fijarEjecutorPosteres } from "@/lib/posteres";
import { nuevoId } from "@/lib/ulid";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";
const BYTES = Buffer.from("0123456789abcdefghij"); // 20 bytes que hacen de vídeo
const JPG = Buffer.from("JPG-FALSO");

/** Llamadas a ffmpeg (args). El ejecutor falso escribe JPG en la salida (último argumento) salvo que `sinFotograma(args)`. */
let llamadas: string[][];
let sinFotograma: (args: string[]) => boolean;
const ffmpegFalso: Ejecutor = async (programa, args) => {
  llamadas.push([programa, ...args]);
  if (!sinFotograma(args)) fs.writeFileSync(args[args.length - 1], JPG);
  return { codigo: 0, salida: "" };
};

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  llamadas = [];
  sinFotograma = () => false;
  fijarEjecutorPosteres(ffmpegFalso);
});

afterEach(() => fijarEjecutorPosteres(null));

function escribir(ruta: string): void {
  const abs = path.join(datos, ruta);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, BYTES);
}

function clipCon(ruta: string, opciones: { escribir?: boolean; marca_id?: string; eliminado?: boolean } = {}): string {
  const marca_id = opciones.marca_id ?? ids.marca_id;
  const bruto = nuevoId(), id = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, marca_id, ids.persona_id, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, 0, 10, ?, ?, ?, ?)").run(
    id, marca_id, ids.persona_id, bruto, ruta, T, T, opciones.eliminado ? T : null,
  );
  if (opciones.escribir !== false) escribir(ruta);
  return id;
}

function versionCon(ruta: string, opciones: { escribir?: boolean; marca_id?: string } = {}): string {
  const clip = clipCon(`clips/${nuevoId()}.mp4`, { marca_id: opciones.marca_id });
  const id = nuevoId();
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', ?, 1, ?, ?)").run(
    id, opciones.marca_id ?? ids.marca_id, ids.persona_id, clip, ruta, T, T,
  );
  if (opciones.escribir !== false) escribir(ruta);
  return id;
}

function otraMarca(): string {
  const otra = nuevoId();
  db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
  return otra;
}

const pedirVideo = (id: string, opciones: { rango?: string; sinSesion?: boolean } = {}) => {
  const req = peticion("GET", `/api/clips/${id}/video`, opciones.sinSesion ? {} : { cookie });
  if (opciones.rango) req.headers.set("range", opciones.rango);
  return clipVideo.GET(req, params({ id }));
};
const pedirPosterClip = (id: string, sinSesion = false) => clipPoster.GET(peticion("GET", `/api/clips/${id}/poster`, sinSesion ? {} : { cookie }), params({ id }));
const pedirPosterVersion = (id: string) => versionPoster.GET(peticion("GET", `/api/versiones/${id}/poster`, { cookie }), params({ id }));

describe("GET /api/clips/:id/video", () => {
  it("200 con el mp4 entero y Accept-Ranges", async () => {
    const r = await pedirVideo(clipCon("brutos/b/clip1.mp4"));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("video/mp4");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await r.arrayBuffer())).toEqual(BYTES);
  });

  it("206 con Range (solo ese trozo)", async () => {
    const r = await pedirVideo(clipCon("brutos/b/clip2.mp4"), { rango: "bytes=5-9" });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 5-9/20");
    expect(Buffer.from(await r.arrayBuffer()).toString()).toBe("56789");
  });

  it("sirve también un clip editado (su vídeo está en la carpeta de su trabajo)", async () => {
    const r = await pedirVideo(clipCon("trabajos/T1/salida.mp4"));
    expect(r.status).toBe(200);
  });

  it("401 sin sesión; 404 si no existe, está borrado o es de otra marca", async () => {
    expect((await pedirVideo(clipCon("brutos/b/c3.mp4"), { sinSesion: true })).status).toBe(401);
    expect((await pedirVideo("NOEXISTE")).status).toBe(404);
    expect((await pedirVideo(clipCon("brutos/b/c4.mp4", { eliminado: true }))).status).toBe(404);
    const ajeno = await pedirVideo(clipCon("brutos/b/c5.mp4", { marca_id: otraMarca() }));
    expect(ajeno.status).toBe(404);
    expect((await ajeno.json()).error.codigo).toBe("no_encontrado");
  });

  it("404 archivo_falta si el archivo no está o la ruta sale de la carpeta de datos", async () => {
    const falta = await pedirVideo(clipCon("brutos/b/no-esta.mp4", { escribir: false }));
    expect(falta.status).toBe(404);
    expect((await falta.json()).error.codigo).toBe("archivo_falta");
    fs.writeFileSync(path.join(path.dirname(datos), "fuera-clip.mp4"), BYTES);
    expect((await pedirVideo(clipCon("../fuera-clip.mp4", { escribir: false }))).status).toBe(404);
  });
});

describe("GET /api/clips/:id/poster", () => {
  it("la primera vez saca el fotograma del segundo 1 con ffmpeg (360 px de ancho) y lo guarda en datos/posteres/", async () => {
    const id = clipCon("brutos/b/p1.mp4");
    const r = await pedirPosterClip(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toMatch(/private/);
    expect(Buffer.from(await r.arrayBuffer())).toEqual(JPG);
    expect(llamadas).toHaveLength(1);
    const [programa, ...args] = llamadas[0];
    expect(programa).toBe("ffmpeg");
    expect(args[args.indexOf("-ss") + 1]).toBe("1");
    expect(args[args.indexOf("-i") + 1]).toBe(path.join(datos, "brutos/b/p1.mp4"));
    expect(args.join(" ")).toMatch(/scale=360:-2/);
    expect(fs.readFileSync(path.join(datos, "posteres", `clip-${id}.jpg`))).toEqual(JPG);
  });

  it("la segunda vez reutiliza el póster guardado: ffmpeg no vuelve a ejecutarse", async () => {
    const id = clipCon("brutos/b/p2.mp4");
    expect((await pedirPosterClip(id)).status).toBe(200);
    expect((await pedirPosterClip(id)).status).toBe(200);
    expect(llamadas).toHaveLength(1);
  });

  it("dos peticiones a la vez sacan el póster una sola vez", async () => {
    const id = clipCon("brutos/b/p2b.mp4");
    const [a, b] = await Promise.all([pedirPosterClip(id), pedirPosterClip(id)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(llamadas).toHaveLength(1);
  });

  it("si el vídeo dura menos de 1 s (no hay fotograma en el segundo 1), usa el primero", async () => {
    sinFotograma = (args) => args[args.indexOf("-ss") + 1] === "1";
    const r = await pedirPosterClip(clipCon("brutos/b/corto.mp4"));
    expect(r.status).toBe(200);
    expect(llamadas.map((a) => a[a.indexOf("-ss") + 1])).toEqual(["1", "0"]);
  });

  it("404 si ffmpeg no consigue ningún fotograma (y no queda nada a medias en datos/posteres/)", async () => {
    sinFotograma = () => true;
    const r = await pedirPosterClip(clipCon("brutos/b/roto.mp4"));
    expect(r.status).toBe(404);
    const carpeta = path.join(datos, "posteres");
    expect(fs.existsSync(carpeta) ? fs.readdirSync(carpeta) : []).toEqual([]);
  });

  it("401 sin sesión; 404 si no existe, es de otra marca, falta el vídeo o la ruta sale de datos (sin llamar a ffmpeg)", async () => {
    expect((await pedirPosterClip(clipCon("brutos/b/p3.mp4"), true)).status).toBe(401);
    expect((await pedirPosterClip("NOEXISTE")).status).toBe(404);
    expect((await pedirPosterClip(clipCon("brutos/b/p4.mp4", { marca_id: otraMarca() }))).status).toBe(404);
    expect((await pedirPosterClip(clipCon("brutos/b/p5.mp4", { escribir: false }))).status).toBe(404);
    fs.writeFileSync(path.join(path.dirname(datos), "fuera-p.mp4"), BYTES);
    expect((await pedirPosterClip(clipCon("../fuera-p.mp4", { escribir: false }))).status).toBe(404);
    expect(llamadas).toHaveLength(0);
  });
});

describe("GET /api/versiones/:id/poster", () => {
  it("crea version-<id>.jpg la primera vez y lo reutiliza después", async () => {
    const id = versionCon("versiones/v1.mp4");
    const r = await pedirPosterVersion(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toMatch(/private/);
    expect(fs.existsSync(path.join(datos, "posteres", `version-${id}.jpg`))).toBe(true);
    expect((await pedirPosterVersion(id)).status).toBe(200);
    expect(llamadas).toHaveLength(1);
  });

  it("404 si no existe, es de otra marca o falta el vídeo", async () => {
    expect((await pedirPosterVersion("NOEXISTE")).status).toBe(404);
    expect((await pedirPosterVersion(versionCon("versiones/v2.mp4", { marca_id: otraMarca() }))).status).toBe(404);
    expect((await pedirPosterVersion(versionCon("versiones/v3.mp4", { escribir: false }))).status).toBe(404);
    expect(llamadas).toHaveLength(0);
  });
});

describe("GET /api/clips/:id/vistazo (D7: tira «primer vistazo» que deja la calidad junto al reel)", () => {
  const pedir = (id: string) => clipVistazo.GET(peticion("GET", `/api/clips/${id}/vistazo`, { cookie }), params({ id }));

  it("sirve el primer_vistazo.jpg de la carpeta del vídeo del clip", async () => {
    const id = clipCon("trabajos/t1/salida/reel.mp4");
    fs.writeFileSync(path.join(datos, "trabajos/t1/salida/primer_vistazo.jpg"), JPG);
    const r = await pedir(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await r.arrayBuffer())).toEqual(JPG);
  });

  it("404 si no hay tira, si el clip es de otra marca o si no existe", async () => {
    expect((await pedir(clipCon("trabajos/t2/salida/reel.mp4"))).status).toBe(404);
    const ajeno = clipCon("trabajos/t3/salida/reel.mp4", { marca_id: otraMarca() });
    fs.writeFileSync(path.join(datos, "trabajos/t3/salida/primer_vistazo.jpg"), JPG);
    expect((await pedir(ajeno)).status).toBe(404);
    expect((await pedir(nuevoId())).status).toBe(404);
  });
});
