// globals.css va en las capas de Tailwind v4 (base y components): así una utilidad (`text-right`, `min-h-[46px]`, `p-0`)
// gana a la pieza sin `!`. Fuera de capa solo quedan @import, @theme, los tokens (:root y .dark con variables) y @keyframes.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const css = fs.readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");

/** Bloques de primer nivel (cabecera y cuerpo), sin comentarios. */
function bloques(texto: string): { cabecera: string; cuerpo: string }[] {
  const t = texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const fuera: { cabecera: string; cuerpo: string }[] = [];
  let i = 0;
  while (i < t.length) {
    const llave = t.indexOf("{", i);
    const pyc = t.indexOf(";", i);
    if (llave === -1) break;
    if (pyc !== -1 && pyc < llave) { fuera.push({ cabecera: t.slice(i, pyc).trim(), cuerpo: "" }); i = pyc + 1; continue; }
    let nivel = 0, j = llave;
    for (; j < t.length; j++) { if (t[j] === "{") nivel++; else if (t[j] === "}" && --nivel === 0) break; }
    fuera.push({ cabecera: t.slice(i, llave).trim(), cuerpo: t.slice(llave + 1, j) });
    i = j + 1;
  }
  return fuera;
}

describe("globals.css en capas", () => {
  it("fuera de @layer solo hay @import, @theme, tokens y @keyframes", () => {
    const sueltas = bloques(css).filter(({ cabecera, cuerpo }) => {
      if (/^@(import|theme|keyframes|layer)\b/.test(cabecera)) return false;
      // Tokens: :root o .dark con solo variables (--x: …) y color-scheme.
      if (/^(:root|\.dark)$/.test(cabecera)) return !cuerpo.split(";").map((d) => d.trim()).filter(Boolean).every((d) => d.startsWith("--") || d.startsWith("color-scheme"));
      return true;
    });
    expect(sueltas.map((b) => b.cabecera)).toEqual([]);
  });
  it("las piezas (.btn, .tarjeta…) van en components y los elementos (body, input…) en base", () => {
    const capas = bloques(css).filter((b) => b.cabecera.startsWith("@layer"));
    const de = (nombre: string) => capas.filter((b) => b.cabecera === `@layer ${nombre}`).map((b) => b.cuerpo).join("\n");
    expect(de("base")).toMatch(/(^|\n)body \{/);
    expect(de("base")).toMatch(/(^|\n)input, select, textarea \{/);
    expect(de("components")).toMatch(/(^|\n)\.btn \{/);
    expect(de("components")).toMatch(/(^|\n)th, td \{/);
  });
  it("D1: el <h3> de una tarjeta es el de la maqueta (1.17em y negrita, lo de serie del navegador que quita Tailwind), en base", () => {
    // Sin esto «Tu estado», «Mis últimos clips», «Los que están pegando», «Clippers hoy»… salían a 14 px y sin negrita.
    // En base: cualquier clase (titulo-seccion, text-*, font-*) gana sin `!`.
    const capas = bloques(css).filter((b) => b.cabecera.startsWith("@layer"));
    const base = capas.filter((b) => b.cabecera === "@layer base").map((b) => b.cuerpo).join("\n");
    expect(base).toMatch(/(^|\n)\.tarjeta h3:not\(\[class\*="text-"\]\):not\(\[class\*="font-"\]\) \{\s*font-size: 1\.17em;\s*font-weight: 700;\s*\}/);
  });
});
