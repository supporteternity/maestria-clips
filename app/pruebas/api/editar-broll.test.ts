// Diseño 2026-12-14 broll §2: con un estilo que trae `broll`, al editar cada clip Claude elige los planos y la app los
// resuelve (stock de Pexels —en simulación, grabadas y un vídeo de prueba—, o un tramo de otro bruto de la persona), los
// deja en vertical en <carpeta del spec>/broll/ y escribe broll_clip. Si no hay nada que valga, el reel sale sin B-roll.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { fijarEjecutorIA } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { nuevoId } from "@/lib/ulid";
import { fijarEspacioLibre } from "@/lib/sistema";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let llamadas: string[][];
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  llamadas = [];
});
afterEach(() => {
  fijarEjecutorIA(null);
  fijarEspacioLibre(null);
});

function claude(respuesta: unknown) {
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    llamadas.push(args);
    return { codigo: 0, salida: JSON.stringify(respuesta) };
  };
  fijarEjecutorIA(ejecutor);
}

function bruto(conVideo: boolean, origen = "archivo"): string {
  const id = nuevoId();
  const dir = path.join(datos, "brutos", id);
  fs.mkdirSync(dir, { recursive: true });
  const tr = `brutos/${id}/transcripcion.json`;
  const palabras = ["Mira", "esta", "ciudad", "de", "noche", "y", "piensa", "en", "grande", "hoy"].map((texto, i) => ({ texto, inicio: 10.2 + i * 0.6, fin: 10.6 + i * 0.6 }));
  fs.writeFileSync(path.join(datos, tr), JSON.stringify({ palabras }));
  let ruta: string | null = null;
  if (conVideo) {
    ruta = `brutos/${id}/original.mp4`;
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=640x360:duration=8:rate=25", "-pix_fmt", "yuv420p", path.join(datos, ruta)]);
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, duracion_s, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 8, ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, origen, ruta, tr, T, T);
  return id;
}

function preparar(broll: unknown): { clip: string; estilo: string; otro: string } {
  const b = bruto(false);
  const otro = bruto(true);
  const clip = nuevoId(), estilo = nuevoId();
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, 'clips/x.mp4', ?, ?)").run(clip, ids.marca_id, ids.persona_id, b, T, T);
  fs.mkdirSync(path.join(datos, "estilos", estilo), { recursive: true });
  fs.writeFileSync(path.join(datos, "estilos", estilo, "spec.json"), JSON.stringify({ cta: { keyword: "GUIA", label: "Comenta:" }, broll }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en) VALUES (?, ?, ?, 'Copiado', ?, 'reelkit', 'validado', ?, ?, ?)").run(estilo, ids.marca_id, ids.persona_id, `estilos/${estilo}`, T, T, T);
  return { clip, estilo, otro };
}

async function specDeLaEdicion(clip: string, estilo: string): Promise<{ spec: Record<string, any>; dir: string }> {
  const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: estilo } }), params({ id: clip }));
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
  return { spec: JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8")), dir: path.dirname(entrada.entradas.spec) };
}

const vertical = (archivo: string) =>
  execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", archivo]).toString().trim();

describe("editar con un estilo que trae B-roll", () => {
  it("resuelve stock (Pexels simulado) y un tramo de otro bruto, en vertical, y escribe broll_clip", async () => {
    const { clip, estilo, otro } = preparar({ cada_s: 3, fuentes: ["stock", "bruto"] });
    claude({ broll: [{ t: 1.5, dur: 1.5, fuente: "stock", buscar: "city night" }, { t: 4, dur: 1.2, fuente: "bruto", bruto_id: otro, desde: 2 }] });
    const { spec, dir } = await specDeLaEdicion(clip, estilo);
    expect(spec.broll_clip).toEqual([
      { t: 1.5, dur: 1.5, archivo: "assets/broll/broll_0.mp4", mov: "in", origen: path.join(dir, "broll", "broll_0.mp4") },
      { t: 4, dur: 1.2, archivo: "assets/broll/broll_1.mp4", mov: "out", origen: path.join(dir, "broll", "broll_1.mp4") },
    ]);
    for (const n of [0, 1]) expect(vertical(path.join(dir, "broll", `broll_${n}.mp4`))).toBe("1080,1920");
    const prompt = llamadas[0][llamadas[0].indexOf("-p") + 1];
    expect(prompt).toContain(otro);
  }, 120_000);

  it("derechos: un bruto bajado de un enlace (url o youtube) nunca es candidato de B-roll", async () => {
    const { clip, estilo } = preparar({ cada_s: 3, fuentes: ["bruto"] });
    const ajeno = bruto(true, "url");
    const yt = bruto(true, "youtube");
    claude({ broll: [{ t: 1, dur: 1.2, fuente: "bruto", bruto_id: ajeno, desde: 2 }, { t: 4, dur: 1.2, fuente: "bruto", bruto_id: yt, desde: 2 }] });
    const { spec } = await specDeLaEdicion(clip, estilo);
    expect(spec.broll_clip).toBeUndefined();
    const prompt = llamadas.length ? llamadas[0][llamadas[0].indexOf("-p") + 1] : "";
    expect(prompt).not.toContain(ajeno);
    expect(prompt).not.toContain(yt);
  }, 60_000);

  it("sin nada que valga, el reel sale sin B-roll", async () => {
    const { clip, estilo } = preparar({ cada_s: 3, fuentes: ["stock"] });
    claude({ broll: [{ t: 1, dur: 1, fuente: "tiktok" }] });
    const { spec } = await specDeLaEdicion(clip, estilo);
    expect(spec.broll_clip).toBeUndefined();
  }, 60_000);
});

