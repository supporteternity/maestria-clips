// Diseño 2026-12-13 estilo-desde-enlace §2: POST /api/estilos/:id/muestra { clip_id } o { bruto_id } pone un vídeo tuyo
// como muestra del estilo (sin subir nada), con su transcripción; los primeros 15 s si es más largo. Y GET /api/estilos
// trae `origen` (enlace y listas de analisis.json).
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as muestra from "@/app/api/estilos/[id]/muestra/route";
import * as estilos from "@/app/api/estilos/route";
import { medirDuracion } from "@/lib/brutos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let largo: string; // 20 s
const T = "2026-12-01T00:00:00Z";
const PALABRAS = [
  { texto: "uno", inicio: 1, fin: 1.5 },
  { texto: "dos", inicio: 12, fin: 12.5 },
  { texto: "tres", inicio: 14.8, fin: 15.3 }, // cruza los 15 s
  { texto: "cuatro", inicio: 18, fin: 18.5 },
];

beforeAll(() => {
  largo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mclips-muestra-")), "largo.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=320x568:rate=15", "-f", "lavfi", "-i", "sine=frequency=330", "-t", "20", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", largo]);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function estilo(estado = "borrador", archivos: Record<string, string> = { "spec.json": "{}" }): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, "estilos", id), { recursive: true });
  for (const [n, c] of Object.entries(archivos)) fs.writeFileSync(path.join(datos, "estilos", id, n), c);
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, `E ${id}`, `estilos/${id}`, estado, T, T);
  return id;
}

function bruto(conTranscripcion = true): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, "brutos", id), { recursive: true });
  fs.copyFileSync(largo, path.join(datos, "brutos", id, "video.mp4"));
  let tr: string | null = null;
  if (conTranscripcion) {
    tr = `brutos/${id}/transcripcion.json`;
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ palabras: PALABRAS }));
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, `brutos/${id}/video.mp4`, tr, T, T);
  return id;
}

function clip(b: string, inicio: number, fin: number): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", String(inicio), "-i", largo, "-t", String(fin - inicio), "-c:v", "libx264", "-c:a", "aac", path.join(datos, "clips", `${id}.mp4`)]);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, b, inicio, fin, `clips/${id}.mp4`, T, T);
  return id;
}

const poner = (id: string, cuerpo: unknown) => muestra.POST(peticion("POST", `/api/estilos/${id}/muestra`, { cookie, cuerpo }), params({ id }));
const leer = (id: string, archivo: string) => path.join(datos, "estilos", id, archivo);

describe("POST /api/estilos/:id/muestra", () => {
  it("rechaza un clip que ya es la salida de una edición (saldría con doble subtítulo; prueba real del 20-dic)", async () => {
    const e = estilo();
    const b = bruto();
    const origen = clip(b, 0, 5);
    const editado = clip(b, 0, 5);
    db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, numero, estilo_id, carpeta, origen, clip_id, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 1, NULL, 'ediciones/x', 'estilo', ?, 'hecha', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, origen, editado, T, T);
    const r = await poner(e, { clip_id: editado });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("muestra_editada");
    expect(fs.existsSync(leer(e, "muestra.mp4"))).toBe(false);
    expect((await poner(e, { clip_id: origen })).status).toBe(200); // el clip recortado sí vale
  });

  it("rechaza un vídeo que no es tuyo (bruto de un enlace: puede ser de otro creador)", async () => {
    const e = estilo();
    const b = bruto();
    db.prepare("UPDATE bruto SET origen = 'url' WHERE id = ?").run(b);
    const r = await poner(e, { bruto_id: b });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("muestra_ajena");
    expect((await poner(e, { clip_id: clip(b, 11, 16) })).status).toBe(409);
  });

  it("con un clip: su vídeo y sus palabras con los tiempos del clip", async () => {
    const e = estilo();
    const c = clip(bruto(), 11, 16);
    const r = await poner(e, { clip_id: c });
    expect(r.status, await r.clone().text()).toBe(200);
    expect((await r.json()).estilo).toMatchObject({ id: e, estado: "borrador" });
    expect(await medirDuracion(leer(e, "muestra.mp4"))).toBeLessThanOrEqual(5.2);
    const tr = JSON.parse(fs.readFileSync(leer(e, "transcripcion.json"), "utf8"));
    expect(tr.palabras).toEqual([{ texto: "dos", inicio: 1, fin: 1.5 }, { texto: "tres", inicio: 3.8, fin: 4.3 }]);
  });

  it("con un bruto de 20 s: los primeros 15 s y solo las palabras que caben", async () => {
    const e = estilo();
    const r = await poner(e, { bruto_id: bruto() });
    expect(r.status, await r.clone().text()).toBe(200);
    const d = await medirDuracion(leer(e, "muestra.mp4"));
    expect(d).toBeGreaterThan(14);
    expect(d).toBeLessThanOrEqual(15.1);
    expect(JSON.parse(fs.readFileSync(leer(e, "transcripcion.json"), "utf8")).palabras.map((p: { texto: string }) => p.texto)).toEqual(["uno", "dos"]);
  });

  it("409 sin_transcripcion si el vídeo no está transcrito; no deja muestra", async () => {
    const e = estilo();
    const r = await poner(e, { bruto_id: bruto(false) });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_transcripcion");
    expect(fs.existsSync(leer(e, "muestra.mp4"))).toBe(false);
  });

  it("409 estilo_validado con un estilo ya validado", async () => {
    const r = await poner(estilo("validado"), { bruto_id: bruto() });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("estilo_validado");
  });

  it("400 sin clip_id ni bruto_id, o con los dos; 404 con un clip o estilo que no existe", async () => {
    const e = estilo();
    expect((await poner(e, {})).status).toBe(400);
    expect((await poner(e, { clip_id: "a", bruto_id: "b" })).status).toBe(400);
    expect((await poner(e, { clip_id: "NOEXISTE" })).status).toBe(404);
    expect((await poner("NOEXISTE", { bruto_id: bruto() })).status).toBe(404);
  });

  it("un estilo roto también admite muestra nueva", async () => {
    const e = estilo("roto");
    expect((await poner(e, { bruto_id: bruto() })).status).toBe(200);
  });
});

describe("GET /api/estilos con origen", () => {
  it("un estilo copiado de un enlace trae origen con sus listas; los demás, null", async () => {
    const analisis = {
      version: 1,
      url: "https://www.instagram.com/reel/ABC/",
      duracion_s: 10,
      copiado: [{ que: "Subtítulos", tiempo_s: 1 }],
      aproximado: [],
      no_copiado: [{ que: "Letra", por_que: "reelkit no", tiempo_s: null }],
    };
    const copiado = estilo("borrador", { "spec.json": "{}", "analisis.json": JSON.stringify(analisis) });
    const normal = estilo();
    const r = await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json();
    const por = (id: string) => r.estilos.find((x: { id: string }) => x.id === id);
    expect(por(copiado).origen).toEqual({ url: analisis.url, copiado: analisis.copiado, aproximado: [], no_copiado: analisis.no_copiado, reel_guardado: false });
    expect(por(normal).origen).toBeNull();
  });
});
