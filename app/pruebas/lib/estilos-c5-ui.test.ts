// @vitest-environment jsdom
// C5 (v2), rehecho en el front fácil (Fase 5, maqueta v3): copiar el estilo de un reel va siempre arriba; subir archivos de
// estilo y, en modo central, las carpetas van en «Más opciones», al final.
// También: mientras «Tus estilos» carga, se dice con texto visible (no solo tarjetas vacías).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilos } from "@/componentes/EEstilos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

const ESTILO = { id: "E1", nombre: "Explosivo", motor: "reelkit", estado: "validado", validado_en: "2026-12-10T10:00:00Z" };
const CARPETAS = (central: boolean) => ({
  central,
  carpetas: [{ ruta: "Viral", nombre: "Viral", estilos: [], subcarpetas: [], total: 0 }],
  rotos: [],
  puede: { publicar_cliente: true, publicar_global: false },
});

function falso(central: boolean | "fallo", { listaLenta = false } = {}) {
  return vi.fn(async (url: string) => {
    if (url.endsWith("/api/estilos/carpetas")) return central === "fallo" ? json({ error: { codigo: "x", mensaje: "x" } }, 500) : json(CARPETAS(central));
    if (url.endsWith("/api/estilos")) {
      if (listaLenta) return new Promise<Response>(() => {});
      return json({ estilos: [ESTILO] });
    }
    return json({});
  });
}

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
const titulo = (texto: string) => [...caja.querySelectorAll("h2")].find((h) => h.textContent?.trim() === texto) ?? null;
/** a va antes que b en el documento. */
const antes = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

async function pintar(f: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", f);
  await act(async () => {
    raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos)));
  });
}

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

describe("EEstilos (front fácil, Fase 5): copiar arriba, «Tus estilos» y «Más opciones» al final", () => {
  const masOpciones = () => caja.querySelector("details[data-mas-opciones]");
  it("en modo central: copiar un reel arriba; carpetas y subir archivos de estilo en «Más opciones»", async () => {
    await pintar(falso(true));
    await esperar(() => titulo(ES("v2.f7.titulo")) && titulo(ES("e.est_lista")) && caja.textContent?.includes("Explosivo"), "carpetas y lista");
    const copiar = titulo(ES("est3.accion_titulo"))!;
    expect(copiar).not.toBeNull();
    expect(antes(copiar, titulo(ES("e.est_lista"))!)).toBe(true);
    expect(antes(titulo(ES("e.est_lista"))!, masOpciones()!)).toBe(true);
    expect(masOpciones()!.contains(titulo(ES("v2.f7.titulo")))).toBe(true);
    expect(masOpciones()!.contains(titulo(ES("e.add_titulo")))).toBe(true);
    // El botón de C5 ya no hace falta: copiar está siempre a la vista.
    expect(boton(ES("v2.c5.anadir"))).toBeNull();
  });

  it("en modo local: lo mismo sin carpetas", async () => {
    await pintar(falso(false));
    await esperar(() => titulo(ES("est3.accion_titulo")) && titulo(ES("e.add_titulo")), "los dos bloques");
    expect(masOpciones()!.contains(titulo(ES("e.add_titulo")))).toBe(true);
    expect(titulo(ES("v2.f7.titulo"))).toBeNull();
  });

  it("si /api/estilos/carpetas falla, copiar y añadir no se pierden", async () => {
    await pintar(falso("fallo"));
    await esperar(() => titulo(ES("est3.accion_titulo")) && titulo(ES("e.add_titulo")), "los dos bloques");
  });
});

describe("EEstilos: carga de «Tus estilos»", () => {
  it("mientras carga lo dice con texto visible, no solo con tarjetas vacías", async () => {
    await pintar(falso(false, { listaLenta: true }));
    await esperar(() => caja.querySelector("[role=status]"), "la carga");
    const estado = caja.querySelector("[role=status]")!;
    const visible = [...estado.querySelectorAll("*")].find((n) => n.textContent === ES("v2.c5.cargando") && !n.className.includes("sr-only"));
    expect(visible).toBeTruthy();
    // En móvil (375 px) no se apilan tres tarjetas vacías: las otras dos solo salen desde sm.
    const esqueletos = [...estado.querySelectorAll(".esqueleto")];
    expect(esqueletos.filter((n) => !n.className.includes("hidden")).length).toBe(1);
  });
});
