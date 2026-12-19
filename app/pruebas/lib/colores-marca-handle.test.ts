// @vitest-environment jsdom
// Diseño 2026-12-18 marca-y-versiones §2: el @usuario de la marca se pide en «Colores de la marca» (GColoresMarca), con
// la regla del handle del carrusel y sus textos en español e inglés. B5 (revisión 2026-12-18): el campo se prueba montando
// el componente, no buscando texto en su código.
import { afterEach, describe, it, expect, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { GColoresMarca } = await import("@/componentes/GColoresMarca");
const { TEXTOS } = await import("@/i18n/textos");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});

let enviados: unknown[] = [];
async function pintar() {
  enviados = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PUT") enviados.push(JSON.parse(String(init.body)));
      return json({ branding: null });
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(GColoresMarca))));
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
}

async function escribir(el: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const handle = () => caja.querySelector<HTMLInputElement>('input[aria-describedby="brand-handle-ayuda"]')!;
const guardar = () => caja.querySelector<HTMLButtonElement>('button[type="submit"]')!;

describe("@usuario en Colores de la marca", () => {
  it("textos en español y en inglés", () => {
    const es = TEXTOS.es as Record<string, string>, en = TEXTOS.en as Record<string, string>;
    for (const k of ["brand.handle", "brand.handle_ayuda", "brand.handle_mal"]) {
      expect(es[k], `es ${k}`).toBeTruthy();
      expect(en[k], `en ${k}`).toBeTruthy();
      expect(en[k]).not.toBe(es[k]);
    }
    expect(es["brand.handle_ayuda"]).toMatch(/Carruseles/);
    // D4 del dueño (18-dic): la letra de la marca va a los subtítulos y a los titulares de cualquier estilo.
    expect(es["brand.letra_ayuda"]).toMatch(/subtítulos/);
    expect(es["brand.letra_ayuda"]).toMatch(/titulares/);
    expect(es["brand.letra_ayuda"]).not.toMatch(/letra de cada estilo/);
    expect(en["brand.letra_ayuda"]).toMatch(/captions/);
    expect(en["brand.letra_ayuda"]).toMatch(/headlines/);
    expect(en["brand.letra_ayuda"]).not.toMatch(/each style's font/);
  });

  it("sin @ el campo queda inválido y Guardar se desactiva; con @ vuelve a valer", async () => {
    await pintar();
    expect(guardar().disabled).toBe(false);
    await escribir(handle(), "mimarca");
    expect(handle().getAttribute("aria-invalid")).toBe("true");
    expect(guardar().disabled).toBe(true);
    await escribir(handle(), "@mimarca");
    expect(handle().hasAttribute("aria-invalid")).toBe(false);
    expect(guardar().disabled).toBe(false);
  });

  it("al guardar, el @ vacío va como null y con espacios va recortado", async () => {
    await pintar();
    const guardarCon = async (valor: string) => {
      await escribir(handle(), valor);
      await act(async () => caja.querySelector<HTMLFormElement>("form")!.requestSubmit());
      for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
      return (enviados.at(-1) as { branding: { handle: string | null } }).branding.handle;
    };
    expect(await guardarCon("")).toBeNull();
    expect(await guardarCon("  @x  ")).toBe("@x");
  });
});
