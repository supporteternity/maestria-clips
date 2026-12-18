// N1 · regla 35: requisitos del equipo (ffmpeg, ffprobe, Python con sus paquetes, Whisper con su modelo, yt-dlp, claude).
// Con un ejecutor falso: nunca se instala ni se descarga nada, y no se llama a los programas de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as requisitosRuta from "@/app/api/sistema/requisitos/route";
import { cacheNpm, comprobarRequisitos, fijarEjecutorRequisitos, type Requisito } from "@/lib/requisitos";
import type { Ejecutor, ResultadoEjecucion } from "@/integraciones/comun/ejecutor";
import { CHROME_MAC } from "@/lib/navegador";

const ORDEN = ["ffmpeg", "ffprobe", "python", "whisper", "yt_dlp", "claude", "navegador", "hyperframes"];
const MODELO = "/modelos/ggml-small.bin";

type Llamada = { programa: string; args: string[]; timeoutMs?: number };
let llamadas: Llamada[] = [];

/** Todo instalado; `cambios` sustituye la respuesta de un programa. */
function ejecutor(cambios: Record<string, ResultadoEjecucion> = {}, faltanPaquetes = ""): Ejecutor {
  return async (programa, args, opciones) => {
    llamadas.push({ programa, args, timeoutMs: opciones?.timeoutMs });
    const nombre = path.basename(programa);
    if (cambios[nombre]) return cambios[nombre];
    if (nombre === "ffmpeg") return { codigo: 0, salida: "ffmpeg version 7.1.1 Copyright (c) 2000-2025" };
    if (nombre === "ffprobe") return { codigo: 0, salida: "ffprobe version 7.1.1 Copyright (c) 2007-2025" };
    if (nombre.startsWith("python")) {
      if (args[0] === "--version") return { codigo: 0, salida: "Python 3.12.8" };
      return { codigo: 0, salida: `faltan:${faltanPaquetes}` };
    }
    if (nombre === "whisper-cli") return { codigo: 0, salida: "usage: whisper-cli [options] file0 file1 ..." };
    if (nombre === "yt-dlp") return { codigo: 0, salida: "2025.10.22" };
    if (nombre === "claude") return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    return { codigo: null, salida: "", fallo: "no_instalado" };
  };
}
const opciones = (
  e: Ejecutor,
  extra: { existe?: (r: string) => boolean; entorno?: Record<string, string | undefined>; versionesHyperframes?: () => string[] } = {},
) => ({
  ejecutor: e,
  versionesHyperframes: extra.versionesHyperframes ?? (() => ["0.9.1", "0.10.10"]),
  existe: extra.existe ?? ((r: string) => r === MODELO || r === CHROME_MAC),
  entorno: extra.entorno ?? { MCLIPS_WHISPER_MODELO: MODELO },
});
const de = (lista: Requisito[], id: string) => lista.find((r) => r.id === id)!;
const NO_INSTALADO: ResultadoEjecucion = { codigo: null, salida: "", fallo: "no_instalado" };

beforeEach(() => {
  llamadas = [];
});

