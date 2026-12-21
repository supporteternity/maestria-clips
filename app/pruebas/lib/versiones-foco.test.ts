// @vitest-environment jsdom
// FR-043 (fase C): al cerrar la confirmación de montar (hay páginas que contradicen lo dicho), el foco no se pierde.
// «No montar» (o un envío que falla) lo devuelve a «Editar con este estilo»; «Montar igualmente» lo lleva al título del trabajo.
// La pantalla Versiones de verdad, en jsdom, con fetch simulado: sin red, sin app y sin Claude.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const ESTILO = { id: "S1", nombre: "Estilo", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: ["producto"] };
const PAGINA = { id: "p1", nombre: "Ejemplo Pro", url: "https://www.ejemplo.com/precios", frase: "cuesta 5 euros", captura: true, contradice: true, explicacion: "La página dice 19 €." };

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

/** Respuestas de la API; `editar` cambia lo que responde POST /api/clips/C1/editar. */
function api(editar: () => Response) {
  return vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? "GET";
    if (url === "/api/clips") return json({ clips: [CLIP] });
    if (url === "/api/estilos") return json({ estilos: [ESTILO] });
    if (url === "/api/clips/C1/versiones") return json({ versiones: [] });
    if (url === "/api/clips/C1/paginas") return json({ paginas: [PAGINA], buscado_en: "2026-12-11T12:00:00Z" });
    if (url === "/api/clips/C1/editar" && metodo === "POST") return editar();
    if (url.startsWith("/api/trabajos/")) return json({ id: "T1", tipo: "reelkit", estado: "en_curso", progreso: 0.1, paso: null, resultado: null });
    return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
  });
}

let raiz: Root;
let caja: HTMLDivElement;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}

const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const EDITAR = traducir("es", "edi3.editar_con", { estilo: "Estilo" });

async function pintarYConfirmar(editar: () => Response) {
  vi.stubGlobal("fetch", api(editar));
  window.history.replaceState(null, "", "/versiones?clip=C1");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones))));
  // El clip elegido, el estilo y su página que contradice lo dicho.
  await esperar(() => boton(EDITAR) && !boton(EDITAR)!.disabled && caja.textContent?.includes("Ejemplo Pro"), "la pantalla con su página");
  boton(EDITAR)!.focus();
  await act(async () => boton(EDITAR)!.click());
  await esperar(() => caja.querySelector('[role="alertdialog"]'), "la confirmación");
  expect(document.activeElement?.textContent).toBe(traducir("es", "pag.no_montar"));
}

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("FR-043 · foco al cerrar la confirmación de montar", () => {
  it("«No montar» devuelve el foco a «Editar con este estilo» y no envía nada", async () => {
    const editar = vi.fn(() => json({ trabajo_id: "T1" }, 202));
    await pintarYConfirmar(editar);
    await act(async () => boton(traducir("es", "pag.no_montar"))!.click());
    await esperar(() => !caja.querySelector('[role="alertdialog"]'), "que se cierre");
    await esperar(() => document.activeElement === boton(EDITAR), "el foco en el botón");
    expect(editar).not.toHaveBeenCalled();
  });

  it("«Montar igualmente» lleva el foco al título del trabajo de edición", async () => {
    await pintarYConfirmar(() => json({ trabajo_id: "T1" }, 202));
    await act(async () => boton(traducir("es", "pag.montar_igual"))!.click());
    await esperar(() => document.activeElement?.tagName === "H2", "el foco en el título del trabajo");
    expect(document.activeElement?.textContent).toBe(traducir("es", "e.edi_trabajo"));
    expect(document.activeElement).not.toBe(document.body);
  });

  it("si el envío falla, el foco vuelve a «Editar con este estilo»", async () => {
    await pintarYConfirmar(() => json({ error: { codigo: "estilo_no_validado", mensaje: "No validado." } }, 409));
    await act(async () => boton(traducir("es", "pag.montar_igual"))!.click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el aviso del fallo");
    await esperar(() => document.activeElement === boton(EDITAR), "el foco en el botón");
  });
});
