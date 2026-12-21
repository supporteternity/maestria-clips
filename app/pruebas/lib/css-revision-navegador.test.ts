// Revisión en el navegador del 21-dic: EC-5 (barras de parecido en una rejilla común), G2 (chip «Versión N» legible sobre la
// foto en claro) y G3 (a 375 px la flecha del recorrido de pasos no queda suelta). Lee globals.css como texto.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const regla = (selector: RegExp) => new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

describe("revisión en el navegador · CSS", () => {
  it("EC-5: las barras de parecido comparten columnas (subgrid) y el valor va a la derecha", () => {
    expect(regla(/\.parecido-barras /)).toMatch(/display:\s*grid/);
    expect(regla(/\.parecido-barras /)).toMatch(/grid-template-columns:\s*minmax\(0,\s*7\.5em\)\s+minmax\(0,\s*1fr\)\s+auto/);
    const li = regla(/\.parecido-barras li /);
    expect(li).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(li).toMatch(/grid-template-columns:\s*subgrid/);
    expect(css).toMatch(/\.parecido-barras li > :last-child\s*\{[^}]*text-align:\s*right/);
  });
  it("G2: el chip gris de abajo de la foto (.v2-inf) va opaco y blanco, en claro y en oscuro", () => {
    const r = regla(/\.v2-sup \.chip\.gris, \.dark \.v2-sup \.chip\.gris, \.v2-inf \.chip\.gris, \.dark \.v2-inf \.chip\.gris/);
    expect(r).toMatch(/background:\s*rgb\(6 10 24 \/ \.72\)/);
    expect(r).toMatch(/color:\s*#fff/);
  });
  it("G3: por debajo de 480 px se ocultan las flechas del recorrido de pasos", () => {
    expect(css).toMatch(/@media \(max-width: 479px\)\s*\{\s*\.gui3-recorrido \.flecha, \.pub3-recorrido \.flecha\s*\{\s*display:\s*none;?\s*\}\s*\}/);
  });
});
