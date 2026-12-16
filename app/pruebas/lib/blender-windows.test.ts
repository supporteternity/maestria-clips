// F10 · Windows: dónde se busca Blender. Se simula Windows; no se abre Blender. [sin probar en un PC real]
import { describe, it, expect } from "vitest";
import { BLENDER_MAC, rutaBlender } from "@/lib/blender";

const entorno = { ProgramFiles: "C:\\Program Files" };
const FUNDACION = "C:\\Program Files\\Blender Foundation";

describe("rutaBlender", () => {
  it("macOS: /Applications/Blender.app (como siempre); MCLIPS_BLENDER manda", () => {
    expect(rutaBlender({ plataforma: "darwin", entorno: {} })).toBe(BLENDER_MAC);
    expect(rutaBlender({ plataforma: "win32", entorno: { MCLIPS_BLENDER: "D:\\b\\blender.exe" } })).toBe("D:\\b\\blender.exe");
  });
  it("Windows: el blender.exe más nuevo de Archivos de programa\\Blender Foundation", () => {
    const existe = (r: string) => r === `${FUNDACION}\\Blender 4.2\\blender.exe` || r === `${FUNDACION}\\Blender 4.10\\blender.exe`;
    const listar = (d: string) => (d === FUNDACION ? ["Blender 4.2", "Blender 4.10", "Blender 3.6"] : []);
    expect(rutaBlender({ plataforma: "win32", entorno, existe, listar })).toBe(`${FUNDACION}\\Blender 4.10\\blender.exe`);
  });
  it("Windows sin Blender: una ruta de Windows que no existe (nunca la de macOS)", () => {
    const r = rutaBlender({ plataforma: "win32", entorno, existe: () => false, listar: () => [] });
    expect(r).not.toBe(BLENDER_MAC);
    expect(r.startsWith("C:\\Program Files\\Blender Foundation\\")).toBe(true);
  });
});