describe("regla 35 · comprobarRequisitos", () => {
  it("todo bien: los 8 en orden, ok, con la versión en el detalle y sin cómo arreglar", async () => {
    const lista = await comprobarRequisitos(opciones(ejecutor()));
    expect(lista.map((r) => r.id)).toEqual(ORDEN);
    expect(lista.every((r) => r.ok && r.como_arreglar === null)).toBe(true);
    expect(de(lista, "ffmpeg").detalle).toContain("7.1.1");
    expect(de(lista, "python").detalle).toContain("3.12.8");
    expect(de(lista, "whisper").detalle).toContain("ggml-small.bin");
    expect(de(lista, "yt_dlp").detalle).toContain("2025.10.22");
    expect(de(lista, "claude").detalle).toContain("2.1.337");
    expect(de(lista, "navegador").detalle).toContain("Google Chrome");
    expect(de(lista, "hyperframes").detalle).toContain("0.10.10");
    // cada comprobación con un máximo de 10 s, y nunca `claude -p` ni una instalación
    expect(llamadas.every((l) => l.timeoutMs !== undefined && l.timeoutMs <= 10_000)).toBe(true);
    expect(llamadas.some((l) => l.args.includes("-p") || l.args.includes("install"))).toBe(false);
  });

  it.each([
    ["ffmpeg", "ffmpeg", "brew install ffmpeg"],
    ["ffprobe", "ffprobe", "brew install ffmpeg"],
    ["python3", "python", "Instalar Maestria Clips.command"],
    ["whisper-cli", "whisper", "brew install whisper-cpp"],
    ["yt-dlp", "yt_dlp", "brew install yt-dlp"],
    ["claude", "claude", "claude auth login"],
  ])("falta %s → %s no ok, dice qué falta y cómo arreglarlo", async (programa, id, arreglo) => {
    const lista = await comprobarRequisitos(opciones(ejecutor({ [programa]: NO_INSTALADO })));
    const r = de(lista, id);
    expect(r.ok).toBe(false);
    expect(r.detalle).toMatch(/no está instalado|no se encuentra/i);
    expect(r.como_arreglar).toContain(arreglo);
    expect(lista.filter((x) => !x.ok).map((x) => x.id)).toEqual([id]);
  });

  it("F10: sin HyperFrames 0.10.10 en la caché de npx (Mac limpio) → no ok, en inglés también, y remite al instalador", async () => {
    // Los motores lo lanzan sin red (npm_config_offline): si no está en la caché, los títulos fallan con ENOTCACHED.
    for (const versiones of [[], ["0.9.1"]]) {
      const lista = await comprobarRequisitos(opciones(ejecutor(), { versionesHyperframes: () => versiones }));
      const r = de(lista, "hyperframes");
      expect(r.ok).toBe(false);
      expect(r.detalle).toContain("0.10.10");
      expect(r.detalle_en).toMatch(/missing|not/i);
      expect(r.como_arreglar).toContain("Instalar Maestria Clips.command");
      expect(r.como_arreglar).toContain("npx --yes hyperframes@0.10.10 --version");
      expect(lista.filter((x) => !x.ok).map((x) => x.id)).toEqual(["hyperframes"]);
    }
  });

  it("F10: por defecto busca HyperFrames en la caché de npx (npm_config_cache o ~/.npm), sin ejecutar nada", async () => {
    const fs = await import("node:fs");
    const os = await import("node:os");
    const cache = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-npx-"));
    const opc = { ejecutor: ejecutor(), existe: (r: string) => r === MODELO || r === CHROME_MAC };
    const sin = await comprobarRequisitos({ ...opc, entorno: { MCLIPS_WHISPER_MODELO: MODELO, npm_config_cache: cache } });
    expect(de(sin, "hyperframes").ok).toBe(false);
    const hf = path.join(cache, "_npx", "abc123", "node_modules", "hyperframes");
    fs.mkdirSync(hf, { recursive: true });
    fs.writeFileSync(path.join(hf, "package.json"), JSON.stringify({ name: "hyperframes", version: "0.10.10" }));
    const con = await comprobarRequisitos({ ...opc, entorno: { MCLIPS_WHISPER_MODELO: MODELO, npm_config_cache: cache } });
    expect(de(con, "hyperframes").ok).toBe(true);
    expect(llamadas.some((l) => /npx|hyperframes/.test(l.programa))).toBe(false);
    fs.rmSync(cache, { recursive: true, force: true });
  });

  it("falta el modelo de Whisper: no ok aunque whisper-cli esté, y remite al instalador", async () => {
    const lista = await comprobarRequisitos(opciones(ejecutor(), { existe: () => false, entorno: {} }));
    const r = de(lista, "whisper");
    expect(r.ok).toBe(false);
    expect(r.detalle).toContain("ggml-small.bin");
    expect(r.como_arreglar).toContain("Instalar Maestria Clips.command");
  });

  it("C7-2: un ggml-small.bin a medias (descarga cortada) no vale: lo dice y remite al instalador", async () => {
    const corto = await comprobarRequisitos({ ...opciones(ejecutor()), tamano: () => 120 * 1024 ** 2 });
    expect(de(corto, "whisper").ok).toBe(false);
    expect(de(corto, "whisper").detalle).toMatch(/incompleto/);
    expect(de(corto, "whisper").detalle_en).toMatch(/incomplete/);
    const entero = await comprobarRequisitos({ ...opciones(ejecutor()), tamano: () => 487_601_967 });
    expect(de(entero, "whisper").ok).toBe(true);
  });

  it("FR-043: sin Chrome ni el Chromium de HyperFrames → navegador no ok, en inglés también, con cómo arreglarlo", async () => {
    const lista = await comprobarRequisitos(opciones(ejecutor(), { existe: (r) => r === MODELO }));
    const r = de(lista, "navegador");
    expect(r.ok).toBe(false);
    expect(r.detalle).toMatch(/Chrome/);
    expect(r.detalle_en).toMatch(/Chrome/);
    expect(r.detalle_en).not.toMatch(/[áéíóúñ¿¡]/i);
    expect(r.como_arreglar).toMatch(/Chrome/);
    expect(lista.filter((x) => !x.ok).map((x) => x.id)).toEqual(["navegador"]);
  });

  it("FR-043: MCLIPS_NAVEGADOR manda sobre Chrome", async () => {
    const lista = await comprobarRequisitos(
      opciones(ejecutor(), { existe: (r) => r === MODELO || r === "/mi/chromium" || r === CHROME_MAC, entorno: { MCLIPS_WHISPER_MODELO: MODELO, MCLIPS_NAVEGADOR: "/mi/chromium" } }),
    );
    expect(de(lista, "navegador").ok).toBe(true);
    expect(de(lista, "navegador").detalle).toContain("/mi/chromium");
  });

  it("busca el modelo donde lo busca el motor: MCLIPS_WHISPER_MODELOS y luego datos/modelos", async () => {
    const vistas: string[] = [];
    await comprobarRequisitos(
      opciones(ejecutor(), {
        existe: (r) => (vistas.push(r), false),
        entorno: { MCLIPS_WHISPER_MODELOS: "/mis-modelos", MCLIPS_DATOS: "/mis-datos" },
      }),
    );
    expect(vistas.filter((v) => v.endsWith("ggml-small.bin")).slice(0, 2)).toEqual(["/mis-modelos/ggml-small.bin", "/mis-datos/modelos/ggml-small.bin"]);
  });

  it("Python sin un paquete: no ok, dice cuál falta y remite al instalador; usa MCLIPS_PYTHON si está", async () => {
    const lista = await comprobarRequisitos(
      opciones(ejecutor({}, "cv2"), { entorno: { MCLIPS_WHISPER_MODELO: MODELO, MCLIPS_PYTHON: "/app/.venv/bin/python" } }),
    );
    const r = de(lista, "python");
    expect(r.ok).toBe(false);
    expect(r.detalle).toContain("cv2");
    expect(r.detalle).not.toContain("numpy");
    expect(r.como_arreglar).toContain("Instalar Maestria Clips.command");
    expect(llamadas.filter((l) => l.programa === "/app/.venv/bin/python").length).toBe(2);
    expect(llamadas.find((l) => l.args[0] === "-c")!.args[1]).toMatch(/jsonschema.*numpy.*cv2/s);
  });

  it("F10 · Windows: la caché de npm está en %LOCALAPPDATA%\\npm-cache (npm_config_cache manda); en macOS ~/.npm", () => {
    expect(cacheNpm({ LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local" }, "win32", "C:\\Users\\ana")).toBe("C:\\Users\\ana\\AppData\\Local\\npm-cache");
    expect(cacheNpm({}, "win32", "C:\\Users\\ana")).toBe("C:\\Users\\ana\\AppData\\Local\\npm-cache");
    expect(cacheNpm({ npm_config_cache: "D:\\cache" }, "win32", "C:\\Users\\ana")).toBe("D:\\cache");
    expect(cacheNpm({}, "darwin", "/Users/ana")).toBe(path.join("/Users/ana", ".npm"));
  });

  it("F10 · Windows: los arreglos hablan de winget, PowerShell e «Instalar Maestria Clips.cmd», nunca de brew ni .command", async () => {
    const lista = await comprobarRequisitos({
      ...opciones(ejecutor({ ffmpeg: NO_INSTALADO, "yt-dlp": NO_INSTALADO, claude: NO_INSTALADO, "whisper-cli": NO_INSTALADO }, "cv2"), { versionesHyperframes: () => [] }),
      plataforma: "win32",
    });
    const arreglos = lista.filter((r) => !r.ok).map((r) => `${r.id}: ${r.como_arreglar}`);
    expect(arreglos.join("\n")).not.toMatch(/brew|\.command|Terminal|curl/);
    expect(de(lista, "ffmpeg").como_arreglar).toContain("winget install Gyan.FFmpeg");
    expect(de(lista, "yt_dlp").como_arreglar).toContain("winget install yt-dlp.yt-dlp");
    expect(de(lista, "python").como_arreglar).toContain("Instalar Maestria Clips.cmd");
    expect(de(lista, "claude").como_arreglar).toContain("install.ps1");
    expect(de(lista, "hyperframes").como_arreglar).toContain("Instalar Maestria Clips.cmd");
  });

  it("F10 · Windows: sin MCLIPS_PYTHON se mira «python» (allí no hay python3)", async () => {
    await comprobarRequisitos({ ...opciones(ejecutor()), plataforma: "win32" });
    expect(llamadas.some((l) => l.programa === "python" && l.args[0] === "--version")).toBe(true);
    expect(llamadas.some((l) => l.programa === "python3")).toBe(false);
  });

  it("tiempo agotado: ese requisito no ok y dice que no respondió en 10 s; los demás siguen", async () => {
    const lista = await comprobarRequisitos(opciones(ejecutor({ "yt-dlp": { codigo: null, salida: "", fallo: "tiempo" } })));
    const r = de(lista, "yt_dlp");
    expect(r.ok).toBe(false);
    expect(r.detalle).toContain("10 s");
    expect(r.como_arreglar).not.toBeNull();
    expect(lista.filter((x) => !x.ok).map((x) => x.id)).toEqual(["yt_dlp"]);
  });
});

describe("regla 35 · GET /api/sistema/requisitos", () => {
  afterEach(() => fijarEjecutorRequisitos(null));

  it("sin sesión → 401", async () => {
    prepararApp();
    const r = await requisitosRuta.GET(peticion("GET", "/api/sistema/requisitos"));
    expect(r.status).toBe(401);
  });

  it("con sesión → 200 { requisitos } en orden, sin escribir actividad", async () => {
    const { db } = prepararApp();
    const cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    fijarEjecutorRequisitos(ejecutor({ ffmpeg: NO_INSTALADO }));
    const antes = (db.prepare("SELECT COUNT(*) n FROM actividad").get() as { n: number }).n;
    const r = await requisitosRuta.GET(peticion("GET", "/api/sistema/requisitos", { cookie }));
    expect(r.status).toBe(200);
    const { requisitos } = (await r.json()) as { requisitos: Requisito[] };
    expect(requisitos.map((x) => x.id)).toEqual(ORDEN);
    expect(Object.keys(requisitos[0]).sort()).toEqual(["como_arreglar", "detalle", "detalle_en", "id", "ok"]);
    expect(de(requisitos, "ffmpeg").ok).toBe(false);
    expect((db.prepare("SELECT COUNT(*) n FROM actividad").get() as { n: number }).n).toBe(antes);
  });
});
