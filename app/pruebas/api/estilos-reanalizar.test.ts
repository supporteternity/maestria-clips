// POST /api/estilos/:id/reanalizar (Fase 7, réplica fiel): vuelve a analizar un estilo copiado de un reel desde el reel
// guardado (referencia/reel.mp4), sin ScrapeCreators ni descarga: 0 créditos. Motores falsos (transcribir y reelkit) y
// Claude falso, como en competencia-clonar-analisis.test.ts.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as reanalizar from "@/app/api/estilos/[id]/reanalizar/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { origenDeEstilo } from "@/lib/estilo-enlace";
import { crearClienteScrapeCreators } from "@/integraciones/scrapecreators/cliente";
import { nuevoId } from "@/lib/ulid";
import { llamadasClaudeHoy } from "@/lib/ganchos-aprenden";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

vi.mock("@/integraciones/scrapecreators/cliente", async (original) => {
  const m = await original<typeof import("@/integraciones/scrapecreators/cliente")>();
  return { ...m, crearClienteScrapeCreators: vi.fn(m.crearClienteScrapeCreators) };
});

vi.setConfig({ testTimeout: 90_000 });

const RAIZ_REAL = path.resolve(__dirname, "../../..");
const SERIE = JSON.parse(fs.readFileSync(path.join(RAIZ_REAL, "motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const NUEVO = { accent: "#FFD400", good: "#16A34A", bad: "#E5322D", ink: "#111111" };
const ANALISIS = { copiado: [{ que: "Subtítulos de 2 palabras", tiempo_s: 0.2 }], aproximado: [], no_copiado: [] };
const URL_IG = "https://www.instagram.com/reel/DLDXI0fylTC/";
const T = "2026-12-01T00:00:00Z";

let db: Database.Database;
let datos: string;
let raiz: string;
let video: string;
let cookie: string;
let llamadas: number;

function motorFalso(nombre: string, cuerpo: string) {
  fs.mkdirSync(path.join(raiz, "motores", nombre), { recursive: true });
  fs.writeFileSync(
    path.join(raiz, "motores", nombre, "ejecutar.py"),
    `import json, shutil, sys\nsys.path.insert(0, ${JSON.stringify(path.join(RAIZ_REAL, "motores"))})\nfrom comun import motor\ndef trabajo(ctx):\n${cuerpo}\nsys.exit(motor.ejecutar(${JSON.stringify(nombre)}, trabajo))\n`,
  );
}

beforeAll(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-reanalizar-"));
  video = path.join(raiz, "reel.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:size=360x640:rate=15:d=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", video]);
  motorFalso("transcribir", `    ctx.ruta_entrada("video")\n    d = ctx.salida / "transcripcion.json"\n    d.write_text(json.dumps({"palabras": [{"texto": "hola", "inicio": 0.2, "fin": 0.6}]}))\n    ctx.anadir_archivo(d, "json")`);
  motorFalso("reelkit", `    d = ctx.salida / "video.mp4"\n    shutil.copyfile(${JSON.stringify(video)}, d)\n    ctx.anadir_archivo(d, "video")`);
  for (const sub of ["kit", "estilos"]) fs.symlinkSync(path.join(RAIZ_REAL, "motores", "reelkit", sub), path.join(raiz, "motores", "reelkit", sub));
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_RAIZ = raiz;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  llamadas = 0;
  vi.mocked(crearClienteScrapeCreators).mockClear();
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    llamadas++;
    const r = JSON.stringify({ spec: { ...SERIE, brand: NUEVO }, analisis: ANALISIS });
    return { codigo: 0, salida: r, stdout: r };
  };
  fijarEjecutorIA(ejecutor);
});
afterEach(() => {
  delete process.env.MCLIPS_RAIZ;
  fijarEjecutorIA(null);
});

const ids = () => ({ marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id });

/** Un estilo copiado de un reel: analisis.json con el enlace, spec viejo y, si `reel`, el reel guardado. */
function estiloCopiado(o: { reel?: boolean; muestra?: boolean; enlace?: boolean; spec?: Record<string, unknown>; analisis?: Record<string, unknown>; video_competencia_id?: string } = {}): { id: string; dir: string } {
  const id = nuevoId();
  const dir = path.join(datos, "estilos", id);
  fs.mkdirSync(path.join(dir, "referencia"), { recursive: true });
  fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify({ ...SERIE, brand: { ...NUEVO, accent: "#000000" }, modo: "marca", ...o.spec }));
  if (o.enlace !== false) fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, url: URL_IG, copiado: [], aproximado: [], no_copiado: [], ...o.analisis }));
  if (o.reel !== false) fs.copyFileSync(video, path.join(dir, "referencia", "reel.mp4"));
  if (o.muestra) {
    fs.copyFileSync(video, path.join(dir, "muestra.mp4"));
    fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras: [{ texto: "hola", inicio: 0.5, fin: 1 }] }));
  }
  const { marca_id, persona_id } = ids();
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, cancion_original, video_competencia_id) VALUES (?, ?, ?, 'Copiado', ?, 'reelkit', 'borrador', ?, ?, 'Canción X', ?)").run(id, marca_id, persona_id, `estilos/${id}`, T, T, o.video_competencia_id ?? null);
  return { id, dir };
}

