// @vitest-environment jsdom
// F7 (V2-FR-060), auditoría 16-dic §6 «Pantalla Estilos»: el bloque «Motores» de la maqueta v2 (columna izquierda, bajo
// las carpetas). Solo lectura: los motores que trae la app (los de motores/), con su nombre y para qué sirve.
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilosCarpetas, MOTORES_DE_LA_APP } from "@/componentes/EEstilosCarpetas";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CARPETA_MOTORES = path.resolve(__dirname, "../../../motores");
const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const CARPETAS = {
  central: true,
  carpetas: [{ ruta: "Viral", nombre: "Viral", estilos: [], subcarpetas: [], total: 0 }],
  rotos: [],
  puede: { publicar_cliente: false, publicar_global: false },
};

let raiz: Root;
let caja: HTMLDivElement;
beforeEach(() => {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

async function pintar(central: boolean) {
  const f = vi.fn(async () => json({ ...CARPETAS, central }));
  vi.stubGlobal("fetch", f);
  await act(async () => {
    raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilosCarpetas)));
  });
  for (let i = 0; i < 150 && !f.mock.calls.length; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
  await act(async () => new Promise((r) => setTimeout(r, 20)));
}

describe("bloque «Motores» de la pantalla Estilos", () => {
  it("la lista es la de los motores que trae la app (carpetas de motores/ con ejecutar.py)", () => {
    const reales = fs
      .readdirSync(CARPETA_MOTORES)
      .filter((d) => fs.existsSync(path.join(CARPETA_MOTORES, d, "ejecutar.py")))
      .sort();
    expect([...MOTORES_DE_LA_APP].sort()).toEqual(reales);
  });

  it("cada motor tiene su para qué en los dos idiomas", () => {
    for (const m of MOTORES_DE_LA_APP) {
      for (const idioma of ["es", "en"] as const) {
        const texto = traducir(idioma, `v2.f7.motor_${m}`);
        expect(texto, `${idioma} ${m}`).not.toBe(`v2.f7.motor_${m}`);
        expect(texto.length, `${idioma} ${m}`).toBeGreaterThan(10);
      }
    }
  });

  it("en modo central enseña los motores con su nombre y para qué sirven, sin botones", async () => {
    await pintar(true);
    const bloque = [...caja.querySelectorAll("section, nav, div")].find((n) => n.getAttribute("aria-labelledby") === "f7-motores");
    expect(bloque, "el bloque Motores").toBeTruthy();
    expect(caja.querySelector("#f7-motores")?.textContent).toBe(traducir("es", "v2.f7.motores"));
    for (const m of MOTORES_DE_LA_APP) {
      expect(bloque!.textContent).toContain(m);
      expect(bloque!.textContent).toContain(traducir("es", `v2.f7.motor_${m}`));
    }
    expect(bloque!.querySelectorAll("button, a, input, select").length).toBe(0);
  });

  it("en modo local no pinta nada", async () => {
    await pintar(false);
    expect(caja.textContent).toBe("");
  });
});
