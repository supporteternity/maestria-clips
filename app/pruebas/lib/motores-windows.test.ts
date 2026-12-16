// F10 · Windows: cómo se lanza y se para un motor de Python. Se simula Windows; no se lanza ni se mata nada.
// [sin probar en un PC real]
import { describe, it, expect } from "vitest";
import { lanzamientoMotor, matarGrupo } from "@/lib/motores";

describe("lanzamientoMotor", () => {
  it("macOS: python3 en su propio grupo de procesos (como siempre)", () => {
    expect(lanzamientoMotor({ plataforma: "darwin", entorno: {} })).toEqual({ programa: "python3", detached: true });
  });
  it("Windows: python y sin detached (abriría otra consola y allí no hay grupos de procesos)", () => {
    expect(lanzamientoMotor({ plataforma: "win32", entorno: {} })).toEqual({ programa: "python", detached: false });
    expect(lanzamientoMotor({ plataforma: "win32", entorno: { MCLIPS_PYTHON: "C:\\app\\.venv\\Scripts\\python.exe" } }).programa).toBe("C:\\app\\.venv\\Scripts\\python.exe");
  });
});

describe("matarGrupo", () => {
  it("macOS: la señal al grupo (pid negativo)", () => {
    const vistas: [number, string][] = [];
    matarGrupo(4321, "SIGTERM", { plataforma: "darwin", matar: (pid, s) => vistas.push([pid, s]), ejecutarSync: () => { throw new Error("no"); } });
    expect(vistas).toEqual([[-4321, "SIGTERM"]]);
  });
  it("Windows: taskkill /T /F del árbol, nunca process.kill(-pid)", () => {
    const ordenes: [string, string[]][] = [];
    matarGrupo(4321, "SIGKILL", { plataforma: "win32", matar: () => { throw new Error("no"); }, ejecutarSync: (a, args) => ordenes.push([a, args]) });
    expect(ordenes).toEqual([["taskkill", ["/pid", "4321", "/T", "/F"]]]);
  });
  it("si el proceso ya terminó, no lanza", () => {
    expect(() => matarGrupo(1, "SIGTERM", { plataforma: "darwin", matar: () => { throw new Error("ESRCH"); } })).not.toThrow();
  });
});
