// Retoques de diseño de la nota 165 (pasada T14, 19-dic) que no tienen pantalla propia que pintar.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { traducir } from "@/i18n/textos";
import { enlaceActivo } from "@/componentes/navegacion";

const css = fs.readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");

describe("nota 165", () => {
  // Sobre una foto clara, el fondo «-suave» casi transparente dejaba «Normal» y «Viral» sin contraste. Encima de la foto,
  // fondo opaco y letra blanca (mismos colores en claro y oscuro: la foto no cambia con el tema).
  it("los chips de viralidad encima de la foto llevan fondo opaco y letra blanca", () => {
    for (const tipo of ["gris", "ok", "morado"]) {
      const regla = css.match(new RegExp(`\\.v2-sup \\.chip\\.${tipo}[^{]*\\{([^}]*)\\}`))?.[1] ?? "";
      expect(regla, tipo).toMatch(/background:\s*(#|rgb)/);
      expect(regla, tipo).toMatch(/color:\s*#fff/);
    }
  });

  it("un solo nombre para la comparación, sin «vs»: la sección es «Tú contra ellos» y su tarjeta «Cara a cara»", () => {
    expect(traducir("es", "b.comp2.tu_vs_ellos")).toBe("Tú contra ellos");
    expect(traducir("es", "tve.titulo")).toBe("Cara a cara");
    expect(traducir("en", "tve.titulo")).toBe("Head to head");
  });

  it("Guiones tiene pantalla propia (front fácil): /guiones marca «Guiones» y /videos, «Vídeos»", () => {
    expect(enlaceActivo("/guiones", null)).toBe("/guiones");
    expect(enlaceActivo("/videos", "guiones")).toBe("/videos");
  });
});

// T15: el «¿Qué hará?» del servidor decía «hasta 3 + 36 créditos» junto al nuevo «De 3 a 39 créditos» del diálogo.
import { quePasaraBusqueda } from "@/lib/competencia";
describe("coste de buscar en el «¿Qué hará?»", () => {
  it("usa la misma forma que el diálogo: de 3 a 39 créditos", () => {
    const q = quePasaraBusqueda("rival");
    expect(q.que_pasara).toContain("de 3 a 39 créditos");
    expect(q.que_pasara_en).toContain("3 to 39 credits");
    expect(q.que_pasara).not.toContain("+");
  });
});
