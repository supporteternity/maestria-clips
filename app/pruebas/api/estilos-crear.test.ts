// POST /api/estilos (contrato, regla 26, B6 opción A): añadir un estilo con su spec, su muestra y, si se tiene, su transcripción.
// Vídeos sintéticos con ffmpeg; la transcripción sin Whisper usa un motor «transcribir» falso (MCLIPS_RAIZ).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { ESTILOS_DE_SERIE } from "@/lib/estilos";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 90_000 }); // cola real con el kit falso: con el Mac cargado pasaba de 30 s

const MOTORES_REALES = path.resolve(__dirname, "../../../motores");
const TRANSCRIPCION = { idioma: "es", modelo: "prueba", duracion_s: 3, texto: "hola mundo", segmentos: [], palabras: [{ texto: "hola", inicio: 0.2, fin: 0.6 }, { texto: "mundo", inicio: 0.8, fin: 1.2 }] };
// PNG de 1×1 (bytes reales) y un JPEG mínimo por la cabecera.
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c40000000049454e44ae426082", "hex");

let db: Database.Database;
let datos: string;
let cookie: string;
let carpeta: string;
let corta: string; // 3 s
let larga: string; // 16 s
let raizFalsa: string;

function video(destino: string, segundos: number) {
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=180x320:rate=10", "-f", "lavfi", "-i", "sine=frequency=440", "-t", String(segundos), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", destino]);
}

beforeAll(() => {
  carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-estilo-"));
  corta = path.join(carpeta, "corta.mp4");
  larga = path.join(carpeta, "larga.mp4");
  video(corta, 3);
  video(larga, 16);
  // Motor «transcribir» falso con el contrato común de verdad: escribe una transcripción fija sin Whisper.
  raizFalsa = path.join(carpeta, "raiz");
  fs.mkdirSync(path.join(raizFalsa, "motores", "transcribir"), { recursive: true });
  fs.writeFileSync(
    path.join(raizFalsa, "motores", "transcribir", "ejecutar.py"),
    `import json, sys
sys.path.insert(0, ${JSON.stringify(MOTORES_REALES)})
from comun import motor
def trabajo(ctx):
    ctx.ruta_entrada("video")
    d = ctx.salida / "transcripcion.json"
    d.write_text(${JSON.stringify(JSON.stringify(TRANSCRIPCION))})
    ctx.anadir_archivo(d, "json")
sys.exit(motor.ejecutar("transcribir", trabajo))
`,
  );
}, 60_000);

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});
afterEach(() => delete process.env.MCLIPS_RAIZ);

type Campos = Record<string, string | Blob | (string | Blob)[] | undefined>;

function archivo(contenido: Buffer | string, nombre: string, tipo = "application/octet-stream"): File {
  return new File([typeof contenido === "string" ? contenido : new Uint8Array(contenido)], nombre, { type: tipo });
}

const spec = (v: unknown = { scenes: [] }) => archivo(JSON.stringify(v), "spec.json", "application/json");
const muestra = (ruta = corta) => archivo(fs.readFileSync(ruta), "muestra.mp4", "video/mp4");
const transcripcion = (v: unknown = TRANSCRIPCION) => archivo(JSON.stringify(v), "transcripcion.json", "application/json");

function base(extra: Campos = {}): Campos {
  return { nombre: "Maestría limpio", spec: spec(), muestra: muestra(), transcripcion: transcripcion(), ...extra };
}

function crear(campos: Campos, conCookie = true): Promise<Response> {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) {
    if (v === undefined) continue;
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  }
  return estilos.POST(new Request("http://127.0.0.1:3000/api/estilos", { method: "POST", headers: conCookie ? { cookie } : {}, body: f }));
}

