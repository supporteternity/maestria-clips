// B2 · CLIP-17 (21-dic): «Desde un vídeo mío». POST /api/estilos/local encola `estilo_enlace` con bruto_id y el motor
// estilo_local (el de verdad) saca el estilo de un vídeo propio: sin ScrapeCreators, sin Claude y sin créditos.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as local from "@/app/api/estilos/local/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { leerTrabajo, colaDeLaApp } from "@/lib/trabajos";
import { origenDeEstilo } from "@/lib/estilo-enlace";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { fijarEspacioLibre } from "@/lib/sistema";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 120_000 });

const RAIZ_REAL = path.resolve(__dirname, "../../..");
let db: Database.Database;
let datos: string;
let cookie: string;
let raiz: string;
let video: string;
let llamadasIA: number;

beforeAll(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-local-"));
  fs.mkdirSync(path.join(raiz, "motores"));
  for (const m of ["estilo_local", "analisis_reel", "comun", "reelkit"]) fs.symlinkSync(path.join(RAIZ_REAL, "motores", m), path.join(raiz, "motores", m));
  video = path.join(raiz, "mio.mp4");
  // 4 s: 2 s de rojo y 2 s de azul (un corte seco a los 2 s).
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:size=360x640:rate=30:d=2", "-f", "lavfi", "-i", "color=c=blue:size=360x640:rate=30:d=2",
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1,noise=alls=3:allf=t[v]", "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", video]);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_RAIZ = raiz;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  llamadasIA = 0;
  fijarEjecutorIA(async () => {
    llamadasIA++;
    return { codigo: 1, salida: "no debería llamarse" };
  });
});
afterEach(() => {
  delete process.env.MCLIPS_RAIZ;
  fijarEspacioLibre(null);
  fijarEjecutorIA(null);
});

const ids = () => db.prepare("SELECT m.id marca, p.id persona FROM marca m, persona p LIMIT 1").get() as { marca: string; persona: string };

function bruto(id: string, origen = "archivo") {
  const { marca, persona } = ids();
  const rel = `brutos/${id}/original.mp4`;
  fs.mkdirSync(path.join(datos, "brutos", id), { recursive: true });
  fs.copyFileSync(video, path.join(datos, rel));
  const T = "2026-12-21T10:00:00.000Z";
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, nombre, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'mio.mp4', ?, ?)").run(id, marca, persona, origen, rel, T, T);
}

const pedir = (cuerpo: unknown) => local.POST(peticion("POST", "/api/estilos/local", { cookie, cuerpo }));

describe("POST /api/estilos/local", () => {
  it("crea el estilo en borrador desde un vídeo propio, con el ritmo y el color medidos, sin Claude ni créditos", async () => {
    bruto("B1");
    const r = await pedir({ bruto_id: "B1", nombre: "Mío" });
    expect(r.status, await r.clone().text()).toBe(202);
    const { trabajo_id, estilo_id } = (await r.json()) as { trabajo_id: string; estilo_id: string };
    await colaDeLaApp(db).esperarVacia();
    const t = leerTrabajo(db, ids().marca, trabajo_id)!;
    expect(t.estado, JSON.stringify(t.resultado)).toBe("hecho");
    const fila = db.prepare("SELECT nombre, estado, carpeta FROM estilo WHERE id = ?").get(estilo_id) as { nombre: string; estado: string; carpeta: string };
    expect(fila).toMatchObject({ nombre: "Mío", estado: "borrador" });
    const dir = path.join(datos, fila.carpeta);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
    expect(validarSpecCopiado(spec)).toMatchObject({ ok: true });
    expect(spec.ritmo).toMatchObject({ plano_medio_s: 2, tipos_corte: { duro: 1 } });
    expect(spec.look.video).toBeDefined();
    const analisis = JSON.parse(fs.readFileSync(path.join(dir, "analisis.json"), "utf8"));
    expect(analisis).toMatchObject({ version: 1, origen: "video_propio", bruto_id: "B1" });
    expect(analisis.ficha.cortes).toHaveLength(1);
    // Revisión final B2: la pantalla (GET /api/estilos → origen) enseña qué se copió aunque no haya enlace.
    const origen = origenDeEstilo(dir);
    expect(origen).toMatchObject({ url: null, reel_guardado: false });
    expect(origen!.copiado.length).toBeGreaterThan(0);
    expect(llamadasIA).toBe(0);
    expect(db.prepare("SELECT COUNT(*) n FROM credito_gasto").get()).toEqual({ n: 0 });
  });

  it("400 sin vídeo o sin nombre; 404 con un vídeo que no existe; 409 con un vídeo de un enlace o un nombre usado", async () => {
    bruto("B1");
    bruto("B2", "url");
    expect((await pedir({ nombre: "X" })).status).toBe(400);
    expect((await pedir({ bruto_id: "B1" })).status).toBe(400);
    expect((await pedir({ bruto_id: "NO", nombre: "X" })).status).toBe(404);
    const ajeno = await pedir({ bruto_id: "B2", nombre: "X" });
    expect(ajeno.status).toBe(409);
    expect(((await ajeno.json()) as { error: { codigo: string } }).error.codigo).toBe("video_ajeno");
    await pedir({ bruto_id: "B1", nombre: "Uno" });
    await colaDeLaApp(db).esperarVacia();
    expect((await pedir({ bruto_id: "B1", nombre: "uno" })).status).toBe(409);
  });

  it("regla 38 (trabajo pesado, como el enlace): con menos de 2 GB libres, 507 sin_espacio y sin trabajo", async () => {
    bruto("B1");
    fijarEspacioLibre(() => 2 * 1024 ** 3 - 1);
    const r = await pedir({ bruto_id: "B1", nombre: "Mío" });
    expect(r.status).toBe(507);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("sin_espacio");
    expect(db.prepare("SELECT COUNT(*) n FROM trabajo").get()).toEqual({ n: 0 });
  });

  it("413 video_largo con un vídeo de más de 3 min (el detector lee todos los fotogramas en memoria)", async () => {
    bruto("B1");
    db.prepare("UPDATE bruto SET duracion_s = 181 WHERE id = 'B1'").run();
    const r = await pedir({ bruto_id: "B1", nombre: "Mío" });
    expect(r.status).toBe(413);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("video_largo");
    db.prepare("UPDATE bruto SET duracion_s = 180 WHERE id = 'B1'").run();
    expect((await pedir({ bruto_id: "B1", nombre: "Mío" })).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
  });
});
