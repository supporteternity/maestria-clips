// @vitest-environment jsdom
// T10 (diseño 2026-12-18 §7.3): «Abrir en Guiones» lleva a /videos?guion=<id>#guiones y la biblioteca abre ese guion
// (elige su estructura en el árbol y enseña su texto). Un id que no está deja la biblioteca como siempre.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { PBiblioteca } from "@/componentes/PBiblioteca";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const E = (id: string) => ({ id, video_competencia_id: null, nombre: `Estructura ${id}`, pasos: [], creado_en: "2026-12-01T00:00:00Z" });
const G = (id: string, estructura_id: string | null, texto: string) => ({ id, estructura_id, tema: `Tema ${id}`, texto, version: 1, creado_en: "2026-12-01T00:00:00Z" });

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 150; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}

async function pintar(url: string) {
  history.replaceState(null, "", url);
  vi.stubGlobal("fetch", vi.fn(async (ruta: string) => {
    if (ruta === "/api/estructuras") return json({ estructuras: [E("S1"), E("S2")] });
    if (ruta === "/api/guiones") return json({ guiones: [G("G1", "S1", "Texto del primero"), G("G2", "S2", "Texto del segundo")] });
    return json({});
  }));
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(PBiblioteca))));
  await esperar(() => caja.querySelector("#bib7-e-S1"), "biblioteca");
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

describe("PBiblioteca con ?guion=", () => {
  it("abre la estructura del guion y su texto", async () => {
    await pintar("/videos?guion=G2#guiones");
    await esperar(() => caja.textContent?.includes("Texto del segundo"), "texto del guion");
    expect((caja.querySelector("#bib7-e-S2") as HTMLElement).hidden).toBe(false);
    expect((caja.querySelector("#bib7-e-S1") as HTMLElement).hidden).toBe(true);
  });

  it("T14: sigue llevando a Guiones mientras crece lo de arriba (listas que aún cargan) y para si la persona se mueve", async () => {
    const crecer: Array<() => void> = [];
    vi.stubGlobal("ResizeObserver", class { constructor(cb: () => void) { crecer.push(cb); } observe() {} disconnect() { crecer.length = 0; } });
    const ir = Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>;
    await pintar("/videos?guion=G2#guiones");
    await esperar(() => caja.textContent?.includes("Texto del segundo"), "texto del guion");
    const antes = ir.mock.calls.length;
    expect(antes).toBeGreaterThan(0);
    crecer.forEach((cb) => cb());
    expect(ir.mock.calls.length).toBe(antes + 1);
    window.dispatchEvent(new Event("wheel"));
    crecer.forEach((cb) => cb());
    expect(ir.mock.calls.length).toBe(antes + 1);
  });

  it("con un id que no está, la biblioteca queda como siempre (la primera estructura y nada abierto)", async () => {
    await pintar("/videos?guion=NO#guiones");
    expect((caja.querySelector("#bib7-e-S1") as HTMLElement).hidden).toBe(false);
    expect(caja.textContent).not.toContain("Texto del primero");
    expect(caja.textContent).not.toContain("Texto del segundo");
  });
});
