import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Costuras del integrador (auditoría front fácil, 20-dic): campos de la tanda S2 que usan Editar y Estilos.
const leer = (f: string) => fs.readFileSync(path.join(__dirname, "../../src/componentes", f), "utf8");

describe("costuras front fácil", () => {
  it("Editar solo pide la foto del estilo si la API dice tiene_poster (sin 404)", () => {
    expect(leer("BVersiones.tsx")).toMatch(/poster=\{e\.tiene_poster \? `\/api\/estilos\/\$\{encodeURIComponent\(e\.id\)\}\/poster\?gancho=1` : null\}/);
  });

  it("la ficha del estilo pasa la energía del original a la música (R7)", () => {
    expect(leer("EDetalleEstilo.tsx")).toContain("energiaOriginal={e.energia_original ?? null}");
  });
});
