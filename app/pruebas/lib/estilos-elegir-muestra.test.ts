// @vitest-environment jsdom
// Front fácil, Fase 5 (tanda S2): en la ficha de un estilo sin muestra, elegir uno de tus vídeos (EElegirMuestra) pone la
// muestra (POST /api/estilos/:id/muestra) y lanza la prueba sola (POST /api/estilos/:id/validar), sin pedir otro clic; al
// terminar la prueba avisa otra vez a la ficha para que vuelva a leer el estilo.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EElegirMuestra } from "@/componentes/EOrigenEstilo";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("EElegirMuestra · la prueba se lanza sola", () => {
  it("elegir un vídeo y «Usar» pone la muestra y valida sin otro clic; al terminar, avisa a la ficha", async () => {
    const llamadas: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
        const url = String(entrada);
        const metodo = init?.method ?? "GET";
        llamadas.push(`${metodo} ${url}`);
        if (url === "/api/clips") return json({ clips: [] });
        if (url === "/api/brutos") return json({ brutos: [{ id: "B1", nombre: "Mi vídeo", transcripcion_ruta: "brutos/B1/t.json" }] });
        if (url === "/api/estilos/E1/muestra" && metodo === "POST") return json({ ok: true });
        if (url === "/api/estilos/E1/validar" && metodo === "POST") return json({ trabajo_id: "T1" }, 202);
        if (url.startsWith("/api/trabajos/T1")) return json({ id: "T1", tipo: "validar_estilo", estado: "hecho", paso: "terminado", progreso: 1, resultado: {} });
        return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
      }),
    );
    const alPoner = vi.fn();
    localStorage.setItem("mclips_idioma", "es");
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    raiz.render(createElement(ProveedorIdioma, null, createElement(EElegirMuestra, { estiloId: "E1", alPoner })));

    await esperar(() => caja.querySelector("option[value='bruto:B1']"), "las opciones");
    const select = caja.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "bruto:B1");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const usar = [...caja.querySelectorAll("button")].find((b) => b.textContent === traducir("es", "enl.muestra_usar"))!;
    await esperar(() => !usar.disabled, "el botón Usar activo");
    await act(async () => usar.click());

    await esperar(() => llamadas.includes("POST /api/estilos/E1/validar"), "la validación");
    const i = llamadas.indexOf("POST /api/estilos/E1/muestra");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(llamadas.indexOf("POST /api/estilos/E1/validar")).toBeGreaterThan(i);
    // Una vez al poner la muestra y otra al terminar la prueba.
    await esperar(() => alPoner.mock.calls.length === 2, "el aviso al terminar");
    expect(caja.querySelector("[role=alert]")).toBeNull();
  });
});
