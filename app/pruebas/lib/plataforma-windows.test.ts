// F10 · Windows: rutas, programas y procesos según el sistema. Se simula Windows inyectando la plataforma y el entorno;
// en este Mac no se lanza nada. [sin probar en un PC real]
import { describe, it, expect } from "vitest";
import path from "node:path";
import { buscarEnPathWindows, carpetaDatosPorDefecto, carpetaPersonal, comoLanzar, ordenParaPararArbol, programaPython } from "@/integraciones/comun/plataforma";

const PATH_WIN = "C:\\Windows\\system32;C:\\Users\\ana\\AppData\\Roaming\\npm;C:\\ffmpeg\\bin";
const ENTORNO_WIN = { Path: PATH_WIN, PATHEXT: ".COM;.EXE;.BAT;.CMD", ComSpec: "C:\\Windows\\system32\\cmd.exe", LOCALAPPDATA: "C:\\Users\\ana\\AppData\\Local", USERPROFILE: "C:\\Users\\ana" };
const ARCHIVOS_WIN = new Set(["C:\\Users\\ana\\AppData\\Roaming\\npm\\codex.cmd", "C:\\Users\\ana\\AppData\\Roaming\\npm\\npx.cmd", "C:\\ffmpeg\\bin\\ffmpeg.exe"]);
const existeWin = (r: string) => ARCHIVOS_WIN.has(r);

describe("programaPython", () => {
  it("python3 en macOS/Linux y python en Windows; MCLIPS_PYTHON manda siempre", () => {
    expect(programaPython({ plataforma: "darwin", entorno: {} })).toBe("python3");
    expect(programaPython({ plataforma: "linux", entorno: {} })).toBe("python3");
    expect(programaPython({ plataforma: "win32", entorno: {} })).toBe("python");
    expect(programaPython({ plataforma: "win32", entorno: { MCLIPS_PYTHON: "C:\\app\\.venv\\Scripts\\python.exe" } })).toBe("C:\\app\\.venv\\Scripts\\python.exe");
  });
});

describe("carpetaPersonal", () => {
  it("HOME; en Windows, si no está, USERPROFILE", () => {
    expect(carpetaPersonal({ plataforma: "darwin", entorno: { HOME: "/Users/ana" } })).toBe("/Users/ana");
    expect(carpetaPersonal({ plataforma: "darwin", entorno: { USERPROFILE: "x" } })).toBe("");
    expect(carpetaPersonal({ plataforma: "win32", entorno: { USERPROFILE: "C:\\Users\\ana" } })).toBe("C:\\Users\\ana");
  });
});

describe("carpetaDatosPorDefecto", () => {
  it("en macOS <cwd>/../datos, como siempre", () => {
    expect(carpetaDatosPorDefecto({ plataforma: "darwin", entorno: { LOCALAPPDATA: "x" }, cwd: "/Users/ana/MaestriaClips/app" })).toBe(path.resolve("/Users/ana/MaestriaClips/datos"));
  });
  it("en Windows %LOCALAPPDATA%\\MaestriaClips (y sin LOCALAPPDATA, junto al repo)", () => {
    expect(carpetaDatosPorDefecto({ plataforma: "win32", entorno: ENTORNO_WIN, cwd: "C:\\MaestriaClips\\app" })).toBe("C:\\Users\\ana\\AppData\\Local\\MaestriaClips");
    expect(carpetaDatosPorDefecto({ plataforma: "win32", entorno: {}, cwd: "C:\\MaestriaClips\\app" })).toBe("C:\\MaestriaClips\\datos");
  });
});

describe("buscarEnPathWindows", () => {
  it("prueba las extensiones de PATHEXT en cada carpeta del Path", () => {
    expect(buscarEnPathWindows("codex", ENTORNO_WIN, existeWin)).toBe("C:\\Users\\ana\\AppData\\Roaming\\npm\\codex.cmd");
    expect(buscarEnPathWindows("ffmpeg", ENTORNO_WIN, existeWin)).toBe("C:\\ffmpeg\\bin\\ffmpeg.exe");
    expect(buscarEnPathWindows("claude", ENTORNO_WIN, existeWin)).toBeNull();
  });
  it("con extensión o con carpeta, solo esa", () => {
    expect(buscarEnPathWindows("codex.cmd", ENTORNO_WIN, existeWin)).toBe("C:\\Users\\ana\\AppData\\Roaming\\npm\\codex.cmd");
    expect(buscarEnPathWindows("C:\\ffmpeg\\bin\\ffmpeg", ENTORNO_WIN, existeWin)).toBe("C:\\ffmpeg\\bin\\ffmpeg.exe");
  });
});

describe("comoLanzar", () => {
  it("en macOS, el programa tal cual (sin shell)", () => {
    expect(comoLanzar("codex", ["exec", "hola"], { plataforma: "darwin", entorno: ENTORNO_WIN, existe: existeWin })).toEqual({ archivo: "codex", args: ["exec", "hola"] });
  });
  it("en Windows, un .exe del Path va directo", () => {
    expect(comoLanzar("ffmpeg", ["-version"], { plataforma: "win32", entorno: ENTORNO_WIN, existe: existeWin })).toEqual({ archivo: "C:\\ffmpeg\\bin\\ffmpeg.exe", args: ["-version"] });
  });
  it("en Windows, un .cmd de npm pasa por cmd.exe con los argumentos escapados (nada se interpreta)", () => {
    const l = comoLanzar("codex", ["exec", "a & b | c", 'di "hola"'], { plataforma: "win32", entorno: ENTORNO_WIN, existe: existeWin });
    expect(l.archivo).toBe("C:\\Windows\\system32\\cmd.exe");
    expect(l.windowsVerbatimArguments).toBe(true);
    expect(l.args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    const linea = l.args[3];
    expect(linea.startsWith('"C:\\Users\\ana\\AppData\\Roaming\\npm\\codex.cmd ')).toBe(true);
    // & y | van escapados con ^ (dos veces): cmd no los toma como órdenes.
    expect(linea).not.toMatch(/[^^]&/);
    expect(linea).not.toMatch(/[^^]\|/);
    expect(linea).toContain('^^^"a^^^ ^^^&^^^ b^^^ ^^^|^^^ c^^^"');
  });
  it("en Windows, si no está en el Path, el nombre tal cual (execFile dará ENOENT → no_instalado)", () => {
    expect(comoLanzar("claude", ["--version"], { plataforma: "win32", entorno: ENTORNO_WIN, existe: existeWin })).toEqual({ archivo: "claude", args: ["--version"] });
  });
});

describe("ordenParaPararArbol", () => {
  it("en Windows taskkill /T /F del árbol; en macOS null (se usa el grupo de procesos)", () => {
    expect(ordenParaPararArbol(1234, "win32")).toEqual({ archivo: "taskkill", args: ["/pid", "1234", "/T", "/F"] });
    expect(ordenParaPararArbol(1234, "darwin")).toBeNull();
  });
});