const filas = () => (db.prepare("SELECT COUNT(*) n FROM estilo").get() as { n: number }).n;
const carpetasDeEstilos = () => (fs.existsSync(path.join(datos, "estilos")) ? fs.readdirSync(path.join(datos, "estilos")) : []);
const trabajos = () => (db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n;

async function error(r: Response, estado: number, codigo: string) {
  const texto = await r.clone().text();
  expect(r.status, texto).toBe(estado);
  expect((await r.json()).error.codigo).toBe(codigo);
  // Sin dejar nada: ni fila, ni carpeta, ni trabajo.
  expect(filas()).toBe(0);
  expect(carpetasDeEstilos()).toEqual([]);
  expect(trabajos()).toBe(0);
}

describe("POST /api/estilos con transcripción", () => {
  it("201: crea el estilo en borrador con su carpeta (spec, muestra, transcripción, capturas) y no lo valida", async () => {
    const r = await crear(base({ motor: "reelkit", capturas: [archivo(PNG, "Página Oficial.png", "image/png"), archivo(Buffer.concat([Buffer.from("ffd8ffe0", "hex"), Buffer.alloc(64)]), "web.jpg", "image/jpeg")] }));
    expect(r.status, await r.clone().text()).toBe(201);
    const { estilo } = await r.json();
    expect(estilo).toMatchObject({ nombre: "Maestría limpio", motor: "reelkit", estado: "borrador", validado_en: null });
    expect(Object.keys(estilo).sort()).toEqual(["creado_en", "estado", "id", "motor", "nombre", "validado_en"]);
    const fila = db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(estilo.id) as { carpeta: string };
    expect(fila.carpeta).toBe(`estilos/${estilo.id}`);
    const dir = path.join(datos, fila.carpeta);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"))).toEqual({ scenes: [] });
    expect(fs.readFileSync(path.join(dir, "muestra.mp4")).equals(fs.readFileSync(corta))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "transcripcion.json"), "utf8"))).toEqual(TRANSCRIPCION);
    const capturas = fs.readdirSync(path.join(dir, "capturas")).sort();
    expect(capturas).toHaveLength(2);
    for (const c of capturas) expect(c).toMatch(/^[a-z_]+\.(png|jpg|webp)$/); // el nombre que reelkit admite
    expect(trabajos()).toBe(0); // no lanza la validación
    const act = db.prepare("SELECT tipo, resultado FROM actividad WHERE tipo = 'estilo.crear'").get() as { tipo: string; resultado: string };
    expect(act.resultado).toBe("ok");
    // Aparece en la lista
    const lista = (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos;
    // y los que vienen con la app (regla 48 y fase 5 del plan v2)
    expect(lista.map((e: { nombre: string }) => e.nombre).sort()).toEqual([...ESTILOS_DE_SERIE.map((e) => e.nombre), "Maestría limpio"].sort());
  });

  it("sin motor queda reelkit y sin capturas no crea la carpeta capturas/", async () => {
    const r = await crear(base());
    expect(r.status).toBe(201);
    const { estilo } = await r.json();
    expect(estilo.motor).toBe("reelkit");
    expect(fs.existsSync(path.join(datos, "estilos", estilo.id, "capturas"))).toBe(false);
  });
});

