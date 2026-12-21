// Punta a punta (diseño 2026-12-13 estilo-desde-enlace, «terminado cuando»): pegar un enlace → confirmar el gasto →
// trabajo → estilo en borrador → elegir muestra → validar → editar un clip con ese estilo y el branding de la marca.
// ScrapeCreators y Claude simulados (MCLIPS_SIMULAR=1), descargar y transcribir falsos, reelkit real con un kit falso.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as previa from "@/app/api/estilos/enlace/vista-previa/route";
import * as enlace from "@/app/api/estilos/enlace/route";
import * as estilos from "@/app/api/estilos/route";
import * as muestra from "@/app/api/estilos/[id]/muestra/route";
import * as validar from "@/app/api/estilos/[id]/validar/route";
import * as branding from "@/app/api/marca/branding/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import * as ajustes from "@/app/api/estilos/[id]/ajustes/route";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 120_000 });

const RAIZ_REAL = path.resolve(__dirname, "../../..");
const KIT_FALSO = `
import os, shutil, sys
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 3.0]]
if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "init":
        os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
        open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
    elif a[0] == "render":
        os.makedirs("renders", exist_ok=True)
        shutil.copy("assets/talk_tight.mp4", "renders/" + a[1] + ".mp4")
        print("OK renders/" + a[1] + ".mp4")
`;
const MARCA = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };
const T = "2026-12-01T00:00:00Z";

let raiz: string;
let video: string;
let db: Database.Database;
let datos: string;
let cookie: string;

beforeAll(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-flujo-enlace-"));
  video = path.join(raiz, "video.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=320x568:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", video]);
  const motor = (nombre: string, cuerpo: string) => {
    fs.mkdirSync(path.join(raiz, "motores", nombre), { recursive: true });
    fs.writeFileSync(path.join(raiz, "motores", nombre, "ejecutar.py"), `import json, shutil, sys\nsys.path.insert(0, ${JSON.stringify(path.join(RAIZ_REAL, "motores"))})\nfrom comun import motor\ndef trabajo(ctx):\n${cuerpo}\nsys.exit(motor.ejecutar(${JSON.stringify(nombre)}, trabajo))\n`);
  };
  motor("descargar", `    d = ctx.salida / "video.mp4"\n    shutil.copyfile(${JSON.stringify(video)}, d)\n    ctx.anadir_archivo(d, "video")`);
  motor("transcribir", `    ctx.ruta_entrada("video")\n    d = ctx.salida / "transcripcion.json"\n    d.write_text(json.dumps({"palabras": [{"texto": "hola", "inicio": 0.5, "fin": 1.0}]}))\n    ctx.anadir_archivo(d, "json")`);
  fs.symlinkSync(path.join(RAIZ_REAL, "motores", "reelkit"), path.join(raiz, "motores", "reelkit"));
  fs.mkdirSync(path.join(raiz, "kit"));
  fs.writeFileSync(path.join(raiz, "kit", "reelkit.py"), KIT_FALSO);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_RAIZ = raiz;
  process.env.MCLIPS_REELKIT = path.join(raiz, "kit");
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});
afterEach(() => {
  delete process.env.MCLIPS_RAIZ;
  delete process.env.MCLIPS_REELKIT;
});

async function json(r: Response, estado: number) {
  expect(r.status, await r.clone().text()).toBe(estado);
  return r.json();
}

