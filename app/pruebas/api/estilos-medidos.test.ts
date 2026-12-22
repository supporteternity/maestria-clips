// Fase 5 del plan v2 (V2-SC-005, Historia 6.1): los 5 estilos medidos vienen con la app (motores/reelkit/estilos/<slug>),
// aparecen solos y ya validados en el menú de estilos, en sus carpetas (Viral, Motion, Talking head), y el mismo bruto
// sale en 5 estilos × 5 versiones por las rutas de la app; un estilo roto a propósito no aparece en el menú.
// Simulación: motor reelkit real con un kit falso que guarda el spec que recibe (como editar-serie-efecto.test.ts) y el
// motor «versiones» sustituido por un doble que deja 5 vídeos sintéticos (el motor de verdad lo prueba en pytest
// motores/versiones/pruebas/test_cinco_estilos.py); «limpiar» es el real.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params, sembrarEstilosDeSerie } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import * as estilo from "@/app/api/estilos/[id]/route";
import * as carpetas from "@/app/api/estilos/carpetas/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import * as versiones from "@/app/api/clips/[id]/versiones/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { ESTILOS_DE_SERIE } from "@/lib/estilos";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { ejecutarMotor, type PedidoMotor } from "@/lib/motores";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

vi.mock("@/lib/motores", async (importOriginal) => {
  const o = await importOriginal<typeof import("@/lib/motores")>();
  return { ...o, ejecutarMotor: vi.fn(o.ejecutarMotor) };
});

vi.setConfig({ testTimeout: 240_000 });

const RAIZ_ESTILOS = path.resolve(__dirname, "../../../motores/reelkit/estilos");
/** Los 5 medidos, con la carpeta del menú del plan v2 (maqueta-v2: Viral, Motion y Talking head). */
const MEDIDOS: [string, string, string][] = [
  ["albert-explosivo", "Albert explosivo", "Viral"],
  ["animationviral", "Animationviral", "Viral"],
  ["viral2", "Viral2", "Viral"],
  ["minecraft", "Minecraft", "Motion"],
  ["edicion-claude-v2", "Edición Claude v2", "Talking head"],
];