const pedir = (id: string) => reanalizar.POST(peticion("POST", `/api/estilos/${id}/reanalizar`, { cookie }), params({ id }));
const trabajos = () => (db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n;
const contadas = (servicio: string) => (db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE servicio = ?").get(servicio) as { n: number }).n;
const gastado = () => (db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE servicio = 'scrapecreators'").get() as { n: number }).n;

describe("POST /api/estilos/:id/reanalizar", () => {
  it("202: con el reel guardado no llama a ScrapeCreators ni apunta gasto; rehace spec y análisis y deja la fila", async () => {
    const { id, dir } = estiloCopiado();
    const r = await pedir(id);
    expect(r.status, await r.clone().text()).toBe(202);
    const { trabajo_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    const t = leerTrabajo(db, ids().marca_id, trabajo_id)!;
    expect(t.estado, JSON.stringify(t)).toBe("hecho");
    expect(crearClienteScrapeCreators).not.toHaveBeenCalled();
    expect(gastado()).toBe(0);
    expect(llamadas).toBe(1);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
    expect(spec.brand).toEqual(NUEVO);
    expect(spec.modo).toBe("marca"); // la elección del interruptor se queda
    expect(origenDeEstilo(dir)).toMatchObject({ url: URL_IG, copiado: ANALISIS.copiado, reel_guardado: true });
    expect(fs.existsSync(path.join(dir, "referencia", "reel.mp4"))).toBe(true);
    expect(db.prepare("SELECT nombre, cancion_original FROM estilo WHERE id = ?").get(id)).toEqual({ nombre: "Copiado", cancion_original: "Canción X" });
    expect((db.prepare("SELECT COUNT(*) n FROM estilo").get() as { n: number }).n).toBe(1);
  });

  async function reanalizarYLeer(o: Parameters<typeof estiloCopiado>[0]) {
    const { id, dir } = estiloCopiado(o);
    expect((await pedir(id)).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    return { spec: JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8")), analisis: JSON.parse(fs.readFileSync(path.join(dir, "analisis.json"), "utf8")) };
  }

  it("los ajustes del panel (subtítulos, gráficos, B-roll, cortes, modo) sobreviven al nuevo análisis", async () => {
    const { spec } = await reanalizarYLeer({
      spec: { modo: "identico", look: { caption: { size: 120 } }, graficos: { cada_s: 8, tipos: ["nota", "versus"] }, broll: { cada_s: 7, fuentes: ["stock"] }, montaje: { efectos_cortes: "ninguno" }, trazo: "mano" },
    });
    expect(spec.brand).toEqual(NUEVO); // lo demás, del análisis nuevo
    expect(spec.modo).toBe("identico");
    expect(spec.look.caption.size).toBe(120);
    expect(spec.graficos.cada_s).toBe(8);
    expect(spec.broll.cada_s).toBe(7);
    expect(spec.montaje.efectos_cortes).toBe("ninguno");
    expect(spec.trazo).toBe("mano");
  });

  it("sin tamaño de subtítulos guardado no se impone el de por defecto (manda el del análisis)", async () => {
    expect((await reanalizarYLeer({})).spec.look?.caption?.size).toBeUndefined();
  });

  it("un modo guardado que no vale no pasa al spec nuevo", async () => {
    expect((await reanalizarYLeer({ spec: { modo: "x" } })).spec.modo).toBe("marca");
  });

  it("el parecido viejo se olvida (el spec cambió)", async () => {
    const parecido = { total: 80, aspectos: {}, calculado_en: T };
    expect((await reanalizarYLeer({ analisis: { parecido } })).analisis.parecido).toBeUndefined();
  });

  it("L6: volver a analizar siempre cuenta la llamada a Claude en el tope diario (clon de Competencia o de enlace), sin ScrapeCreators", async () => {
    await reanalizarYLeer({ video_competencia_id: nuevoId() });
    expect(contadas("claude_competencia")).toBe(1);
    await reanalizarYLeer({});
    expect(contadas("claude_competencia")).toBe(1);
    expect(contadas("claude_reanalizar")).toBe(1);
    expect(llamadasClaudeHoy(db, ids().marca_id)).toBe(2);
    expect(crearClienteScrapeCreators).not.toHaveBeenCalled();
  });

  it("con muestra, la prueba se vuelve a encolar con el spec nuevo", async () => {
    const { id } = estiloCopiado({ muestra: true });
    await pedir(id);
    await colaDeLaApp(db).esperarVacia();
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'reelkit'").get() as { n: number }).n).toBe(1);
  });

  it("409 sin_reel si el reel no está guardado o el estilo no viene de un enlace; 404 si no existe; nada encolado", async () => {
    for (const o of [{ reel: false }, { enlace: false }]) {
      const r = await pedir(estiloCopiado(o).id);
      expect(r.status).toBe(409);
      expect((await r.json()).error.codigo).toBe("sin_reel");
    }
    expect((await pedir(nuevoId())).status).toBe(404);
    expect(trabajos()).toBe(0);
    expect(origenDeEstilo(estiloCopiado({ reel: false }).dir)?.reel_guardado).toBe(false);
  });

  it("409 analizando si ya hay un análisis de ese estilo en marcha", async () => {
    const { id } = estiloCopiado();
    // Una fila en curso, sin pasar por la cola (la cola no la ejecuta).
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'estilo_enlace', 1, 'en_curso', ?, ?, ?)").run(nuevoId(), ids().marca_id, ids().persona_id, JSON.stringify({ estilo_id: id }), T, T);
    const r = await pedir(id);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("analizando");
  });
});
