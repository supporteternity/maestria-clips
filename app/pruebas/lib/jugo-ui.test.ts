// @vitest-environment jsdom
// Tanda 3 §16 (revisión): «Sacar el jugo» no deja confirmar con la vista previa de otras casillas. Si la nueva vista
// previa falla (p. ej. 429 tope_claude) o aún no ha llegado, Confirmar queda apagado y no se gasta el token viejo.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BotonJugo } from "@/componentes/JJugo";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let raiz: Root;
let caja: HTMLDivElement;
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("BotonJugo", () => {
  it("si la vista previa de las casillas nuevas falla, Confirmar se apaga (no vale la de antes)", async () => {
    const cuerpos: Record<string, unknown>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        const cuerpo = JSON.parse(String(init?.body ?? "{}"));
        cuerpos.push(cuerpo);
        if (cuerpo.partes.length === 3) return json({ gasto: { llamadas_claude: 3 }, aviso: null, token_confirmacion: "T3" });
        return json({ error: { codigo: "tope_claude", mensaje: "No caben" } }, 429);
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BotonJugo, { clipId: "C1" }))));
    await act(async () => boton(traducir("es", "jugo.boton"))!.click());
    const CONFIRMAR = traducir("es", "jugo.confirmar");
    await esperar(() => boton(CONFIRMAR) && !boton(CONFIRMAR)!.disabled, "la vista previa de 3");
    await act(async () => (caja.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el fallo de la nueva vista previa");
    expect(boton(CONFIRMAR)!.disabled).toBe(true);
    expect(caja.textContent).not.toContain("3 llamadas");
    expect(cuerpos.some((c) => c.confirmar)).toBe(false);
  });
});
