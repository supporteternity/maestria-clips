// @vitest-environment jsdom
// U1 · V2-FR-006: tras entrar sin red (POST /api/sesion con `sin_red: true`) la app lo dice: trabajas en local con tu último
// cliente y rol, lo del central se sube al volver la red y, para recuperarlo, hay que salir y entrar con red. La marca va en
// sessionStorage (como el aviso de la meta): dura lo que la sesión del navegador y «Salir» la quita.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(), usePathname: () => "/", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CabeceraVista, CLAVE_ENTRADA_SIN_RED, anotarEntradaSinRed } = await import("@/componentes/Cabecera");
const { FormCuenta } = await import("@/componentes/Onboarding");
const { traducir } = await import("@/i18n/textos");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1]) => traducir("es", k);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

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
const poner = (el: HTMLInputElement, valor: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  sessionStorage.clear();
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("anotarEntradaSinRed", () => {
  it("con sin_red la anota; entrando con red la quita", () => {
    anotarEntradaSinRed(sessionStorage, true);
    expect(sessionStorage.getItem(CLAVE_ENTRADA_SIN_RED)).toBe("1");
    anotarEntradaSinRed(sessionStorage, false);
    expect(sessionStorage.getItem(CLAVE_ENTRADA_SIN_RED)).toBeNull();
  });
});

describe("FormCuenta · entrar sin red", () => {
  async function entrar(respuesta: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (u: RequestInfo | URL, init?: RequestInit) =>
        String(u) === "/api/sesion" && init?.method === "POST" ? json(respuesta) : json({ error: { codigo: "no_encontrado", mensaje: "no" } }, 404),
      ),
    );
    const alEntrar = vi.fn();
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(FormCuenta, { central: true, alEntrar, alOlvidar: () => {} }))));
    await poner(caja.querySelector("input#email") as HTMLInputElement, "m@x.test");
    await poner(caja.querySelector("input#contrasena") as HTMLInputElement, "contrasena-larga");
    await act(async () => caja.querySelector("form")!.requestSubmit());
    await esperar(() => alEntrar.mock.calls.length > 0, "la entrada");
  }

  it("guarda la marca si la respuesta trae sin_red: true", async () => {
    await entrar({ creada: false, persona: { id: "P1" }, sin_red: true });
    expect(sessionStorage.getItem(CLAVE_ENTRADA_SIN_RED)).toBe("1");
  });

  it("entrando con red quita una marca vieja", async () => {
    sessionStorage.setItem(CLAVE_ENTRADA_SIN_RED, "1");
    await entrar({ creada: false, persona: { id: "P1" } });
    expect(sessionStorage.getItem(CLAVE_ENTRADA_SIN_RED)).toBeNull();
  });
});

describe("CabeceraVista · aviso de entrada sin red", () => {
  async function pintar(sesion: boolean) {
    vi.stubGlobal("fetch", vi.fn(async (u: RequestInfo | URL) => (String(u) === "/api/marca/publica" ? json({ tiene_logo: false }) : json({ error: { codigo: "no_encontrado", mensaje: "no" } }, 404))));
    const estado = { sesion, nombre: "Hugo", email: "m@x.test", errores: 0, rol: "clipper" as const };
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta: "/", estado }, createElement("p", null, "C")))));
    for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
  }

  it("con la marca y sesión abierta, lo dice (último cliente y rol, se sube al volver, salir y entrar con red)", async () => {
    sessionStorage.setItem(CLAVE_ENTRADA_SIN_RED, "1");
    await pintar(true);
    const aviso = caja.querySelector("[data-entrada-sin-red]");
    expect(aviso).not.toBeNull();
    expect(aviso!.getAttribute("role")).toBe("status");
    expect(aviso!.textContent).toBe(ES("v2.e1.entrada_sin_red"));
    expect(ES("v2.e1.entrada_sin_red")).toMatch(/último cliente y rol/);
    expect(ES("v2.e1.entrada_sin_red")).toMatch(/sal y vuelve a entrar con red/i);
    expect(traducir("en", "v2.e1.entrada_sin_red")).not.toBe(ES("v2.e1.entrada_sin_red"));
  });

  it("sin la marca no sale", async () => {
    await pintar(true);
    expect(caja.querySelector("[data-entrada-sin-red]")).toBeNull();
  });

  it("sin sesión no sale aunque quede la marca", async () => {
    sessionStorage.setItem(CLAVE_ENTRADA_SIN_RED, "1");
    await pintar(false);
    expect(caja.querySelector("[data-entrada-sin-red]")).toBeNull();
  });

  it("sale en cuanto el formulario avisa de la sesión (sin cambiar de pantalla)", async () => {
    await pintar(true);
    expect(caja.querySelector("[data-entrada-sin-red]")).toBeNull();
    sessionStorage.setItem(CLAVE_ENTRADA_SIN_RED, "1");
    const { avisarSesion } = await import("@/componentes/Cabecera");
    await act(async () => avisarSesion());
    await esperar(() => caja.querySelector("[data-entrada-sin-red]"), "el aviso");
  });
});