describe("POST /api/estilos sin transcripción", () => {
  it("202: encola transcribir con la muestra y al terminar copia transcripcion.json a la carpeta del estilo", async () => {
    process.env.MCLIPS_RAIZ = raizFalsa;
    const r = await crear(base({ transcripcion: undefined }));
    expect(r.status, await r.clone().text()).toBe(202);
    const { estilo, trabajo_id } = await r.json();
    expect(estilo).toMatchObject({ estado: "borrador", motor: "reelkit" });
    expect(typeof trabajo_id).toBe("string");
    const dir = path.join(datos, "estilos", estilo.id);
    expect(fs.existsSync(path.join(dir, "transcripcion.json"))).toBe(false);
    await colaDeLaApp(db).esperarVacia();
    const t = db.prepare("SELECT tipo, estado, entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { tipo: string; estado: string; entrada_json: string };
    expect(t.tipo).toBe("transcribir");
    expect(t.estado).toBe("hecho");
    expect(JSON.parse(t.entrada_json).dominio).toEqual({ estilo_id: estilo.id });
    expect(JSON.parse(fs.readFileSync(path.join(dir, "transcripcion.json"), "utf8"))).toEqual(TRANSCRIPCION);
    expect((db.prepare("SELECT estado FROM estilo WHERE id = ?").get(estilo.id) as { estado: string }).estado).toBe("borrador");
    // Ningún bruto se toca ni se crea
    expect((db.prepare("SELECT COUNT(*) n FROM bruto").get() as { n: number }).n).toBe(0);
  });
});

describe("POST /api/estilos: errores sin dejar nada", () => {
  it("409 nombre_repetido sin distinguir mayúsculas (los borrados no cuentan)", async () => {
    expect((await crear(base())).status).toBe(201);
    const antes = carpetasDeEstilos();
    const r = await crear(base({ nombre: "MAESTRÍA LIMPIO" }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("nombre_repetido");
    expect(filas()).toBe(1);
    expect(carpetasDeEstilos()).toEqual(antes);
    db.prepare("UPDATE estilo SET eliminado_en = '2026-12-01T00:00:00Z'").run();
    expect((await crear(base({ nombre: "maestría limpio" }))).status).toBe(201);
  });

  it("A2: dos estilos con el mismo nombre a la vez: uno entra y el otro da 409 sin dejar carpeta", async () => {
    // Entre mirar el nombre y escribir la fila se espera a medir la muestra: el segundo se colaba con el mismo nombre.
    const [a, b] = await Promise.all([crear(base()), crear(base({ nombre: "MAESTRÍA LIMPIO" }))]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(filas()).toBe(1);
    expect(carpetasDeEstilos()).toHaveLength(1);
  });

  it("400 si el spec no es un objeto JSON, no es JSON o pasa de 1 MB", async () => {
    await error(await crear(base({ spec: spec([1, 2]) })), 400, "datos_invalidos");
    await error(await crear(base({ spec: archivo("{no es json", "spec.json") })), 400, "datos_invalidos");
    await error(await crear(base({ spec: archivo(JSON.stringify({ x: "a".repeat(1024 * 1024) }), "spec.json") })), 400, "datos_invalidos");
  });

  it("413 muestra_larga si la muestra dura más de 15 s", async () => {
    await error(await crear(base({ muestra: muestra(larga) })), 413, "muestra_larga");
  });

  it("400 si la muestra no se lee como vídeo", async () => {
    await error(await crear(base({ muestra: archivo("no es un vídeo", "muestra.mp4", "video/mp4") })), 400, "datos_invalidos");
  });

  it("400 si la muestra es un vídeo válido pero no mp4 (mkv o webm), sin dejar fila ni carpeta", async () => {
    // N11: la regla 26 pide un mp4; un mkv o un webm se leen como vídeo, pero no valen (aunque lleguen como «muestra.mp4»).
    const mkv = path.join(carpeta, "muestra.mkv");
    const webm = path.join(carpeta, "muestra.webm");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=180x320:rate=10", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", mkv]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=180x320:rate=10", "-t", "2", "-c:v", "libvpx", "-pix_fmt", "yuv420p", webm]);
    await error(await crear(base({ muestra: archivo(fs.readFileSync(mkv), "muestra.mkv", "video/x-matroska") })), 400, "datos_invalidos");
    await error(await crear(base({ muestra: archivo(fs.readFileSync(webm), "muestra.webm", "video/webm") })), 400, "datos_invalidos");
    await error(await crear(base({ muestra: archivo(fs.readFileSync(mkv), "muestra.mp4", "video/mp4") })), 400, "datos_invalidos");
  });

  it("regla 48: 400 campo capturas si una escena pide una captura que no se ha subido; con ella, 201", async () => {
    const pide = spec({ scenes: [{ layers: [{ type: "window", full: true, img: "producto", steps: [] }] }] });
    const r = await crear(base({ spec: pide }));
    const texto = await r.clone().text();
    await error(r, 400, "datos_invalidos");
    expect(JSON.parse(texto).error.campo).toBe("capturas");
    expect(JSON.parse(texto).error.mensaje).toMatch(/necesita la captura «producto»/);
    const bien = await crear(base({ spec: spec({ scenes: [{ layers: [{ type: "window", full: true, img: "producto", steps: [] }] }] }), capturas: archivo(PNG, "producto.png", "image/png") }));
    expect(bien.status, await bien.clone().text()).toBe(201);
  });

  it("400 si una captura no es PNG, JPEG o WebP por sus bytes, pasa de 5 MB o hay más de 10", async () => {
    await error(await crear(base({ capturas: archivo("<svg></svg>", "falsa.png", "image/png") })), 400, "datos_invalidos");
    await error(await crear(base({ capturas: archivo(Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), "grande.png", "image/png") })), 400, "datos_invalidos");
    await error(await crear(base({ capturas: Array.from({ length: 11 }, () => archivo(PNG, "a.png", "image/png")) })), 400, "datos_invalidos");
  });

  it("400 con nombre, motor o transcripción que no valen, o si falta o sobra algo", async () => {
    await error(await crear(base({ nombre: "" })), 400, "datos_invalidos");
    await error(await crear(base({ nombre: "   " })), 400, "datos_invalidos");
    await error(await crear(base({ nombre: "x".repeat(61) })), 400, "datos_invalidos");
    await error(await crear(base({ motor: "hyperframes" })), 400, "datos_invalidos");
    await error(await crear(base({ transcripcion: transcripcion({ texto: "sin palabras" }) })), 400, "datos_invalidos");
    await error(await crear(base({ transcripcion: transcripcion({ palabras: [{ texto: "hola", inicio: "0" }] }) })), 400, "datos_invalidos");
    await error(await crear(base({ spec: undefined })), 400, "datos_invalidos");
    await error(await crear(base({ muestra: undefined })), 400, "datos_invalidos");
    await error(await crear(base({ nombre: undefined })), 400, "datos_invalidos");
    await error(await crear(base({ sobra: "x" })), 400, "datos_invalidos");
    await error(await crear(base({ spec: [spec(), spec()] })), 400, "datos_invalidos");
    await error(await crear(base({ spec: "{}" })), 400, "datos_invalidos"); // texto en vez de archivo
  });

  it("400 si no es multipart", async () => {
    const r = await estilos.POST(peticion("POST", "/api/estilos", { cookie, cuerpo: { nombre: "x" } }));
    await error(r, 400, "datos_invalidos");
  });

  it("el error queda en actividad como estilo.crear", async () => {
    await crear(base({ nombre: "" }));
    const act = db.prepare("SELECT resultado FROM actividad WHERE tipo = 'estilo.crear'").get() as { resultado: string };
    expect(act.resultado).toBe("error 400");
  });

  it("401 sin sesión", async () => {
    await error(await crear(base(), false), 401, "sin_sesion");
  });
  it("413 por la cabecera Content-Length antes de leer el cuerpo (auditoría 20-dic §6.8)", async () => {
    let leido = false;
    const req = new Request("http://127.0.0.1:3000/api/estilos", { method: "POST", headers: { cookie, "content-type": "multipart/form-data; boundary=x", "content-length": String(400 * 1024 * 1024) }, body: "x" });
    req.formData = async () => {
      leido = true;
      return new FormData();
    };
    await error(await estilos.POST(req), 413, "archivo_demasiado_grande");
    expect(leido).toBe(false);
  });
});