// Kit falso: en «render» deja una copia del spec.json que recibe en la carpeta MCLIPS_ESPIA_SPECS.
const KIT_ESPIA = `
import os, shutil, sys, time
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 3.0]]
if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "init":
        os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
        open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
    elif a[0] == "render":
        shutil.copy("spec.json", os.path.join(os.environ["MCLIPS_ESPIA_SPECS"], str(time.time_ns()) + ".json"))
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
let espias: string;
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-medidos-"));
  video = path.join(c, "clip.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x288:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", video]);
  kit = path.join(c, "kit");
  fs.mkdirSync(kit);
  fs.writeFileSync(path.join(kit, "reelkit.py"), KIT_ESPIA);
  espias = path.join(c, "specs");
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  fs.rmSync(espias, { recursive: true, force: true });
  fs.mkdirSync(espias);
  process.env.MCLIPS_REELKIT = kit;
  process.env.MCLIPS_ESPIA_SPECS = espias;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  await sembrarEstilosDeSerie(db); // la app ya no los crea sola (dueño, 22-dic)
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => {
  delete process.env.MCLIPS_REELKIT;
  delete process.env.MCLIPS_ESPIA_SPECS;
});

type Estilo = { id: string; nombre: string; estado: string; motor: string };
const listar = async () => { const j = await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json(); if (!j.estilos) throw new Error(JSON.stringify(j)); return j.estilos as Estilo[]; };
type Nodo = { ruta: string; estilos: { nombre: string }[]; subcarpetas: Nodo[] };
const menu = async () => (await (await carpetas.GET(peticion("GET", "/api/estilos/carpetas", { cookie }))).json()) as { carpetas: Nodo[]; rotos: { nombre: string }[] };
const nombresEn = (nodos: Nodo[], ruta: string) => nodos.find((n) => n.ruta === ruta)?.estilos.map((e) => e.nombre) ?? [];

describe("los 5 estilos medidos (sembrados: desde el 22-dic la app no los crea sola)", () => {
  it("cada uno tiene su spec en motores/reelkit/estilos y vale como estilo de reelkit (validarSpecCopiado)", () => {
    for (const [slug] of MEDIDOS) {
      const spec = JSON.parse(fs.readFileSync(path.join(RAIZ_ESTILOS, slug, "spec.json"), "utf8"));
      const v = validarSpecCopiado(spec);
      expect(v.ok, `${slug}: ${JSON.stringify(v)}`).toBe(true);
    }
    expect(ESTILOS_DE_SERIE.map((e) => e.slug)).toEqual(expect.arrayContaining(MEDIDOS.map(([slug]) => slug)));
  });

  it("sembrados una vez, validados y con su spec; salen en el menú en Viral, Motion y Talking head", async () => {
    const lista = await listar();
    for (const [slug, nombre] of MEDIDOS) {
      const e = lista.find((x) => x.nombre === nombre);
      expect(e, nombre).toMatchObject({ estado: "validado", motor: "reelkit" });
      const fila = db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(e!.id) as { carpeta: string };
      expect(fs.readFileSync(path.join(datos, fila.carpeta, "spec.json"), "utf8")).toBe(fs.readFileSync(path.join(RAIZ_ESTILOS, slug, "spec.json"), "utf8"));
    }
    expect(await listar()).toHaveLength(lista.length);
    const { carpetas: arbol, rotos } = await menu();
    expect(rotos).toEqual([]);
    expect(nombresEn(arbol, "Viral")).toEqual(expect.arrayContaining(["Albert explosivo", "Animationviral", "Viral2"]));
    expect(nombresEn(arbol, "Motion")).toEqual(["Minecraft"]);
    expect(nombresEn(arbol, "Talking head")).toEqual(["Edición Claude v2"]);
  });

  it("el menú (GET /api/estilos/carpetas) los trae sin abrir antes la lista de estilos", async () => {
    const { carpetas: arbol } = await menu();
    expect(nombresEn(arbol, "Motion")).toEqual(["Minecraft"]);
    expect(nombresEn(arbol, "Talking head")).toEqual(["Edición Claude v2"]);
  });

  it("si la persona borra uno, no vuelve (los demás siguen)", async () => {
    const albert = (await listar()).find((e) => e.nombre === "Albert explosivo")!;
    expect((await estilo.DELETE(peticion("DELETE", `/api/estilos/${albert.id}`, { cookie }), params({ id: albert.id }))).status).toBe(200);
    await sembrarEstilosDeSerie(db);
    const nombres = (await listar()).map((e) => e.nombre);
    expect(nombres).not.toContain("Albert explosivo");
    expect(nombres).toEqual(expect.arrayContaining(["Animationviral", "Viral2", "Minecraft", "Edición Claude v2"]));
  });
});

/** Un clip de 0 a 4 s de un bruto transcrito. */
function clipDeUnBruto(): string {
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

/** Doble del motor versiones: 5 vídeos sintéticos de 1 s con huellas distintas en la carpeta del trabajo. */
function versionesFalsas() {
  const original = vi.mocked(ejecutarMotor).getMockImplementation()!;
  vi.mocked(ejecutarMotor).mockImplementation(async (p: PedidoMotor) => {
    if (p.motor !== "versiones") return original(p);
    const carpeta = path.join(datos, "trabajos", p.trabajo_id);
    fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
    const formatos = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];
    const vs = formatos.map((formato, i) => {
      const archivo = `salida/version_${i + 1}.mp4`;
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=c=0x${String(i + 1).repeat(6)}:s=64x112:r=10`, "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", path.join(carpeta, archivo)]);
      return { numero: i + 1, formato, archivo, huella_dhash: [`${p.trabajo_id.slice(-8)}${String(i).padStart(8, "0")}`], gancho: `gancho ${i + 1}` };
    });
    return { estado: "ok", archivos: [], datos: { versiones: vs }, avisos: [], tiempos_s: {}, carpeta };
  });
  return () => vi.mocked(ejecutarMotor).mockImplementation(original);
}

