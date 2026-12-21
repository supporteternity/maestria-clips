// @vitest-environment jsdom
// Auditoría 20-dic: «Mis brutos» del usuario (Hugo) salía en blanco si el central respondía 409 (sin cliente elegido) o
// 404 (modo local). En su pantalla propia se explica qué pasa; dentro de Vídeos la sección sigue sin salir.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TEXTOS } from "@/i18n/textos";

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { BrutosCliente } = await import("@/componentes/BVideos");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement | null = null;
afterEach(() => {
  act(() => raiz?.unmount());
  caja?.remove();
  vi.unstubAllGlobals();
});

async function pintar(estado: number, codigo: string, props: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { codigo, mensaje: "x" } }), { status: estado, headers: { "content-type": "application/json" } })));
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(BrutosCliente, props))));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  return caja.textContent ?? "";
}

describe("«Mis brutos» sin cliente o sin central", () => {
  it("en su pantalla propia, con 409 explica que falta elegir cliente (no se queda en blanco)", async () => {
    expect(await pintar(409, "sin_cliente", { pantallaPropia: true })).toContain(TEXTOS.es["v2.f4a.brutos_sin_cliente"]);
  });
  it("en su pantalla propia, con 404 explica que hace falta el servidor central", async () => {
    expect(await pintar(404, "sin_central", { pantallaPropia: true })).toContain(TEXTOS.es["v2.f4a.brutos_solo_central"]);
  });
  it("dentro de Vídeos (sin pantallaPropia) la sección sigue sin salir", async () => {
    expect(await pintar(409, "sin_cliente", {})).toBe("");
  });
  it("en modo local no llama al central (sin 404 en la consola) y en su pantalla explica que hace falta", async () => {
    const pedidas: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      pedidas.push(String(url));
      return new Response(JSON.stringify({ hay_cuenta: true, sesion_abierta: true }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(BrutosCliente, { pantallaPropia: true }))));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(pedidas.some((u) => u.includes("/api/central/brutos-enlace"))).toBe(false);
    expect(caja.textContent).toContain(TEXTOS.es["v2.f4a.brutos_solo_central"]);
  });
  it("los textos nuevos están en español y en inglés", () => {
    for (const k of ["v2.f4a.brutos_sin_cliente", "v2.f4a.brutos_solo_central"] as const) {
      expect(TEXTOS.es[k]).toBeTruthy();
      expect(TEXTOS.en[k]).toBeTruthy();
    }
  });
});