describe("Estilo desde un enlace, de punta a punta", () => {
  it("enlace → estilo copiado → muestra → validado → la edición lleva los colores de la marca", async () => {
    const ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };

    // 1. Pegar el enlace y ver el gasto; 2. confirmar.
    const v = await json(await previa.POST(peticion("POST", "/api/estilos/enlace/vista-previa", { cookie, cuerpo: { url: "https://www.instagram.com/reel/DLDXI0fylTC/", nombre: "Como el Reel" } })), 200);
    expect(v.coste_creditos).toBe(1);
    const { trabajo_id, estilo_id } = await json(await enlace.POST(peticion("POST", "/api/estilos/enlace", { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } })), 202);
    await colaDeLaApp(db).esperarVacia();
    expect(leerTrabajo(db, ids.marca_id, trabajo_id)?.estado).toBe("hecho");

    // 3. En la lista: borrador, sin muestra, con su origen (copiado y no copiado).
    let lista = (await json(await estilos.GET(peticion("GET", "/api/estilos", { cookie })), 200)).estilos;
    let e = lista.find((x: { id: string }) => x.id === estilo_id);
    expect(e).toMatchObject({ estado: "borrador", tiene_muestra: false, nombre: "Como el Reel" });
    expect(e.origen.url).toBe("https://www.instagram.com/reel/DLDXI0fylTC/");
    expect(e.origen.no_copiado.length).toBeGreaterThan(0);

    // 4. Un clip propio como muestra.
    const bruto = nuevoId(), clip = nuevoId();
    fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
    fs.copyFileSync(video, path.join(datos, "brutos", bruto, "video.mp4"));
    fs.writeFileSync(path.join(datos, "brutos", bruto, "transcripcion.json"), JSON.stringify({ palabras: [{ texto: "hola", inicio: 0.5, fin: 1 }, { texto: "mundo.", inicio: 2, fin: 2.5 }] }));
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, `brutos/${bruto}/video.mp4`, `brutos/${bruto}/transcripcion.json`, T, T);
    fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
    fs.copyFileSync(video, path.join(datos, "clips", `${clip}.mp4`));
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 6, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, `clips/${clip}.mp4`, T, T);
    await json(await muestra.POST(peticion("POST", `/api/estilos/${estilo_id}/muestra`, { cookie, cuerpo: { clip_id: clip } }), params({ id: estilo_id })), 200);

    // 5. Validar, como siempre.
    const val = await json(await validar.POST(peticion("POST", `/api/estilos/${estilo_id}/validar`, { cookie }), params({ id: estilo_id })), 202);
    await colaDeLaApp(db).esperarVacia();
    expect(leerTrabajo(db, ids.marca_id, val.trabajo_id)?.estado, JSON.stringify(leerTrabajo(db, ids.marca_id, val.trabajo_id)?.resultado)).toBe("hecho");
    lista = (await json(await estilos.GET(peticion("GET", "/api/estilos", { cookie })), 200)).estilos;
    e = lista.find((x: { id: string }) => x.id === estilo_id);
    expect(e.estado).toBe("validado");

    // 6. Branding de la marca y editar el clip con el estilo copiado. Nace «Idéntico al reel» (front fácil R4); con el
    // interruptor en «Con mi marca» mandan los colores y la letra de la marca.
    expect((await json(await ajustes.GET(peticion("GET", `/api/estilos/${estilo_id}/ajustes`, { cookie }), params({ id: estilo_id })), 200)).ajustes.modo).toBe("identico");
    await json(await ajustes.PUT(peticion("PUT", `/api/estilos/${estilo_id}/ajustes`, { cookie, cuerpo: { modo: "marca" } }), params({ id: estilo_id })), 200);
    await json(await branding.PUT(peticion("PUT", "/api/marca/branding", { cookie, cuerpo: { branding: { ...MARCA, letra: "Poppins" } } })), 200);
    const ed = await json(await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id, palabra: "GUIA" } }), params({ id: clip })), 202);
    await colaDeLaApp(db).esperarVacia();
    const t = leerTrabajo(db, ids.marca_id, ed.trabajo_id);
    expect(t?.estado, JSON.stringify(t?.resultado)).toBe("hecho");
    const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(ed.trabajo_id) as { entrada_json: string }).entrada_json);
    const spec = JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8"));
    expect(spec.cta.keyword).toBe("GUIA");
    const delEstilo = JSON.parse(fs.readFileSync(path.join(datos, "estilos", estilo_id, "spec.json"), "utf8"));
    // Los colores y la letra de la marca, no los del Reel; el acento del estilo queda aparte (diseño 2026-12-18 §2).
    expect(spec.brand).toEqual({ ...MARCA, font: "Poppins", estilo_accent: delEstilo.brand.accent });
    expect(delEstilo.brand.accent).not.toBe(MARCA.accent); // el estilo guarda su gramática y sus colores; la marca manda al editar
    expect(spec.captions).toEqual(delEstilo.captions);
  });
});
