// @vitest-environment jsdom
// T10 (diseño 2026-12-18 §1.7 y §8): /estilos?estilo=<id> abre la ficha de ese estilo (front fácil: la ventana de su ficha,
// con el foco dentro, y su tarjeta marcada). Un id desconocido o de otra marca deja la lista normal.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilos } from "@/componentes/EEstilos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const ESTILO = (id: string) => ({ id, nombre: `Estilo ${id}`, motor: "reelkit", estado: "validado", validado_en: "2026-12-10T10:00:00Z", creado_en: "x" });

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
    if (ruta.endsWith("/api/estilos/carpetas")) return json({ central: false, carpetas: [], rotos: [], puede: { publicar_cliente: false, publicar_global: false } });
    if (ruta.endsWith("/api/estilos")) return json({ estilos: [ESTILO("E1"), ESTILO("E2")] });
    return json({});
  }));
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos))));
  await esperar(() => caja.querySelector("[data-estilo-tarjeta=E2]"), "lista");
}
const tarjeta = (id: string) => caja.querySelector(`[data-estilo-tarjeta=${id}]`) as HTMLButtonElement;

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

describe("EEstilos con ?estilo=", () => {
  it("abre la ficha de ese estilo: su ventana con el foco dentro y su tarjeta marcada", async () => {
    await pintar("/estilos?estilo=E2");
    await esperar(() => document.querySelector("[data-detalle-estilo=E2]"), "ficha abierta");
    const ficha = document.querySelector("[data-detalle-estilo=E2]")!;
    expect(ficha.getAttribute("role")).toBe("dialog");
    expect(ficha.contains(document.activeElement)).toBe(true);
    expect(tarjeta("E2").getAttribute("aria-current")).toBe("true");
    expect(tarjeta("E1").getAttribute("aria-current")).toBeNull();
  });

  it("con un id desconocido enseña la lista normal", async () => {
    await pintar("/estilos?estilo=OTRA");
    expect(document.querySelector("[data-detalle-estilo]")).toBeNull();
    expect(caja.querySelectorAll("[data-estilo-tarjeta][aria-current]")).toHaveLength(0);
    expect(tarjeta("E1")).not.toBeNull();
  });
});
