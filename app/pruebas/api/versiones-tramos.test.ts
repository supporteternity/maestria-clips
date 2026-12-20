// V2-FR-061 (hallazgo 6 de la auditoría del 16-dic): POST /api/clips/:id/versiones manda al motor los tramos en los
// límites de frase de la transcripción del clip y, sin título, el gancho (la primera frase). En un clip editado por
// reelkit, en el reloj del reel y con el cierre desde el CTA.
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

// En el reloj del bruto: el clip va del 10 al 24. Frases (reloj del clip): 0–2 · 2,4–4 · 4,2–6 · 7–9 · 9,3–11 · 11,4–14
const PALABRAS = [
  ["Antes", 8, 9.5], ["Hoy", 10, 10.4], ["te", 10.5, 10.7], ["cuento", 10.8, 11.3], ["algo.", 11.4, 12],
  ["Es", 12.4, 12.7], ["muy", 12.8, 13.2], ["fácil.", 13.3, 14], ["Primero", 14.2, 14.8], ["mira", 14.9, 15.4], ["esto.", 15.5, 16],
  ["Luego", 17, 17.8], ["aquello.", 17.9, 19], ["Funciona", 19.3, 20], ["siempre.", 20.1, 21],
  ["Comenta", 21.4, 22], ["GUIA", 22.1, 22.6], ["ahora.", 22.7, 24], ["Fuera", 25, 26],
].map(([texto, inicio, fin]) => ({ texto: String(texto), inicio: Number(inicio), fin: Number(fin) }));

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-vtr-"));
  muestra = path.join(c, "muestra.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=160x288:rate=15", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", muestra]);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const marca = () => (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
const persona = () => (db.prepare("SELECT id FROM persona").get() as { id: string }).id;

function unClip(conTranscripcion: boolean): string {
  const bruto = nuevoId(), clip = nuevoId();
  let tr: string | null = null;
  if (conTranscripcion) {
    fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
    fs.writeFileSync(path.join(datos, "brutos", bruto, "transcripcion.json"), JSON.stringify({ texto: "…", palabras: PALABRAS }));
    tr = `brutos/${bruto}/transcripcion.json`;
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(bruto, marca(), persona(), `brutos/${bruto}/original.mp4`, tr, T, T);
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  fs.copyFileSync(muestra, path.join(datos, `clips/${clip}.mp4`));
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 24, ?, ?, ?)").run(clip, marca(), persona(), bruto, `clips/${clip}.mp4`, T, T);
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

describe("versiones · tramos de frase y gancho sin título", () => {
  it("clip recortado: tramos entre frases (reloj del clip), el cierre es la última frase y el gancho la primera", async () => {
    const o = await opcionesDelTrabajo(await pedir(unClip(true)));
    expect(o.titulo_texto).toBe("Hoy te cuento algo.");
    expect(o.tramos).toEqual([[0, 2.2], [2.2, 4.1], [4.1, 6.5], [6.5, 9.15], [9.15, 11.2], [11.2, 14]]);
    expect(o.idioma).toBeUndefined();
  });

  it("mejoras 19-dic: con menos de 3 tramos la respuesta avisa (pocos_tramos); con tramos, no", async () => {
    const r = await pedir(unClip(false));
    expect((await r.clone().json()).pocos_tramos).toBe(true);
    await opcionesDelTrabajo(r);
    const bien = await pedir(unClip(true));
    expect((await bien.clone().json()).pocos_tramos).toBeUndefined();
    await opcionesDelTrabajo(bien);
  });

  it("con título, el título manda y los tramos siguen saliendo", async () => {
    const o = await opcionesDelTrabajo(await pedir(unClip(true), { titulo: "Tres errores" }));
    expect(o.titulo_texto).toBe("Tres errores");
    expect(o.tramos).toHaveLength(6);
  });

  it("marca en inglés: idioma en", async () => {
    db.prepare("UPDATE marca SET idioma_textos = 'en'").run();
    expect((await opcionesDelTrabajo(await pedir(unClip(true)))).idioma).toBe("en");
  });

  it("clip editado por reelkit: reloj del reel (sin silencios, acelerado) y cierre desde el CTA del spec", async () => {
    const original = unClip(true);
    const editado = unClip(true); // su transcripción del bruto NO vale: el reel quitó silencios
    const t = nuevoId();
    const proyecto = path.join(datos, "trabajos", t, "salida", "proyecto");
    fs.mkdirSync(proyecto, { recursive: true });
    // reloj del clip: voz 0–6 y 7–14, a velocidad 2 → reel de 6,5 s
    fs.writeFileSync(path.join(proyecto, "segments.json"), JSON.stringify({ speed: 2, segments: [[0, 6], [7, 14]] }));
    const palabrasClip = PALABRAS.filter((p) => p.inicio >= 10 && p.fin <= 24).map((p) => ({ text: p.texto, start: p.inicio - 10, end: p.fin - 10 }));
    fs.writeFileSync(path.join(proyecto, "transcript.json"), JSON.stringify({ words: palabrasClip }));
    fs.writeFileSync(path.join(proyecto, "spec.json"), JSON.stringify({ cta: { t: 9.6, box_at: 9.8 } }));
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'hecho', ?, ?, ?, ?)").run(
      t, marca(), persona(), JSON.stringify({ dominio: { clip_id: original } }), JSON.stringify({ datos: { clip_id: editado } }), T, T,
    );
    const o = await opcionesDelTrabajo(await pedir(editado));
    // huecos del clip 2,2 4,1 6,5 9,15 11,2 → reel 1,1 2,05 3 (6,5 cae en el silencio: pegado a 3) 4,075 5,1; CTA 9,6 → 4,3
    expect(o.tramos.at(-1)).toEqual([4.075, 6.5]);
    expect(o.tramos[0][0]).toBe(0);
    expect(o.titulo_texto).toBe("Hoy te cuento algo.");
  });

  it("clip editado sin los archivos de su proyecto: nada de la transcripción del bruto (otro reloj)", async () => {
    const editado = unClip(true);
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'hecho', '{}', ?, ?, ?)").run(
      nuevoId(), marca(), persona(), JSON.stringify({ datos: { clip_id: editado } }), T, T,
    );
    expect(await opcionesDelTrabajo(await pedir(editado))).toEqual({});
  });
});
