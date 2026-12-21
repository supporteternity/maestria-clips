// @vitest-environment jsdom
// Regla 48: la tarjeta «Editar con un estilo» tiene el campo «Palabra para comentar»; lo escrito viaja como `palabra`.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const ESTILO = { id: "S1", nombre: "Maestria (de serie)", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [] };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const cuerpos: unknown[] = [];
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada);
  if (url === "/api/clips") return json({ clips: [CLIP] });
  if (url === "/api/estilos") return json({ estilos: [ESTILO] });
  if (url.endsWith("/versiones")) return json({ versiones: [] });
  if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
  if (url === "/api/clips/C1/editar") {
    cuerpos.push(JSON.parse(String(init?.body)));
    return json({ trabajo_id: "T1" }, 202);
  }
  if (url === "/api/trabajos/T1") return json({ id: "T1", tipo: "reelkit", estado: "en_cola", progreso: 0, paso: null, resultado: null });
  return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
});

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones · palabra para comentar", () => {
  it("se ve con su ayuda y lo escrito va en `palabra`", async () => {
    localStorage.setItem("mclips_idioma", "es");
    vi.stubGlobal("fetch", fetchFalso);
    window.history.replaceState(null, "", "/versiones?clip=C1");
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones)));
    const EDITAR = traducir("es", "edi3.editar_con", { estilo: "Maestria (de serie)" });
    await esperar(() => boton(EDITAR) && !boton(EDITAR)!.disabled, "el botón de editar");
    const campo = caja.querySelector("input#edi-palabra") as HTMLInputElement;
    expect(campo).not.toBeNull();
    expect(campo.maxLength).toBe(30);
    expect(caja.querySelector('label[for="edi-palabra"]')?.textContent).toBe(traducir("es", "e.edi_palabra"));
    expect(caja.textContent).toContain(traducir("es", "e.edi_palabra_ayuda"));
    const poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    poner.call(campo, " SALVAJE ");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    boton(EDITAR)!.click();
    await esperar(() => cuerpos.length === 1, "la petición de editar");
    expect(cuerpos[0]).toEqual({ estilo_id: "S1", palabra: "SALVAJE" });
  });

  it("textos en español y en inglés", () => {
    expect(traducir("es", "e.edi_palabra")).toBe("Palabra para comentar");
    expect(traducir("es", "e.edi_palabra_ayuda")).toBe("Sale en el cierre: «Comenta: PALABRA y te mando el link por DM».");
    expect(traducir("en", "e.edi_palabra")).toBe("Word to comment");
    expect(traducir("en", "e.edi_palabra_ayuda")).toBe("It shows in the ending: “Comment: WORD and I’ll DM you the link”.");
  });
});
