// @vitest-environment jsdom
// D10 (plan integración repos 20-dic): las 5 versiones dicen cuántas son distintas de verdad (signature de ffmpeg + dHash)
// y avisan de los pares que se parecen demasiado. Sin el dato (versiones de antes), no se pinta nada.
import { afterEach, describe, expect, it } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { VVersiones, type DistintasDeVerdad } from "@/componentes/VClip";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  localStorage.clear();
});

const lista = (k: number) => Array.from({ length: k }, (_, i) => ({ id: `V${i + 1}`, numero: i + 1, formato: "base", limpio: true }));
async function pintar(idioma: "es" | "en", distintas?: DistintasDeVerdad | null, versiones = lista(5)) {
  localStorage.setItem("mclips_idioma", idioma);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(VVersiones, { clipId: "C", versiones, etiquetaFormato: (f: string) => f, distintas }))));
}

describe("Versiones · distintas de verdad", () => {
  it("5/5 sin aviso", async () => {
    await pintar("es", { distintas: 5, total: 5, pares_parecidos: [] });
    expect(caja.textContent).toContain(traducir("es", "v2.distintas", { n: 5, total: 5 }));
    expect(caja.textContent).toContain("Distintas de verdad: 5/5");
    expect(caja.querySelector("[data-distintas-aviso]")).toBeNull();
  });

  it("4/5 con aviso de qué par se parece demasiado, en inglés", async () => {
    await pintar("en", { distintas: 4, total: 5, pares_parecidos: [[2, 4]] });
    expect(caja.textContent).toContain("Truly different: 4/5");
    const aviso = caja.querySelector("[data-distintas-aviso]");
    expect(aviso?.textContent).toBe(traducir("en", "v2.distintas_aviso", { pares: "2 & 4" }));
    expect(aviso?.getAttribute("role")).toBe("status");
    expect(aviso?.className).not.toContain("aviso-caja"); // aviso-caja es el rojo de los fallos
  });

  it("con 2 versiones publicadas de antes (7 fichas), los números del aviso se corren a las 5 últimas", async () => {
    await pintar("es", { distintas: 4, total: 5, pares_parecidos: [[2, 4]] }, lista(7));
    expect(caja.querySelector("[data-distintas-aviso]")?.textContent).toBe(traducir("es", "v2.distintas_aviso", { pares: `4 ${traducir("es", "v2.distintas_y")} 6` }));
  });

  it("con menos fichas que las que midió el motor (se borró alguna) no pinta nada", async () => {
    await pintar("es", { distintas: 4, total: 5, pares_parecidos: [[2, 4]] }, lista(4));
    expect(caja.textContent).not.toContain("Distintas de verdad");
  });

  it("sin el dato no pinta nada", async () => {
    await pintar("es", null);
    expect(caja.textContent).not.toContain("Distintas de verdad");
  });
});
