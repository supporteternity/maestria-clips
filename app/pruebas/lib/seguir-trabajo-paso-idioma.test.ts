// Arreglo 1 (FR-009, 11-dic): el paso de progreso lo escriben los motores en español; con la interfaz en inglés,
// la barra lo enseña en inglés. La prueba saca los pasos del propio código para que uno nuevo no se escape.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { pasoEnIdioma } from "@/componentes/SeguirTrabajo";

const RAIZ = path.resolve(__dirname, "../..", "..");

function archivosPy(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const r = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "pruebas" || e.name.startsWith(".") || e.name === "__pycache__" ? [] : archivosPy(r);
    return e.name.endsWith(".py") ? [r] : [];
  });
}

/** Pasos con los huecos rellenos (`{i + 1}` o `${i + 1}` → 2, el segundo hueco → 5). */
function pasosDelCodigo(): string[] {
  const pasos = new Set<string>();
  const rellenar = (s: string) => { let n = 0; return s.replace(/\$?\{[^}]+\}/g, () => (n++ === 0 ? "2" : "5")); };
  for (const f of archivosPy(path.join(RAIZ, "motores"))) {
    for (const m of fs.readFileSync(f, "utf8").matchAll(/ctx\.progreso\([^,]+,\s*f?"([^"]+)"\)/g)) pasos.add(rellenar(m[1]));
  }
  // FR-043: el trabajo de las páginas oficiales también avisa de su paso.
  for (const f of ["app/src/lib/pipeline.ts", "app/src/lib/paginas.ts"]) {
    for (const m of fs.readFileSync(path.join(RAIZ, f), "utf8").matchAll(/ctx\.avisar\([^`"]+[`"]([^`"]+)[`"]\)/g)) pasos.add(rellenar(m[1]));
  }
  // Competencia (diseño 2026-12-18 §1.4 y §1.7): la búsqueda y el guion avisan con `avisar(…)`.
  for (const f of ["app/src/lib/competencia.ts", "app/src/lib/competencia-contenido.ts"]) {
    for (const m of fs.readFileSync(path.join(RAIZ, f), "utf8").matchAll(/\bavisar\([^`"]+[`"]([^`"]+)[`"]\)/g)) pasos.add(rellenar(m[1]));
  }
  pasos.add("hecho");
  pasos.add("fallido");
  return [...pasos];
}

const ESPANOL = /[áéíóúñ]|\b(de|del|la|el|los|clip \d+ de)\b/i;

describe("FR-009 · paso de progreso en el idioma de la interfaz", () => {
  const pasos = pasosDelCodigo();

  it("encuentra los pasos de los motores y de la tubería", () => {
    expect(pasos).toContain("puntuando tramos");
    expect(pasos).toContain("cortando clip 2 de 5");
    expect(pasos).toContain("quitando metadatos de la versión 2");
    expect(pasos).toContain("capturando página 2 de 5");
    expect(pasos).toContain("leyendo vídeos (2 de 5)");
    expect(pasos).toContain("sacando las fotos de los ganchos (2 de 5)");
    expect(pasos).toContain("escribiendo tu guion");
    expect(pasos.length).toBeGreaterThanOrEqual(15);
  });

  it("en inglés, cada paso conocido sale traducido", () => {
    for (const p of pasos) {
      const en = pasoEnIdioma(p, "en");
      expect(en, p).not.toBe(p);
      expect(en, p).not.toMatch(ESPANOL);
    }
    expect(pasoEnIdioma("cortando clip 2 de 5", "en")).toBe("cutting clip 2 of 5");
    expect(pasoEnIdioma("versión 3 de 5", "en")).toBe("version 3 of 5");
  });

  it("Versiones v2: los pasos reales de recortar con tramo y del control de calidad de reelkit", () => {
    expect(pasoEnIdioma("buscando la cara del tramo", "en")).toBe("finding the face in the segment");
    expect(pasoEnIdioma("buscando la cara del clip 3", "en")).toBe("finding the face in clip 3");
    expect(pasoEnIdioma("cortando el tramo", "en")).toBe("cutting the segment");
    expect(pasoEnIdioma("revisando la calidad", "en")).toBe("checking the quality");
  });

  it("en español no cambia, y un paso desconocido se enseña tal cual", () => {
    for (const p of pasos) expect(pasoEnIdioma(p, "es")).toBe(p);
    expect(pasoEnIdioma("algo nuevo", "en")).toBe("algo nuevo");
    expect(pasoEnIdioma(null, "en")).toBeNull();
  });
});
