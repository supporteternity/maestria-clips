// @vitest-environment jsdom
// Menor de la auditoría de Versiones v2 (docs/prompts/43 §6): la página de un clip ya editado ofrecía «Editar con un
// estilo» encima de la edición. Como en la maqueta, en un clip editado el formulario sale solo al pulsar «Editar con
// otro estilo» (y se lleva el foco). Un clip sin editar lo sigue enseñando de entrada.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ESTILO = { id: "S1", nombre: "Estilo", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [] };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

function api(puntuacion: number | null) {
  return vi.fn(async (entrada: RequestInfo | URL) => {
    const url = String(entrada);
    if (url === "/api/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 6, puntuacion, bruto_id: "B1" }] });
    if (url === "/api/estilos") return json({ estilos: [ESTILO] });
    if (url === "/api/clips/C1/versiones") return json({ versiones: [] });
    if (url === "/api/clips/C1/paginas") return json({ paginas: [], buscado_en: null });
    return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
  });
}

let raiz: Root;
let caja: HTMLDivElement;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}

const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const OTRO = traducir("es", "v2.editar_otro");
const formulario = () => caja.querySelector("#edi-titulo");

async function pintar(puntuacion: number | null) {
  vi.stubGlobal("fetch", api(puntuacion));
  window.history.replaceState(null, "", "/versiones?clip=C1");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones))));
  await esperar(() => boton(OTRO), "la cabecera del clip");
}

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones v2 · «Editar con un estilo» en un clip ya editado", () => {
  it("un clip editado no lo enseña de entrada; «Editar con otro estilo» lo abre y lleva el foco a él", async () => {
    await pintar(null); // un clip editado no tiene puntuación (sale de una edición)
    await esperar(() => caja.textContent?.includes(traducir("es", "b.ver.crear")), "crear versiones");
    expect(formulario()).toBeNull();
    await act(async () => boton(OTRO)!.click());
    await esperar(() => formulario(), "el formulario");
    await esperar(() => caja.contains(document.activeElement) && document.activeElement !== document.body, "el foco en el formulario");
    expect(formulario()!.closest("form")!.contains(document.activeElement)).toBe(true);
  });

  it("un clip sin editar lo enseña de entrada", async () => {
    await pintar(0.9);
    await esperar(() => formulario(), "el formulario");
    expect(formulario()!.textContent).toBe(traducir("es", "edi3.estilo_titulo"));
  });
});
