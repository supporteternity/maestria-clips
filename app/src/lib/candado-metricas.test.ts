// B5: el candado que comparten el lector de la app y la medición con la app cerrada.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { tomarCandado, CADUCA_MS } from "./candado-metricas";

let ruta: string;
beforeEach(() => {
  ruta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mclips-candado-")), "metricas.candado");
});

const escribir = (o: { pid: number; desde: string }) => fs.writeFileSync(ruta, JSON.stringify(o));

describe("tomarCandado", () => {
  it("lo toma con { pid, desde }, un segundo intento no puede y al soltarlo se puede otra vez", () => {
    const soltar = tomarCandado(ruta);
    expect(soltar).not.toBeNull();
    expect(JSON.parse(fs.readFileSync(ruta, "utf8"))).toMatchObject({ pid: process.pid });
    expect(tomarCandado(ruta)).toBeNull();
    soltar!();
    expect(fs.existsSync(ruta)).toBe(false);
    const otra = tomarCandado(ruta);
    expect(otra).not.toBeNull();
    otra!();
  });

  it("si el proceso que lo tenía ya no vive, lo borra y lo toma", () => {
    escribir({ pid: 999_999, desde: new Date().toISOString() }); // por encima del pid máximo de macOS y Linux
    const soltar = tomarCandado(ruta);
    expect(soltar).not.toBeNull();
    expect(JSON.parse(fs.readFileSync(ruta, "utf8")).pid).toBe(process.pid);
    soltar!();
  });

  it("si tiene más de 30 min, lo toma aunque el proceso viva; con menos, no", () => {
    const ahora = Date.parse("2026-12-21T12:00:00.000Z");
    escribir({ pid: process.pid, desde: new Date(ahora - CADUCA_MS + 1000).toISOString() });
    expect(tomarCandado(ruta, ahora)).toBeNull();
    escribir({ pid: process.pid, desde: new Date(ahora - CADUCA_MS - 1000).toISOString() });
    expect(tomarCandado(ruta, ahora)).not.toBeNull();
  });

  it("soltar no borra el candado de otro (el suyo caducó y otro lo tomó)", () => {
    const soltar = tomarCandado(ruta)!;
    escribir({ pid: process.pid, desde: "2099-01-01T00:00:00.000Z" });
    soltar();
    expect(fs.existsSync(ruta)).toBe(true);
  });
});
