// @vitest-environment jsdom
// C5 (v2): Estilos en modo central como la maqueta v2 (V.estilos): las carpetas van arriba y un solo botón
// «Añadir nuevo estilo de edición» abre copiar desde un enlace y añadir estilo. En modo local nada cambia.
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

describe("EEstilos en modo central (C5)", () => {
  it("las carpetas van arriba y copiar/añadir quedan tras un solo botón", async () => {
    await pintar(falso(true));
    await esperar(() => titulo(ES("v2.f7.titulo")) && titulo(ES("e.est_lista")) && caja.textContent?.includes("Explosivo"), "carpetas y lista");
    // Sin abrir el botón no se ven los dos bloques.
    expect(titulo(ES("enl.titulo"))).toBeNull();
    expect(titulo(ES("e.add_titulo"))).toBeNull();
    const b = boton(ES("v2.c5.anadir"));
    expect(b).not.toBeNull();
    expect(b!.getAttribute("aria-expanded")).toBe("false");
    // Las carpetas, antes que la lista propia.
    expect(antes(titulo(ES("v2.f7.titulo"))!, titulo(ES("e.est_lista"))!)).toBe(true);
    await act(async () => b!.click());
    expect(b!.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(b!.getAttribute("aria-controls")!);
    expect(panel).not.toBeNull();
    expect(panel!.getAttribute("aria-label")).toBe(ES("v2.c5.panel"));
    expect(panel!.contains(titulo(ES("enl.titulo")))).toBe(true);
    expect(panel!.contains(titulo(ES("e.add_titulo")))).toBe(true);
    // El panel sale debajo de la cabecera de carpetas, antes de «Tus estilos».
    expect(antes(b!, panel!)).toBe(true);
    expect(antes(panel!, titulo(ES("e.est_lista"))!)).toBe(true);
    await act(async () => b!.click());
    expect(titulo(ES("enl.titulo"))).toBeNull();
  });

  it("en modo local no hay botón y los dos bloques siguen a la vista, como en la v1", async () => {
    await pintar(falso(false));
    await esperar(() => titulo(ES("enl.titulo")) && titulo(ES("e.add_titulo")), "los dos bloques");
    expect(boton(ES("v2.c5.anadir"))).toBeNull();
    expect(titulo(ES("v2.f7.titulo"))).toBeNull();
  });

  it("si /api/estilos/carpetas falla, se porta como en local (los bloques no se pierden)", async () => {
    await pintar(falso("fallo"));
    await esperar(() => titulo(ES("enl.titulo")) && titulo(ES("e.add_titulo")), "los dos bloques");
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
