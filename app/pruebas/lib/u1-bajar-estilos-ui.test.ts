// @vitest-environment jsdom
// U1 · V2-FR-060: tras «Bajar estilos del central», el aviso dice también los que llegaron rotos y los que no se pudieron
// bajar, cada uno con su motivo (POST /api/estilos/sincronizar ya los devuelve: `rotos` y `fallidos`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilosCarpetas } from "@/componentes/EEstilosCarpetas";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const CARPETAS = {
  central: true,
  carpetas: [{ ruta: "Viral", nombre: "Viral", estilos: [], subcarpetas: [], total: 0 }],
  rotos: [],
  puede: { publicar_cliente: false, publicar_global: false },
};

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
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;

async function bajar(resultado: unknown) {
  vi.stubGlobal("fetch", vi.fn(async (u: RequestInfo | URL) => (String(u) === "/api/estilos/sincronizar" ? json(resultado) : json(CARPETAS))));
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilosCarpetas))));
  await esperar(() => boton(ES("v2.f7.sincronizar")), "el botón de bajar");
  await act(async () => boton(ES("v2.f7.sincronizar"))!.click());
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("EEstilosCarpetas · aviso de «Bajar estilos del central»", () => {
  it("enseña los rotos y los fallidos con su motivo, además de bajados, al día y quitados", async () => {
    await bajar({
      bajados: ["A"],
      al_dia: 2,
      quitados: 1,
      rotos: [{ nombre: "Roto", motivos: ["spec.json no es válido.", "Falta muestra.mp4."] }],
      fallidos: [{ nombre: "Caído", motivo: "Sin conexión con el central." }],
    });
    await esperar(() => caja.textContent?.includes(ES("v2.f7.sincronizado", { bajados: 1, al_dia: 2, quitados: 1 })), "el resumen");
    const texto = caja.textContent ?? "";
    expect(texto).toContain(ES("v2.f7.sinc_rotos"));
    expect(texto).toContain(ES("v2.f7.roto", { nombre: "Roto", motivo: "spec.json no es válido. Falta muestra.mp4." }));
    expect(texto).toContain(ES("v2.f7.sinc_fallidos"));
    expect(texto).toContain(ES("v2.f7.roto", { nombre: "Caído", motivo: "Sin conexión con el central." }));
  });

  it("sin rotos ni fallidos (o si la API no los trae) solo el resumen", async () => {
    await bajar({ bajados: [], al_dia: 3, quitados: 0 });
    await esperar(() => caja.textContent?.includes(ES("v2.f7.sincronizado", { bajados: 0, al_dia: 3, quitados: 0 })), "el resumen");
    expect(caja.textContent).not.toContain(ES("v2.f7.sinc_rotos"));
    expect(caja.textContent).not.toContain(ES("v2.f7.sinc_fallidos"));
  });
});
