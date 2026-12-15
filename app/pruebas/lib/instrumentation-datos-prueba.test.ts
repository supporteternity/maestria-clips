// register() con los datos en una carpeta temporal y sin MCLIPS_SIMULAR: se pone en simulación y no enciende el lector.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const iniciarLectorHorario = vi.fn();
vi.mock("@/lib/lector-horario", () => ({ iniciarLectorHorario }));
vi.mock("@/lib/base", () => ({ obtenerBase: () => null }));
vi.mock("@/lib/central/fondo", () => ({ iniciarCentral: () => false }));

const guardado = { ...process.env };

beforeEach(() => {
  iniciarLectorHorario.mockClear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  process.env.NEXT_RUNTIME = "nodejs";
});

afterEach(() => {
  process.env = { ...guardado };
  vi.restoreAllMocks();
});

describe("register · datos de prueba", () => {
  it("datos en /private/tmp sin MCLIPS_SIMULAR: MCLIPS_SIMULAR=1 y sin lector", async () => {
    delete process.env.MCLIPS_SIMULAR;
    process.env.MCLIPS_DATOS = "/private/tmp/claude-501/s/1/scratchpad/datos";
    const { register } = await import("@/instrumentation");
    await register();
    expect(process.env.MCLIPS_SIMULAR).toBe("1");
    expect(iniciarLectorHorario).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalled();
  });

  it("datos fuera de una carpeta temporal: el lector arranca y no se toca MCLIPS_SIMULAR", async () => {
    delete process.env.MCLIPS_SIMULAR;
    process.env.MCLIPS_DATOS = "/Users/ana/MaestriaClips-R3-11";
    const { register } = await import("@/instrumentation");
    await register();
    expect(process.env.MCLIPS_SIMULAR).toBeUndefined();
    expect(iniciarLectorHorario).toHaveBeenCalledTimes(1);
  });
});