describe("B-roll con capturas de páginas oficiales del clip (FR-043)", () => {
  function captura(clip: string, pid: string): void {
    const dir = path.join(datos, "paginas", clip);
    fs.mkdirSync(dir, { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=1920x1080:duration=1", "-frames:v", "1", path.join(dir, `${pid}.jpg`)]);
    fs.writeFileSync(path.join(dir, "paginas.json"), JSON.stringify({ paginas: [{ id: pid, nombre: "Supabase", url: "https://supabase.com", frase: "la base de datos", captura: true, contradice: false, explicacion: null }], buscado_en: T }));
  }

  it("la captura sale como imagen vertical 1080×1920 y Claude ve lo que dice de cada página", async () => {
    const { clip, estilo } = preparar({ cada_s: 3, fuentes: ["captura"] });
    captura(clip, "p1");
    claude({ broll: [{ t: 2, dur: 2, fuente: "captura", captura: "p1" }] });
    const { spec, dir } = await specDeLaEdicion(clip, estilo);
    expect(spec.broll_clip).toEqual([{ t: 2, dur: 2, archivo: "assets/broll/broll_0.jpg", mov: "in", origen: path.join(dir, "broll", "broll_0.jpg") }]);
    expect(vertical(path.join(dir, "broll", "broll_0.jpg"))).toBe("1080,1920");
    const prompt = llamadas[0][llamadas[0].indexOf("-p") + 1];
    expect(prompt).toContain("p1 · Supabase: «la base de datos»");
  }, 120_000);

  it("si el estilo solo usa capturas y el clip no tiene ninguna, no llama a Claude y sale sin B-roll", async () => {
    const { clip, estilo } = preparar({ cada_s: 3, fuentes: ["captura"] });
    claude({ broll: [{ t: 2, dur: 2, fuente: "captura", captura: "p1" }] });
    const { spec } = await specDeLaEdicion(clip, estilo);
    expect(spec.broll_clip).toBeUndefined();
    expect(llamadas.filter((a) => (a[a.indexOf("-p") + 1] ?? "").includes("B-roll"))).toHaveLength(0);
  }, 60_000);

  it("una edición que parte de otra vuelve a pasar sus capturas (.jpg)", async () => {
    const { planificarBroll } = await import("@/lib/broll");
    const dir = path.join(datos, "ediciones", "E1", "broll");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "broll_0.jpg"), "x");
    const nueva = path.join(datos, "ediciones", "E2");
    fs.mkdirSync(nueva, { recursive: true });
    const spec = path.join(nueva, "spec.json");
    fs.writeFileSync(spec, JSON.stringify({ broll: { cada_s: 3, fuentes: ["captura"] }, broll_clip: [{ t: 2, dur: 2, archivo: "assets/broll/broll_0.jpg", mov: "in", origen: path.join(dir, "broll_0.jpg") }] }));
    const r = await planificarBroll(db, ids, spec, undefined, null);
    expect(r.entradas).toEqual({ broll_0: path.join(dir, "broll_0.jpg") });
  });
});

