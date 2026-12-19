// @vitest-environment jsdom
// Competencia §7.4: si la muestra automática del clon falla, la ficha del estilo dice por qué (en el idioma de la app).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EOrigenEstilo } from "@/componentes/EOrigenEstilo";

const ORIGEN = { url: "https://www.instagram.com/reel/X/", copiado: [], aproximado: [], no_copiado: [] };
const FALLO = { mensaje: "No encuentro el archivo de ese vídeo.", mensaje_en: "I can't find that video's file." };

let raiz: Root;
let caja: HTMLDivElement;
beforeEach(() => {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  raiz.unmount();
  caja.remove();
  localStorage.clear();
});
const pintar = (origen: object) => flushSync(() => raiz.render(createElement(ProveedorIdioma, null, createElement(EOrigenEstilo, { origen } as never))));

describe("EOrigenEstilo · muestra automática fallida", () => {
  it("dice por qué no hay muestra; sin fallo no dice nada", () => {
    localStorage.setItem("mclips_idioma", "es");
    pintar({ ...ORIGEN, muestra_fallo: FALLO });
    expect(caja.querySelector('[role="status"]')?.textContent).toContain("No se pudo poner la muestra automática: No encuentro el archivo de ese vídeo.");
    pintar(ORIGEN);
    expect(caja.textContent).not.toContain("muestra automática");
  });

  it("en inglés usa mensaje_en", async () => {
    localStorage.setItem("mclips_idioma", "en");
    pintar({ ...ORIGEN, muestra_fallo: FALLO });
    await new Promise((r) => setTimeout(r, 20)); // el proveedor lee el idioma guardado en un efecto
    expect(caja.textContent).toContain("I can't find that video's file.");
  });
});
