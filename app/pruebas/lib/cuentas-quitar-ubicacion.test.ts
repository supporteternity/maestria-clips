// @vitest-environment jsdom
// Prueba real 20-dic: en Cuentas · Ubicación, cada ubicación tiene «Quitar», que pide confirmar en la fila y llama a
// DELETE /api/ubicaciones/:id; «Cancelar» no borra nada.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir, type ClaveTexto } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});
const DATOS: Record<string, unknown> = {
  "/api/cuentas": { cuentas: [] },
  "/api/ubicaciones": { ubicaciones: [{ id: "U1", ciudad: "Madrid", estado: null, pais: "España", codigo: null, latitud: null, longitud: null }] },
  "/api/marca": { ubicacion_defecto_id: null },
};
vi.mock("@/componentes/useCarga", () => ({
  useCarga: (ruta: string) => ({ carga: { cargando: false, datos: DATOS[ruta] }, recargar: () => undefined, refrescar: () => undefined }),
}));
const llamadas: { ruta: string; metodo?: string; cuerpo?: unknown }[] = [];
vi.mock("@/lib/llamar", () => ({
  llamar: async (ruta: string, o?: { metodo?: string; cuerpo?: unknown }) => {
    if (ruta === "/api/cuentas" && o?.metodo === "POST") {
      llamadas.push({ ruta, metodo: o.metodo, cuerpo: o.cuerpo });
      return { datos: { cuenta: { usuario: "mi.marca" } }, error: null };
    }
    llamadas.push({ ruta, metodo: o?.metodo });
    return { datos: {}, error: null };
  },
}));

const { ACuentas } = await import("@/componentes/ACuentas");
let raiz: Root | null = null;

afterEach(() => {
  act(() => raiz?.unmount());
  raiz = null;
  llamadas.length = 0;
  document.body.innerHTML = "";
});

function montar() {
  const caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  act(() => raiz!.render(createElement(ACuentas)));
  return caja;
}
const boton = (c: HTMLElement, texto: string) => [...c.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;

describe("Cuentas · quitar una ubicación", () => {
  it("las ubicaciones viven en su pestaña: al elegirla se ven y las cuentas se ocultan", () => {
    const c = montar();
    const panel = c.querySelector("#cue-panel-ubicaciones") as HTMLElement;
    expect(panel.hidden).toBe(true);
    act(() => (c.querySelector("#cue-pestana-ubicaciones") as HTMLButtonElement).click());
    expect(panel.hidden).toBe(false);
    expect((c.querySelector("#cue-panel-cuentas") as HTMLElement).hidden).toBe(true);
    expect(c.querySelector("#cue-pestana-ubicaciones")!.getAttribute("aria-selected")).toBe("true");
  });

  it("pide confirmar en la fila y llama a DELETE", async () => {
    const c = montar();
    expect(c.textContent).toContain("Tus ubicaciones");
    act(() => boton(c, "Quitar")!.click());
    expect(c.textContent).toContain("¿Quitar Madrid, España? Las cuentas que la usan pasan a la de la marca.");
    expect(llamadas).toEqual([]);
    await act(async () => boton(c, "Sí, quitar")!.click());
    expect(llamadas).toEqual([{ ruta: "/api/ubicaciones/U1", metodo: "DELETE" }]);
    expect(c.textContent).toContain("Madrid, España quitada.");
  });

  it("«Cancelar» vuelve atrás sin borrar", () => {
    const c = montar();
    act(() => boton(c, "Quitar")!.click());
    act(() => boton(c, "Cancelar")!.click());
    expect(boton(c, "Sí, quitar")).toBeUndefined();
    expect(llamadas).toEqual([]);
  });
});

describe("Cuentas · «Conectar cuenta»", () => {
  it("abre la ventana de 3 pasos, manda red, usuario y código de Zernio, y al terminar se cierra con el aviso", async () => {
    const c = montar();
    act(() => (c.querySelector("button[data-conectar]") as HTMLButtonElement).click());
    const ventana = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(ventana.textContent).toContain("Conectar una cuenta");
    const escribir = (el: HTMLInputElement, v: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    act(() => escribir(ventana.querySelector('input[placeholder="@tu_marca"]') as HTMLInputElement, "@mi.marca"));
    act(() => escribir(ventana.querySelector("#conectar-zernio") as HTMLInputElement, " acc_123 "));
    expect(ventana.querySelector('[aria-current="step"]')).toBeNull(); // los 3 pasos hechos
    await act(async () => (ventana.querySelector("form") as HTMLFormElement).requestSubmit());
    expect(llamadas).toEqual([{ ruta: "/api/cuentas", metodo: "POST", cuerpo: { red: "instagram", usuario: "mi.marca", zernio_cuenta_id: "acc_123" } }]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(c.textContent).toContain("@mi.marca añadida.");
  });
});
