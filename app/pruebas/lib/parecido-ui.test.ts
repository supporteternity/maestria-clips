// @vitest-environment jsdom
// Fase 7 · R8 en Comparar: «72 % parecido» con una barra por aspecto, «Calculando el parecido…» sin nota, y «Afinar» con
// su caja (1 llamada a tu Claude · 0 créditos) → POST /afinar con el token → la prueba nueva. fetch falso: nada real.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EParecido } from "@/componentes/EComparar";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const PARECIDO = { nota: 72, por_aspecto: { ritmo: 90, subtitulos: 40, color: 30, sonidos: null, zooms: 85 }, afinable: ["subtitulos"], cuenta_color: false };
const PREVIA = { que_pasara: "1 llamada a tu Claude · 0 créditos. Claude vuelve a mirar solo subtítulos…", aspectos: ["subtitulos"], avisos: [], token_confirmacion: "conf_A", requiere_confirmacion_extra: false };

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; metodo: string; cuerpo: unknown }[];
let estados: unknown[];

function falso() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? "GET";
    pedidos.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === "/api/estilos/E1/parecido") return json(estados.length > 1 ? estados.shift() : estados[0]);
    if (url === "/api/estilos/E1/afinar/vista-previa") return json(PREVIA);
    if (url === "/api/estilos/E1/afinar") return json({ trabajo_id: "T9" }, 202);
    if (url === "/api/trabajos/T9") return json({ id: "T9", tipo: "estilo_afinar", estado: "hecho", progreso: 1, paso: "terminado", resultado: { datos: { cambiados: ["look.caption.y"], descartados: [], prueba_trabajo_id: "T10" } } });
    return json({});
  });
}

async function esperar(condicion: () => unknown, que: string, veces = 400) {
  for (let i = 0; i < veces; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
const pintar = (alCambiar: () => void = () => {}) => act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EParecido, { estiloId: "E1", probando: false, alCambiar }))));

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  pedidos = [];
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("EParecido", () => {
  it("con nota: el porcentaje grande, una barra por aspecto, el color que no cuenta y los sonidos sin medir", async () => {
    estados = [{ disponible: true, calculando: false, parecido: PARECIDO }];
    vi.stubGlobal("fetch", falso());
    await pintar();
    await esperar(() => caja.querySelector("[data-nota]"), "la nota");
    expect(caja.querySelector("[data-nota]")!.textContent).toBe(ES("parecido.nota", { n: 72 }));
    const filas = [...caja.querySelectorAll("[data-aspecto]")];
    expect(filas.map((f) => f.getAttribute("data-aspecto"))).toEqual(["ritmo", "subtitulos", "color", "sonidos", "zooms"]);
    expect(filas[0].textContent).toContain(ES("parecido.valor", { n: 90 }));
    expect(filas[1].hasAttribute("data-afinable")).toBe(true);
    expect(filas[0].hasAttribute("data-afinable")).toBe(false);
    expect(filas[2].textContent).toContain(ES("parecido.no_cuenta"));
    expect(filas[3].textContent).toContain(ES("parecido.sin_medir"));
    expect(caja.querySelector<HTMLElement>("[data-aspecto=subtitulos] .parecido-barra > span")!.style.width).toBe("40%");
    expect(caja.textContent).toContain(ES("parecido.color_marca"));
    expect(boton(ES("parecido.afinar"))).not.toBeNull();
  });

  it("sin nota todavía: «Calculando el parecido…» y vuelve a mirar hasta que llega", async () => {
    estados = [{ disponible: true, calculando: true, parecido: null }, { disponible: true, calculando: false, parecido: PARECIDO }];
    vi.stubGlobal("fetch", falso());
    await pintar();
    await esperar(() => caja.querySelector("[role=status]"), "el aviso");
    expect(caja.textContent).toContain(ES("parecido.calculando"));
    expect(boton(ES("parecido.afinar"))).toBeNull();
    await esperar(() => caja.querySelector("[data-nota]"), "la nota tras volver a mirar", 1000); // mira cada 3 s
  });

  it("Afinar: caja con 1 llamada a tu Claude · 0 créditos; cancelar no gasta; sí → POST con el token y sigue la prueba nueva", async () => {
    estados = [{ disponible: true, calculando: false, parecido: PARECIDO }];
    vi.stubGlobal("fetch", falso());
    const alCambiar = vi.fn();
    await pintar(alCambiar);
    await esperar(() => boton(ES("parecido.afinar")), "el botón Afinar");
    await act(async () => boton(ES("parecido.afinar"))!.click());
    await esperar(() => caja.querySelector("[data-confirmar-gasto]"), "la caja");
    const caja1 = caja.querySelector("[data-confirmar-gasto]")!;
    expect(caja1.textContent).toContain(ES("parecido.una_llamada"));
    expect(caja1.textContent).toContain(ES("b.comp2.creditos", { n: 0 }));
    expect(caja1.textContent).toContain(ES("parecido.afinar_titulo", { aspectos: ES("parecido.subtitulos") }));
    await act(async () => boton(ES("b.comp2.cancelar"))!.click());
    expect(pedidos.some((p) => p.url === "/api/estilos/E1/afinar")).toBe(false);

    await act(async () => boton(ES("parecido.afinar"))!.click());
    await esperar(() => boton(ES("parecido.afinar_si")), "la caja otra vez");
    await act(async () => boton(ES("parecido.afinar_si"))!.click());
    await esperar(() => caja.textContent?.includes(ES("parecido.afinado", { n: 1 })), "afinado y probándose otra vez");
    expect(pedidos.some((p) => p.url === "/api/trabajos/T9")).toBe(true);
    expect(pedidos.find((p) => p.url === "/api/estilos/E1/afinar")!.cuerpo).toEqual({ confirmar: true, token_confirmacion: "conf_A" });
    expect(alCambiar).toHaveBeenCalled();
    // Vuelve a leer el parecido al acabar (la prueba nueva lo recalcula).
    expect(pedidos.filter((p) => p.url === "/api/estilos/E1/parecido").length).toBeGreaterThan(1);
  });

  it("un estilo que no viene de un enlace: no pinta nada", async () => {
    estados = [{ disponible: false, calculando: false, parecido: null }];
    vi.stubGlobal("fetch", falso());
    await pintar();
    await esperar(() => pedidos.length, "la lectura");
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(caja.textContent).toBe("");
  });
});
