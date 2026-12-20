// @vitest-environment jsdom
// Mejoras 19-dic · Logs → Errores: «Descargar CSV» apunta a ?formato=csv con el filtro, y «Copiar reporte para el
// administrador» copia el texto del servidor; si el portapapeles falla, aviso (nunca «copiado» sin copiar).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("pestana=errores");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/logs", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { Logs } = await import("@/componentes/Logs");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}\n${caja.innerHTML}`);
}

describe("Logs → Errores · CSV y reporte", () => {
  it("enlace CSV y copia del reporte con aviso si falla", async () => {
    vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL) => {
      const url = String(entrada);
      if (url.includes("formato=reporte")) return json({ texto: "Reporte de Maestria Clips" });
      if (url.startsWith("/api/errores")) return json({ errores: [] });
      return json({ actividad: [] });
    }));
    const writeText = vi.fn().mockRejectedValue(new Error("no"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(Logs))));
    const csv = [...caja.querySelectorAll("a")].find((a) => a.textContent?.includes(traducir("es", "logs.descargar_csv")));
    expect(csv?.getAttribute("href")).toBe("/api/errores?estado=todos&formato=csv");
    expect(csv?.hasAttribute("download")).toBe(true);
    const boton = [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(traducir("es", "logs.copiar_reporte")))!;
    await act(async () => boton.click());
    await esperar(() => caja.textContent?.includes(traducir("es", "logs.reporte_fallo")), "aviso de fallo");
    writeText.mockResolvedValue(undefined);
    await act(async () => boton.click());
    await esperar(() => caja.textContent?.includes(traducir("es", "logs.reporte_copiado")), "copiado");
    expect(writeText).toHaveBeenLastCalledWith("Reporte de Maestria Clips");
  });
});
