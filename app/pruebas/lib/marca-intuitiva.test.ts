// Mi marca más intuitiva (diseño 2026-12-18-mi-marca-intuitiva): tono con un toque, zona grande para el logo que sube sola,
// subir un documento desde cada bloque (sin desplegable «Para qué es») y textos en los dos idiomas.
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import ruta from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { alternarTono, tieneTono, BotonesTono, ZonaLogo, SubirDocumento } from "@/componentes/GMarca";
import { TEXTOS } from "@/i18n/textos";

const pintar = (el: ReactElement) => renderToStaticMarkup(createElement(ProveedorIdioma, null, el));

describe("alternarTono", () => {
  it("añade la palabra al texto vacío y al que ya hay, separada por comas", () => {
    expect(alternarTono("", "Cercano")).toBe("Cercano");
    expect(alternarTono("Cercano", "Directo")).toBe("Cercano, directo");
    expect(alternarTono("Hablo claro  ", "Con humor")).toBe("Hablo claro, con humor");
  });
  it("si ya está (sin mirar mayúsculas), la quita y deja el resto", () => {
    expect(alternarTono("Cercano, directo, con humor", "Directo")).toBe("Cercano, con humor");
    expect(alternarTono("Cercano", "cercano")).toBe("");
  });
  it("tieneTono solo cuenta trozos enteros entre comas", () => {
    expect(tieneTono("Cercano, directo", "DIRECTO")).toBe(true);
    expect(tieneTono("Muy directo y cercano", "Directo")).toBe(false);
  });
});

describe("BotonesTono", () => {
  it("un botón por tono, con aria-pressed según el texto", () => {
    const html = pintar(createElement(BotonesTono, { valor: "Cercano", alCambiar: () => {} }));
    expect(html.match(/<button type="button"/g)?.length).toBe(6);
    expect(html).toMatch(/aria-pressed="true"[^>]*>(<svg[^>]*>.*?<\/svg>)?Cercano</);
    expect(html).toMatch(/aria-pressed="false"[^>]*>(<svg[^>]*>.*?<\/svg>)?Directo</);
  });
});

describe("ZonaLogo", () => {
  it("una zona grande con el input de imagen dentro, con su etiqueta y los formatos", () => {
    const html = pintar(createElement(ZonaLogo, { ocupado: null, alElegir: () => {} }));
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/png,image/jpeg,image/webp"');
    expect(html).toContain("Toca o arrastra tu logo aquí");
    expect(html).toContain("PNG, JPEG o WebP");
  });
  it("mientras sube, el input se desactiva y lo dice", () => {
    const html = pintar(createElement(ZonaLogo, { ocupado: "subir", alElegir: () => {} }));
    expect(html).toMatch(/<input[^>]*disabled/);
    expect(html).toContain("Subiendo…");
  });
});

describe("SubirDocumento", () => {
  it("un botón accesible que abre el selector de documentos del tipo del bloque", () => {
    const html = pintar(createElement(SubirDocumento, { tipo: "oferta" }));
    expect(html).toContain('accept=".pdf,.docx,.txt,.md"');
    expect(html).toContain("Subir documento");
    expect(html).toMatch(/aria-label="Subir documento: Oferta"/);
  });
});

describe("GMarca sin la tarjeta aparte de documentos", () => {
  const s = fs.readFileSync(ruta.resolve(__dirname, "../../src/componentes/GMarca.tsx"), "utf8");
  it("ya no hay desplegable «Para qué es»: cada bloque sube lo suyo", () => {
    expect(s).not.toContain("<select");
    expect(s).toMatch(/<SubirDocumento tipo=\{campo\}/);
  });
  it("la barra de guardar dice si hay cambios", () => {
    expect(s).toContain('t(sucio ? "g.mar_ux_sin_guardar" : "g.mar_ux_todo_guardado")');
  });
});

describe("textos g.mar_ux_ en es y en", () => {
  it("las mismas claves en los dos idiomas y ninguna vacía", () => {
    const es = Object.keys(TEXTOS.es).filter((k) => k.startsWith("g.mar_ux_"));
    expect(es.length).toBeGreaterThan(10);
    for (const k of es) {
      expect(TEXTOS.es[k as keyof typeof TEXTOS.es]).toBeTruthy();
      expect(TEXTOS.en[k as keyof typeof TEXTOS.en]).toBeTruthy();
    }
  });
});

describe("textos g.mar_ tras quitar la tarjeta Archivos (mi-marca-ux-2 y 3)", () => {
  it("ninguno manda «arriba»: las ayudas de archivo salen encima de la caja, así que mandan a la caja", () => {
    for (const idioma of ["es", "en"] as const) {
      for (const [k, v] of Object.entries(TEXTOS[idioma])) if (k.startsWith("g.mar_")) expect(v, k).not.toMatch(/\barriba\b|\babove\b/i);
    }
    expect(TEXTOS.es["g.mar_archivo_grande"]).toContain("pega el texto en la caja");
    expect(TEXTOS.en["g.mar_archivo_grande"]).toContain("paste the text in the box");
    expect(TEXTOS.es["g.mar_archivos_sub"]).toContain("pega el texto en la caja");
    expect(TEXTOS.en["g.mar_archivos_sub"]).toContain("paste the text in the box");
  });
  it("sin las 7 claves que ya no usa nadie, en ningún idioma", () => {
    for (const idioma of ["es", "en"] as const) {
      for (const k of ["g.mar_archivos", "g.mar_tipo", "g.mar_archivo", "g.mar_subir", "g.mar_logo_sub", "g.mar_logo_archivo", "g.mar_logo_subir"]) {
        expect(Object.keys(TEXTOS[idioma]), `${idioma} ${k}`).not.toContain(k);
      }
    }
  });
});
