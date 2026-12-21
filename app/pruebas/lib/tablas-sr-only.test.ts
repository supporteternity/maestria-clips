// Repaso 22 · A 375 px, Publicar › recientes ensanchaba la página a 542 px: el <span class="sr-only"> de la cabecera
// «Acción» es position:absolute y escapaba del contenedor overflow-x-auto, que no estaba posicionado.
// Regla: todo contenedor overflow-x-auto cuya tabla lleve un sr-only debe ser `relative` (así recorta también al sr-only).
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const DIR = join(__dirname, "../../src/componentes");

function contenedores(): { archivo: string; clases: string; conSrOnly: boolean }[] {
  const out: { archivo: string; clases: string; conSrOnly: boolean }[] = [];
  for (const archivo of readdirSync(DIR).filter((n) => n.endsWith(".tsx"))) {
    const codigo = readFileSync(join(DIR, archivo), "utf8");
    for (const m of codigo.matchAll(/<div className="([^"]*\boverflow-x-auto\b[^"]*)">/g)) {
      const fin = codigo.indexOf("</table>", m.index);
      const tabla = fin > 0 ? codigo.slice(m.index, fin) : "";
      out.push({ archivo, clases: m[1], conSrOnly: tabla.includes('className="sr-only"') });
    }
  }
  return out;
}

describe("Repaso 22 · tablas con texto solo para lectores de pantalla dentro de un contenedor con scroll", () => {
  it("encuentra las tablas de Métricas y Logs › Errores (la búsqueda no se ha quedado vacía; Publicar ya no tiene tabla)", () => {
    const con = contenedores().filter((c) => c.conSrOnly).map((c) => c.archivo);
    for (const a of ["CMetricas.tsx", "Logs.tsx"]) expect(con).toContain(a);
  });

  it("cada contenedor overflow-x-auto con un sr-only dentro es `relative`", () => {
    const malos = contenedores().filter((c) => c.conSrOnly && !/\brelative\b/.test(c.clases)).map((c) => `${c.archivo}: "${c.clases}"`);
    expect(malos).toEqual([]);
  });
});

describe("Repaso 22 · Competencia: el título del diálogo de búsqueda parte un usuario largo", () => {
  // T12: la confirmación de la búsqueda es ahora CConfirmarGasto (la usan CCuentas y la ficha).
  it("el <p> del título de la caja de gasto («Buscar los virales de @usuario») lleva overflow-wrap:anywhere y min-w-0", () => {
    expect(readFileSync(join(DIR, "CCuentas.tsx"), "utf8")).toContain("<CConfirmarGasto");
    expect(readFileSync(join(DIR, "BCompetencia.tsx"), "utf8")).not.toContain("b.comp.confirmar_titulo");
    const codigo = readFileSync(join(DIR, "CConfirmarGasto.tsx"), "utf8");
    const m = codigo.match(/<p [^>\n]*className="([^"]*)"[^>\n]*>(?:(?!<\/p>)[\s\S])*\{p\.titulo\}/); // U6-2: lleva también ref y tabIndex
    expect(m, "no se encontró el título del diálogo").not.toBeNull();
    expect(m![1]).toMatch(/\[overflow-wrap:anywhere\]/);
    expect(m![1]).toMatch(/\bmin-w-0\b/);
  });
});