describe("una edición que parte de otra con B-roll (chat de Versiones)", () => {
  it("vuelve a pasar al motor los archivos de sus planos (sin volver a pedirlos a Claude)", async () => {
    const { planificarBroll } = await import("@/lib/broll");
    const dir = path.join(datos, "ediciones", "E1");
    fs.mkdirSync(path.join(dir, "broll"), { recursive: true });
    fs.writeFileSync(path.join(dir, "broll", "broll_0.mp4"), "x");
    const nueva = path.join(datos, "ediciones", "E2");
    fs.mkdirSync(nueva, { recursive: true });
    const spec = path.join(nueva, "spec.json");
    const plano = { t: 2, dur: 1.5, archivo: "assets/broll/broll_0.mp4", mov: "in", origen: path.join(dir, "broll", "broll_0.mp4") };
    fs.writeFileSync(spec, JSON.stringify({ broll: { cada_s: 3, fuentes: ["stock"] }, broll_clip: [plano, { ...plano, archivo: "assets/broll/broll_1.mp4", origen: "/etc/passwd" }] }));
    claude({ broll: [] });
    const r = await planificarBroll(db, ids, spec, path.join(nueva, "no-hace-falta.json"), null);
    expect(r.entradas).toEqual({ broll_0: path.join(dir, "broll", "broll_0.mp4") });
    expect(llamadas).toHaveLength(0);
  });
});

describe("planos añadidos en el chat (23-dic)", () => {
  function edicion(spec: Record<string, unknown>) {
    const dir = path.join(datos, "ediciones", nuevoId());
    fs.mkdirSync(dir, { recursive: true });
    const rutaSpec = path.join(dir, "spec.json"), transcripcion = path.join(dir, "transcripcion.json");
    fs.writeFileSync(rutaSpec, JSON.stringify(spec));
    fs.writeFileSync(transcripcion, JSON.stringify({ palabras: Array.from({ length: 20 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 0.6 })) }));
    return { dir, rutaSpec, transcripcion, leer: () => JSON.parse(fs.readFileSync(rutaSpec, "utf8")) };
  }
  const nuevo = (b: string, resto = {}) => ({ t: 6, dur: 1.5, archivo: "assets/broll/broll_0.mp4", mov: "in", bruto_id: b, desde: 1, ...resto });

  it("si los del estilo aún no se habían elegido, se eligen ahora alrededor del añadido y sin repetir su archivo", async () => {
    const { planificarBroll } = await import("@/lib/broll");
    const propio = bruto(true);
    const e = edicion({ broll: { cada_s: 5, fuentes: ["bruto"] }, broll_clip: [nuevo(propio, { antes_del_estilo: true })] });
    claude({ broll: [{ t: 7, dur: 1, fuente: "bruto", bruto_id: propio, desde: 2 }, { t: 12, dur: 1, fuente: "bruto", bruto_id: propio, desde: 3 }] });
    const r = await planificarBroll(db, ids, e.rutaSpec, e.transcripcion, null);
    expect(Object.keys(r.entradas).sort()).toEqual(["broll_0", "broll_1"]);
    expect(e.leer().broll_clip.map((p: Record<string, unknown>) => [p.t, p.archivo, p.antes_del_estilo])).toEqual([[6, "assets/broll/broll_0.mp4", undefined], [12, "assets/broll/broll_1.mp4", undefined]]);
  }, 60_000);

  it("si no se pueden elegir los del estilo, el añadido sale igual y se vuelve a intentar en la siguiente edición", async () => {
    const { planificarBroll } = await import("@/lib/broll");
    const e = edicion({ broll: { cada_s: 5, fuentes: ["bruto"] }, broll_clip: [nuevo(bruto(true), { antes_del_estilo: true })] });
    claude({ broll: [] });
    const r = await planificarBroll(db, ids, e.rutaSpec, e.transcripcion, null);
    expect(Object.keys(r.entradas)).toEqual(["broll_0"]);
    expect(r.aviso).toContain("B-roll");
    expect(e.leer().broll_clip[0]).toMatchObject({ antes_del_estilo: true, origen: path.join(e.dir, "broll", "broll_0.mp4") });
  }, 60_000);

  it("al cortar se vuelve a comprobar: ni un bruto que ya no es propio ni un stock fuera de la caché", async () => {
    const { planificarBroll } = await import("@/lib/broll");
    const ajeno = bruto(true, "url");
    for (const p of [nuevo(ajeno), { ...nuevo(""), bruto_id: undefined, stock: "pexels:5" }, { ...nuevo(""), bruto_id: undefined, stock: "../../etc/passwd" }]) {
      const r = await planificarBroll(db, ids, edicion({ broll_clip: [p] }).rutaSpec, undefined, null);
      expect(r.entradas).toEqual({});
      expect(r.aviso).toContain("No se pudo cortar");
    }
  }, 60_000);
});

describe("editar sin espacio en el disco (regla 38)", () => {
  it("507 sin_espacio y no deja una carpeta suelta en ediciones/", async () => {
    const { clip, estilo } = preparar({ cada_s: 3, fuentes: ["stock"] });
    fijarEspacioLibre(() => 1024 ** 3);
    const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: estilo } }), params({ id: clip }));
    expect(r.status).toBe(507);
    const dir = path.join(datos, "ediciones");
    expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toEqual([]);
  });
});
