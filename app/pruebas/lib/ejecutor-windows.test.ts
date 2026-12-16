// F10 · Windows: el ejecutor real lanza los .cmd de npm por cmd.exe (sin shell) y los .exe directos. Se simula Windows y
// execFile es falso: no se lanza nada. [sin probar en un PC real]
import { describe, it, expect, vi, beforeEach } from "vitest";

const llamadas: { archivo: string; args: string[]; opciones: Record<string, unknown> }[] = [];
vi.mock("node:child_process", () => ({
  execFile: (archivo: string, args: string[], opciones: Record<string, unknown>, cb: (e: null, o: string, s: string) => void) => {
    llamadas.push({ archivo, args, opciones });
    cb(null, "1.0.0", "");
    return { stdin: { end: () => undefined } };
  },
}));

const { crearEjecutorReal } = await import("@/integraciones/comun/ejecutor");

const entorno = { Path: "C:\\npm;C:\\ffmpeg\\bin", PATHEXT: ".EXE;.CMD", ComSpec: "C:\\Windows\\system32\\cmd.exe" };
const existe = (r: string) => r === "C:\\npm\\codex.cmd" || r === "C:\\ffmpeg\\bin\\ffmpeg.exe";

beforeEach(() => {
  llamadas.length = 0;
});

describe("crearEjecutorReal en Windows", () => {
  it("codex.cmd → cmd.exe /d /s /c con windowsVerbatimArguments y sin shell", async () => {
    const r = await crearEjecutorReal({ plataforma: "win32", entorno, existe })("codex", ["--version"]);
    expect(r.codigo).toBe(0);
    expect(llamadas[0].archivo).toBe("C:\\Windows\\system32\\cmd.exe");
    expect(llamadas[0].args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(llamadas[0].args[3]).toContain("C:\\npm\\codex.cmd");
    expect(llamadas[0].opciones).toMatchObject({ shell: false, windowsHide: true, windowsVerbatimArguments: true });
  });

  it("ffmpeg.exe va directo, con su ruta completa", async () => {
    await crearEjecutorReal({ plataforma: "win32", entorno, existe })("ffmpeg", ["-version"]);
    expect(llamadas[0]).toMatchObject({ archivo: "C:\\ffmpeg\\bin\\ffmpeg.exe", args: ["-version"] });
    expect(llamadas[0].opciones.windowsVerbatimArguments).toBeUndefined();
  });

  it("en macOS, igual que antes: el programa y los argumentos tal cual", async () => {
    await crearEjecutorReal({ plataforma: "darwin", entorno, existe })("codex", ["exec", "a & b"]);
    expect(llamadas[0]).toMatchObject({ archivo: "codex", args: ["exec", "a & b"] });
  });
});
