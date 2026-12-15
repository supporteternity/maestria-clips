// Blindaje de los servidores de prueba (15-dic): con los datos en una carpeta temporal y sin MCLIPS_SIMULAR puesta,
// el servidor se pone solo en simulación y el lector horario no arranca. Lo que pasó: un `next dev` sobre una copia del
// scratchpad sin MCLIPS_SIMULAR=1 llamó a Zernio de verdad con la clave de la copia.
import { describe, expect, it } from "vitest";
import { decidirArranque, enCarpetaTemporal } from "@/lib/datos-de-prueba";

const TMP = "/var/folders/ab/xyz/T";

describe("enCarpetaTemporal", () => {
  it.each([
    "/private/tmp/claude-501/s/1/scratchpad/datos",
    "/tmp/copia",
    "/var/folders/ab/xyz/T/mclips",
    "/private/var/folders/ab/xyz/T/mclips",
    `${TMP}/otra`,
  ])("%s es temporal", (ruta) => expect(enCarpetaTemporal(ruta, TMP)).toBe(true));

  it.each([
    "/Users/ana/MaestriaClips-R3-11",
    "/Users/ana/Maestria Content/datos",
    "/Volumes/Disco/datos",
    "/tmpx/datos",
    "/private/tmpdatos",
  ])("%s no es temporal", (ruta) => expect(enCarpetaTemporal(ruta, TMP)).toBe(false));

  it("resuelve rutas con .. antes de mirar", () => {
    expect(enCarpetaTemporal("/Users/ana/../../tmp/x", TMP)).toBe(true);
  });
});

describe("decidirArranque", () => {
  it("datos temporales sin MCLIPS_SIMULAR: fuerza la simulación, no arranca el lector y avisa", () => {
    const d = decidirArranque({ MCLIPS_DATOS: "/private/tmp/s/datos" }, TMP);
    expect(d.forzarSimulacion).toBe(true);
    expect(d.lector).toBe(false);
    expect(d.aviso).toMatch(/simulaci/i);
  });

  it("datos temporales con MCLIPS_SIMULAR=1: simulación normal, con lector", () => {
    expect(decidirArranque({ MCLIPS_DATOS: "/tmp/x", MCLIPS_SIMULAR: "1" }, TMP)).toEqual({ forzarSimulacion: false, lector: true });
  });

  it("datos temporales con MCLIPS_SIMULAR=0 puesto a mano: llamadas reales a propósito", () => {
    expect(decidirArranque({ MCLIPS_DATOS: "/tmp/x", MCLIPS_SIMULAR: "0" }, TMP)).toEqual({ forzarSimulacion: false, lector: true });
  });

  it("datos movidos a otro disco (FR-039) o los del 4317: no cambia nada", () => {
    expect(decidirArranque({ MCLIPS_DATOS: "/Users/ana/MaestriaClips-R3-11" }, TMP)).toEqual({ forzarSimulacion: false, lector: true });
    expect(decidirArranque({ MCLIPS_DATOS: "/Volumes/Disco/datos" }, TMP)).toEqual({ forzarSimulacion: false, lector: true });
  });

  it("sin MCLIPS_DATOS (datos/ del repo): no cambia nada", () => {
    expect(decidirArranque({}, TMP)).toEqual({ forzarSimulacion: false, lector: true });
  });
});
