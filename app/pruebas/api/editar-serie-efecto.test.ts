// P6 (regla 48): editar con el estilo de serie «Maestria (de serie)» y `palabra`. Se espía lo que de verdad recibe el kit
// de reelkit: un reelkit.py falso copia el spec.json con el que lo llama el motor a un archivo espía antes de «renderizar».
// Motor Python real (sin HyperFrames) y ffmpeg sobre un vídeo sintético de 4 s.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params, sembrarEstilosDeSerie } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { NOMBRE_DE_SERIE } from "@/lib/estilos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 60_000 });

// Kit falso: en «render» copia el spec.json que le deja el motor (cwd = proyecto) al archivo de MCLIPS_ESPIA_SPEC.
const KIT_ESPIA = `
import os, shutil, sys
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 3.0]]
if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "init":
        os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
        open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
    elif a[0] == "render":
        shutil.copy("spec.json", os.environ["MCLIPS_ESPIA_SPEC"])
        os.makedirs("renders", exist_ok=True)
        shutil.copy("assets/talk_tight.mp4", "renders/" + a[1] + ".mp4")
        print("OK renders/" + a[1] + ".mp4")
`;

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let video: string;
let kit: string;
let espia: string;
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-serie-"));
  video = path.join(c, "clip.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x180:r=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", video]);
  kit = path.join(c, "kit");
  fs.mkdirSync(kit);
  fs.writeFileSync(path.join(kit, "reelkit.py"), KIT_ESPIA);
  espia = path.join(c, "spec-recibido.json");
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_REELKIT = kit;
  process.env.MCLIPS_ESPIA_SPEC = espia;
  fs.rmSync(espia, { force: true });
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  await sembrarEstilosDeSerie(db); // la app ya no los crea sola (dueño, 22-dic)
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => {
  delete process.env.MCLIPS_REELKIT;
  delete process.env.MCLIPS_ESPIA_SPEC;
});

/** Clip de 0 a 4 s con su vídeo y un bruto transcrito. */
function clipTranscrito(): string {
  const bruto = nuevoId(), clip = nuevoId();
  const tr = `brutos/${bruto}/transcripcion.json`;
  fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
  fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: [{ texto: "hola", inicio: 0.5, fin: 1.0 }, { texto: "mundo.", inicio: 1.5, fin: 2.0 }] }));
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, `brutos/${bruto}/original.mp4`, tr, T, T);
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  fs.copyFileSync(video, path.join(datos, "clips", `${clip}.mp4`));
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 4, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, `clips/${clip}.mp4`, T, T);
  return clip;
}

describe("P6 · regla 48: editar con el estilo de serie y `palabra`", () => {
  it("el trabajo lleva el estilo de serie y el kit recibe un spec con la palabra en el cierre (no el relleno)", async () => {
    const serie = ((await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos as { id: string; nombre: string; estado: string }[]).find((e) => e.nombre === NOMBRE_DE_SERIE);
    expect(serie).toMatchObject({ estado: "validado" });
    const clip = clipTranscrito();

    const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: serie!.id, palabra: " GUIA " } }), params({ id: clip }));
    expect(r.status, await r.clone().text()).toBe(202);
    const { trabajo_id } = await r.json();

    // Lo encolado: tipo reelkit, el estilo de serie en el dominio y un spec con la palabra entre las entradas del motor.
    const t0 = db.prepare("SELECT tipo, entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { tipo: string; entrada_json: string };
    expect(t0.tipo).toBe("reelkit");
    const entrada = JSON.parse(t0.entrada_json) as { entradas: Record<string, string>; dominio: Record<string, string> };
    expect(entrada.dominio).toMatchObject({ clip_id: clip, estilo_id: serie!.id });
    expect(JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8")).cta.keyword).toBe("GUIA");

    await colaDeLaApp(db).esperarVacia();
    const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
    expect(t.estado, t.resultado_json).toBe("hecho");

    // Lo que recibió el kit al renderizar: la palabra en cta.keyword y ningún «PALABRA» en el spec (salvo la nota de texto `_nota`).
    const { _nota, ...recibido } = JSON.parse(fs.readFileSync(espia, "utf8")) as Record<string, unknown> & { cta: { keyword: string } };
    void _nota;
    expect(recibido.cta.keyword).toBe("GUIA");
    expect(JSON.stringify(recibido)).not.toContain("PALABRA");
  });
});
