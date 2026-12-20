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
const llamadas: { ruta: string; metodo?: string }[] = [];
vi.mock("@/lib/llamar", () => ({
  llamar: async (ruta: string, o?: { metodo?: string }) => {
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
