// @vitest-environment jsdom
// B2 · CLIP-17 (21-dic): «Desde un vídeo mío» en Estilos → Copiar. Solo ofrece vídeos propios (no los de un enlace), no
// pasa por la caja de gasto y manda POST /api/estilos/local; luego sigue el mismo trabajo que el enlace. Fetch falso.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilos } from "@/componentes/EEstilos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1]) => traducir("es", k);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; metodo: string; cuerpo: unknown }[];

function falso() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? "GET";
    pedidos.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === "/api/estilos/carpetas") return json({ central: false, carpetas: [], rotos: [], puede: {} });
    if (url === "/api/estilos") return json({ estilos: [] });
    if (url === "/api/brutos") {
      return json({ brutos: [
        { id: "B1", origen: "archivo", nombre: "mio.mp4", creado_en: "2026-12-20T10:00:00Z" },
        { id: "B2", origen: "url", nombre: "ajeno.mp4", creado_en: "2026-12-20T10:00:00Z" },
      ] });
    }
    if (url === "/api/estilos/local") return json({ trabajo_id: "T1", estilo_id: "NUEVO" }, 202);
    if (url === "/api/trabajos/T1") return json({ id: "T1", tipo: "estilo_enlace", estado: "en_curso", progreso: 0.4, paso: "midiendo cortes y color", resultado: null });
    return json({});
  });
}

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 400; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
async function poner(el: HTMLInputElement | HTMLSelectElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  pedidos = [];
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Estilo desde un vídeo mío", () => {
  it("elige un vídeo propio y lo manda sin caja de gasto; luego sigue el análisis", async () => {
    vi.stubGlobal("fetch", falso());
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos))));
    await esperar(() => caja.querySelector("[data-origen-estilo]"), "la elección de origen");
    const radio = caja.querySelector<HTMLInputElement>("input[name=origen-estilo][value=video]")!;
    expect(radio.closest("label")!.textContent).toContain(ES("v2.b2.desde_video"));
    await act(async () => radio.click());
    await esperar(() => caja.querySelectorAll("#local-video option").length > 1, "la lista de vídeos");
    const opciones = [...caja.querySelectorAll<HTMLOptionElement>("#local-video option")].map((o) => o.value);
    expect(opciones).toEqual(["", "B1"]); // el de un enlace no sale
    expect(caja.querySelector("[data-desde-video]")!.textContent).toContain(ES("v2.b2.coste_nota"));
    await poner(caja.querySelector("#local-video")!, "B1");
    await poner(caja.querySelector("#local-nombre")!, "Mío");
    await act(async () => caja.querySelector<HTMLButtonElement>("[data-local-sacar]")!.click());
    await esperar(() => caja.querySelector("[data-analizando]"), "el paso 2");
    expect(pedidos.find((p) => p.url === "/api/estilos/local")).toMatchObject({ metodo: "POST", cuerpo: { bruto_id: "B1", nombre: "Mío" } });
    expect(pedidos.some((p) => p.url.startsWith("/api/estilos/enlace"))).toBe(false);
    expect(caja.querySelector("[data-confirmar-gasto]")).toBeNull();
    // Las fases son las de este camino: no se descarga ningún reel ni se escuchan sonidos ni se lee la letra.
    const fases = caja.querySelector("[data-analizando]")!.textContent!;
    for (const k of ["est3.fase_descargar", "est3.fase_sonidos", "est3.fase_letra"] as const) expect(fases).not.toContain(ES(k));
    for (const k of ["est3.fase_cortes", "est3.fase_probar"] as const) expect(fases).toContain(ES(k));
    expect(caja.querySelector("[data-analizando] [aria-current=step]")!.textContent).toContain(ES("est3.fase_cortes"));
  });
});
