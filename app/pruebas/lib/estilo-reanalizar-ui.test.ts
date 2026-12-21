// @vitest-environment jsdom
// Fase 7 · réplica fiel: «Volver a analizar (gratis)» en el origen del estilo (solo con el reel guardado) → POST
// /reanalizar → sigue el trabajo; y en Comparar, la línea del límite de la copia (es y en). fetch falso: nada real.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EOrigenEstilo } from "@/componentes/EOrigenEstilo";
import { EComparar } from "@/componentes/EComparar";
import { traducir } from "@/i18n/textos";
import type { EstiloLista } from "@/lib/edicion-ui";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORIGEN = { url: "https://www.instagram.com/reel/X/", copiado: [], aproximado: [], no_copiado: [] };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; metodo: string }[];

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  pedidos = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    pedidos.push({ url, metodo: init?.method ?? "GET" });
    if (url === "/api/estilos/E1/reanalizar") return json({ trabajo_id: "T1" }, 202);
    if (url === "/api/trabajos/T1") return json({ id: "T1", tipo: "estilo_enlace", estado: "hecho", progreso: 1, paso: "terminado", resultado: { datos: { estilo_id: "E1" } } });
    if (url === "/api/clips") return json({ clips: [] });
    if (url === "/api/brutos") return json({ brutos: [] });
    return json({});
  }));
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 400; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const pintarOrigen = (props: object) => act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EOrigenEstilo, { origen: ORIGEN, ...props } as never))));

describe("Volver a analizar (gratis)", () => {
  it("solo con el reel guardado y el id del estilo", async () => {
    await pintarOrigen({ estiloId: "E1" });
    expect(boton("Volver a analizar (gratis)")).toBeNull();
    await pintarOrigen({ origen: { ...ORIGEN, reel_guardado: true } });
    expect(boton("Volver a analizar (gratis)")).toBeNull();
    await pintarOrigen({ origen: { ...ORIGEN, reel_guardado: true }, estiloId: "E1" });
    expect(boton("Volver a analizar (gratis)")).not.toBeNull();
    expect(caja.textContent).toContain("0 créditos");
  });

  it("pide POST /reanalizar, sigue el trabajo y avisa al terminar", async () => {
    const alCambiar = vi.fn();
    await pintarOrigen({ origen: { ...ORIGEN, reel_guardado: true }, estiloId: "E1", alCambiar });
    await act(async () => boton("Volver a analizar (gratis)")!.click());
    expect(pedidos).toContainEqual({ url: "/api/estilos/E1/reanalizar", metodo: "POST" });
    await esperar(() => caja.textContent?.includes(traducir("es", "enl.reanalizado")), "el aviso de hecho");
    expect(alCambiar).toHaveBeenCalled();
  });
});

describe("Comparar: el límite de la copia", () => {
  const ESTILO = { id: "E1", nombre: "Copiado", motor: "reelkit", estado: "borrador", validado_en: null, creado_en: "2026-12-01T00:00:00Z", origen: ORIGEN } as unknown as EstiloLista;
  it.each(["es", "en"] as const)("en %s", async (idioma) => {
    localStorage.setItem("mclips_idioma", idioma);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EComparar, { estilo: ESTILO, alCambiar: () => {} }))));
    await esperar(() => caja.querySelector("[data-limite-copia]")?.textContent === traducir(idioma, "enl.limite_copia"), "la línea del límite");
  });
});
