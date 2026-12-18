// @vitest-environment jsdom
// U6-3 (auditoría 17-dic): un GET que falla ya no se pinta como «no hay datos»: sale el aviso con «Reintentar», que
// vuelve a leer. En Páginas, además, no se ofrece «Buscar páginas oficiales» (repetiría una búsqueda con Claude ya hecha).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { PPaginas } from "@/componentes/PPaginas";
import { PDescripciones } from "@/componentes/PDescripciones";
import { FormEnvio } from "@/componentes/RevEnvio";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ES = (c: Parameters<typeof traducir>[1]) => traducir("es", c);

let raiz: Root;
let caja: HTMLDivElement;
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

async function pintar(el: ReturnType<typeof createElement>) {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, el)));
  await act(async () => new Promise((r) => setTimeout(r, 20)));
}

/** fetch que falla (500) las primeras `fallos` veces en `ruta` y luego responde `ok`. */
function fetchQueFalla(ruta: string, ok: unknown, fallos = 1) {
  let vistas = 0;
  const f = vi.fn(async (entrada: RequestInfo | URL) => {
    if (String(entrada).includes(ruta) && vistas++ < fallos) return new Response(JSON.stringify({ error: { codigo: "error_interno", mensaje: "x" } }), { status: 500 });
    return new Response(JSON.stringify(ok), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", f);
  return f;
}
const reintentar = () => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === ES("app.reintentar")) ?? null;

describe("U6-3 · fallos visibles", () => {
  it("Páginas: con la lectura caída no ofrece buscar; Reintentar vuelve a leer", async () => {
    const f = fetchQueFalla("/paginas", { paginas: [], buscado_en: "2026-12-17T10:00:00Z" });
    await pintar(createElement(PPaginas, { clipId: "C1", huecos: [], eleccion: {}, alElegir: () => undefined, alCambiarPaginas: () => undefined, desactivado: false } as never));
    expect(caja.querySelector('[role="alert"]')).not.toBeNull();
    expect(caja.textContent).not.toContain(ES("pag.buscar"));
    await act(async () => reintentar()!.click());
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(f).toHaveBeenCalledTimes(2);
    expect(reintentar()).toBeNull();
    expect(caja.textContent).toContain(ES("pag.buscar_otra_vez"));
  });

  it("Descripciones: la lectura caída de las guardadas se dice con Reintentar", async () => {
    fetchQueFalla("/versiones", { versiones: [] });
    await pintar(createElement(PDescripciones, { clipId: "C1" }));
    expect(reintentar()).not.toBeNull();
  });

  it("Enviar a revisión: si no se leen las versiones, aviso con Reintentar (no «sin versiones»)", async () => {
    fetchQueFalla("/versiones", { versiones: [] });
    await pintar(createElement(FormEnvio, { clips: [{ id: "C1", titulo: "uno" }], cuentas: [], carpetaDrive: null, alCerrar: () => undefined, alEnviado: () => undefined }));
    expect(reintentar()).not.toBeNull();
  });
});