describe("Historia 6.1 · el mismo bruto en 5 estilos × 5 versiones; un estilo roto no aparece", () => {
  it("cada estilo medido edita el mismo clip con su propio aspecto y cada edición da 5 versiones (25 en total)", async () => {
    const lista = await listar();
    // Un estilo roto a propósito: validado, pero su spec no es JSON. No sale en el menú (sí en `rotos`).
    const roto = nuevoId();
    fs.mkdirSync(path.join(datos, "estilos", roto), { recursive: true });
    fs.writeFileSync(path.join(datos, "estilos", roto, "spec.json"), "{ esto no es json");
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en, carpeta_menu) VALUES (?, ?, ?, 'Roto a propósito', ?, 'reelkit', 'validado', ?, ?, ?, 'Viral')").run(
      roto, ids.marca_id, ids.persona_id, `estilos/${roto}`, T, T, T,
    );
    const m = await menu();
    expect(JSON.stringify(m.carpetas)).not.toContain("Roto a propósito");
    expect(m.rotos.map((r) => r.nombre)).toEqual(["Roto a propósito"]);
    for (const [, nombre] of MEDIDOS) expect(JSON.stringify(m.carpetas), nombre).toContain(nombre);

    const clip = clipDeUnBruto();
    const restaurar = versionesFalsas();
    try {
      const editados: { estilo_id: string; clip: string }[] = [];
      for (const [slug, nombre] of MEDIDOS) {
        const e = lista.find((x) => x.nombre === nombre)!;
        const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: e.id, palabra: "GUIA" } }), params({ id: clip }));
        expect(r.status, `${slug}: ${await r.clone().text()}`).toBe(202);
        const { trabajo_id } = await r.json();
        await colaDeLaApp(db).esperarVacia();
        const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
        expect(t.estado, `${slug}: ${t.resultado_json}`).toBe("hecho");
        editados.push({ estilo_id: e.id, clip: (JSON.parse(t.resultado_json).datos as { clip_id: string }).clip_id });
      }
      // El kit recibió 5 specs, uno por estilo, con la letra y el acento de cada uno y la palabra de la persona.
      const recibidos = fs.readdirSync(espias).sort().map((f) => JSON.parse(fs.readFileSync(path.join(espias, f), "utf8")) as { brand: { accent: string }; look: { font: string }; cta: { keyword: string } });
      expect(recibidos).toHaveLength(5);
      MEDIDOS.forEach(([slug], i) => {
        const propio = JSON.parse(fs.readFileSync(path.join(RAIZ_ESTILOS, slug, "spec.json"), "utf8"));
        expect(recibidos[i].brand.accent, slug).toBe(propio.brand.accent);
        expect(recibidos[i].look, slug).toEqual(propio.look);
        expect(recibidos[i].cta.keyword).toBe("GUIA");
      });
      expect(new Set(editados.map((x) => x.clip)).size).toBe(5);

      for (const ed of editados) {
        const r = await versiones.POST(peticion("POST", `/api/clips/${ed.clip}/versiones`, { cookie, cuerpo: {} }), params({ id: ed.clip }));
        expect(r.status, await r.clone().text()).toBe(202);
        await colaDeLaApp(db).esperarVacia();
      }
    } finally {
      restaurar();
    }
    const filas = db.prepare("SELECT clip_id, estilo_id, huella_dhash, ruta FROM version WHERE marca_id = ? AND eliminado_en IS NULL").all(ids.marca_id) as { clip_id: string; estilo_id: string; huella_dhash: string; ruta: string }[];
    expect(filas).toHaveLength(25);
    expect(new Set(filas.map((f) => f.huella_dhash)).size).toBe(25);
    const porEstilo = new Map<string, number>();
    for (const f of filas) porEstilo.set(f.estilo_id, (porEstilo.get(f.estilo_id) ?? 0) + 1);
    expect([...porEstilo.values()]).toEqual([5, 5, 5, 5, 5]);
    for (const f of filas) expect(fs.existsSync(path.join(datos, f.ruta)), f.ruta).toBe(true);
  });
});
