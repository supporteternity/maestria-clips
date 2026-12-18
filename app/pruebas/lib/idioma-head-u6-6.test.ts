// @vitest-environment jsdom
// U6-6 (auditoría 17-dic): quien usa la interfaz en inglés veía un destello en español en cada recarga (el idioma se
// leía en un efecto). Ahora SCRIPT_IDIOMA, en el <head> como SCRIPT_TEMA, pone lang="en" y tapa la página hasta que
// ProveedorIdioma ya pinta en inglés; en español no tapa nada.
import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SCRIPT_IDIOMA, ATRIBUTO_IDIOMA_PENDIENTE } from "@/lib/idioma-head";
import { ProveedorIdioma, useIdioma } from "@/componentes/Idioma";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const html = document.documentElement;
let raiz: Root | null = null;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  localStorage.clear();
  html.removeAttribute(ATRIBUTO_IDIOMA_PENDIENTE);
  html.lang = "es";
});

const correrScript = () => new Function(SCRIPT_IDIOMA)();

describe("SCRIPT_IDIOMA", () => {
  it("con inglés guardado: lang=en y la página tapada; en español, nada", () => {
    localStorage.setItem("mclips_idioma", "en");
    correrScript();
    expect(html.lang).toBe("en");
    expect(html.hasAttribute(ATRIBUTO_IDIOMA_PENDIENTE)).toBe(true);
    html.removeAttribute(ATRIBUTO_IDIOMA_PENDIENTE);
    localStorage.setItem("mclips_idioma", "es");
    html.lang = "es";
    correrScript();
    expect(html.hasAttribute(ATRIBUTO_IDIOMA_PENDIENTE)).toBe(false);
  });

  it("ProveedorIdioma destapa la página cuando ya pinta en inglés (no antes, en «es»)", async () => {
    localStorage.setItem("mclips_idioma", "en");
    correrScript();
    const vistos: { idioma: string; tapada: boolean }[] = [];
    function Sonda() {
      const { idioma } = useIdioma();
      vistos.push({ idioma, tapada: html.hasAttribute(ATRIBUTO_IDIOMA_PENDIENTE) });
      return null;
    }
    const caja = document.createElement("div");
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(Sonda))));
    expect(vistos.filter((v) => v.idioma === "es").every((v) => v.tapada)).toBe(true);
    expect(vistos.at(-1)?.idioma).toBe("en");
    expect(html.hasAttribute(ATRIBUTO_IDIOMA_PENDIENTE)).toBe(false);
    expect(html.lang).toBe("en");
  });

  it("va en el <head> del layout y el CSS tapa el body mientras tanto", () => {
    const layout = fs.readFileSync(path.resolve(__dirname, "../../src/app/layout.tsx"), "utf8");
    expect(layout).toContain("__html: SCRIPT_IDIOMA");
    const css = fs.readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");
    expect(css).toMatch(/html\[data-idioma-pendiente\] body\s*\{\s*visibility:\s*hidden/);
  });
});
