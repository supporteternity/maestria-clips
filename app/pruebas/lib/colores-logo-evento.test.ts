// @vitest-environment jsdom
// Colores exactos del logo (cierre-e-integracion-3): si el modo logo está abierto y se sube otro logo en Mi marca
// (EVENTO_LOGO), la paleta deja de ser la del logo anterior: se vuelve a pedir para el logo nuevo.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { GColoresMarca } from "@/componentes/GColoresMarca";
import { EVENTO_LOGO } from "@/componentes/Cabecera";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const vacio = { accent: null, good: null, bad: null, ink: null };
let raiz: Root;
let caja: HTMLDivElement;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const muestras = () => [...caja.querySelectorAll('[data-paleta-logo] [title]')].map((e) => e.getAttribute("title") ?? "");

afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("GColoresMarca escucha EVENTO_LOGO", () => {
  it("con el modo logo abierto, al cambiar el logo la paleta pasa a ser la del logo nuevo, y al quitarlo se cierra", async () => {
    localStorage.setItem("mclips_idioma", "es");
    let paleta = [{ hex: "#E0201A", peso: 1 }];
    let sinLogo = false;
    let ruta = "marca/logo-a.png";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const url = String(entrada);
        if (url === "/api/marca/branding/desde-logo") return json(sinLogo ? { sugerido: vacio, paleta: [], sin_logo: true, logo_ruta: null } : { sugerido: { ...vacio, accent: paleta[0].hex }, paleta, logo_ruta: ruta });
        if (url === "/api/marca") return json({ logo_ruta: sinLogo ? null : ruta });
        return json({ branding: null });
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(GColoresMarca))));
    const sacar = () => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === traducir("es", "brand.del_logo"));
    await esperar(sacar, "el botón «Sacarlos del logo»");
    await act(async () => sacar()!.click());
    await esperar(() => muestras().some((m) => m.includes("#E0201A")), "la paleta del logo A");

    paleta = [{ hex: "#1F7AF5", peso: 1 }];
    ruta = "marca/logo-b.png";
    await act(async () => window.dispatchEvent(new Event(EVENTO_LOGO)));
    await esperar(() => muestras().some((m) => m.includes("#1F7AF5")), "la paleta del logo B");
    expect(muestras().some((m) => m.includes("#E0201A"))).toBe(false);

    // Se quita el logo: sin logo no queda paleta que elegir (ni la del logo anterior).
    sinLogo = true;
    await act(async () => window.dispatchEvent(new Event(EVENTO_LOGO)));
    await esperar(() => caja.textContent?.includes(traducir("es", "g.mar_col_sube")), "el aviso de subir un logo");
    expect(caja.querySelector("[data-paleta-logo]")).toBeNull();
  });

  it("si EVENTO_LOGO llega sin cambiar el logo (p. ej. al guardar el Perfil), no se pierden los colores elegidos ni se vuelve a sacar la paleta", async () => {
    localStorage.setItem("mclips_idioma", "es");
    const paleta = [{ hex: "#E0201A", peso: 0.7 }, { hex: "#111111", peso: 0.3 }];
    const llamadas: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const url = String(entrada);
        llamadas.push(url);
        if (url === "/api/marca/branding/desde-logo") return json({ sugerido: { ...vacio, accent: "#E0201A" }, paleta, logo_ruta: "marca/logo-a.png" });
        if (url === "/api/marca") return json({ logo_ruta: "marca/logo-a.png" });
        return json({ branding: null });
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(GColoresMarca))));
    const sacar = () => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === traducir("es", "brand.del_logo"));
    await esperar(sacar, "el botón «Sacarlos del logo»");
    await act(async () => sacar()!.click());
    const negroDelPrincipal = () => caja.querySelector<HTMLButtonElement>(`[role="radiogroup"][aria-label="${traducir("es", "brand.accent")}"] [role="radio"][aria-label*="#111111"]`);
    await esperar(negroDelPrincipal, "las muestras del principal");
    await act(async () => negroDelPrincipal()!.click());
    expect(negroDelPrincipal()!.getAttribute("aria-checked")).toBe("true");

    await act(async () => window.dispatchEvent(new Event(EVENTO_LOGO)));
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    expect(llamadas.filter((u) => u === "/api/marca/branding/desde-logo")).toHaveLength(1);
    expect(negroDelPrincipal()!.getAttribute("aria-checked")).toBe("true");
  });
});
