// @vitest-environment jsdom
// Diseño 2026-12-18 §1.3: la misma caja de confirmar gasto para buscar, texto del reel y clonar.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CConfirmarGasto, type PropsConfirmarGasto } from "@/componentes/CConfirmarGasto";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

let raiz: Root;
let caja: HTMLDivElement;
beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  raiz.unmount();
  caja.remove();
});

function pintar(extra: Partial<PropsConfirmarGasto> = {}) {
  const props: PropsConfirmarGasto = { titulo: "Buscar los virales de @rival", coste: 1, avisos: [], requiereExtra: false, alConfirmar: vi.fn(), alCancelar: vi.fn(), ...extra };
  flushSync(() => raiz.render(createElement(ProveedorIdioma, null, createElement(CConfirmarGasto, props))));
  return props;
}
const botones = () => [...caja.querySelectorAll("button")];
const boton = (texto: string) => botones().find((b) => b.textContent?.includes(texto));

describe("CConfirmarGasto", () => {
  it("es un diálogo con el foco en el título y «1 crédito» sin extra", () => {
    pintar();
    const dialogo = caja.querySelector('[role="dialog"]');
    expect(dialogo?.getAttribute("aria-label")).toBe("Buscar los virales de @rival");
    expect(document.activeElement?.textContent).toContain("Buscar los virales de @rival");
    expect(caja.textContent).toContain("1 crédito");
    expect(caja.textContent).not.toContain("Hasta");
  });

  it("con costeExtraMax dice «Hasta 3 + 36 créditos», la estimación, lo que queda y «¿Qué hará?» plegado", () => {
    pintar({ coste: 3, costeExtraMax: 36, estimacion: "Lo normal: 3", quedan: 40, queHara: "Se traerán sus reels." });
    expect(caja.textContent).toContain("Hasta 3 + 36 créditos");
    expect(caja.textContent).toContain("Lo normal: 3");
    expect(caja.textContent).toContain("Te quedan 40 este mes");
    const detalles = caja.querySelector("details");
    expect(detalles?.open).toBe(false);
    expect(detalles?.querySelector("summary")?.textContent).toBe("¿Qué hará?");
  });

  it("varios créditos sin extra: «5 créditos»", () => {
    pintar({ coste: 5 });
    expect(caja.textContent).toContain("5 créditos");
  });

  it("Cancelar y Esc llaman a alCancelar", () => {
    const p = pintar();
    boton("Cancelar")!.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(p.alCancelar).toHaveBeenCalledTimes(2);
  });

  it("sin requiereExtra solo hay un sí (sin tope); con requiereExtra sale el segundo botón con confirmar_tope", () => {
    const p = pintar({ avisos: ["Llevas 38 de 40 créditos."] });
    expect(boton("aunque pase mi tope")).toBeUndefined();
    boton("Sí")!.click();
    expect(p.alConfirmar).toHaveBeenLastCalledWith(false);

    const q = pintar({ requiereExtra: true, avisos: ["Superarías tu tope."] });
    expect(caja.textContent).toContain("Superarías tu tope.");
    boton("Sí, aunque pase mi tope")!.click();
    expect(q.alConfirmar).toHaveBeenLastCalledWith(true);
  });

  it("acepta la etiqueta del sí («Sí, buscar») y desactiva los botones mientras envía", () => {
    pintar({ etiquetaConfirmar: "Sí, buscar", enviando: true });
    expect(boton("Sí, buscar")?.disabled).toBe(true);
    expect(boton("Cancelar")?.disabled).toBe(true);
  });
});
