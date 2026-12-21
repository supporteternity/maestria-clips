// @vitest-environment jsdom
// R3-11: sin título, «Crear versiones» pide confirmar antes de encolar (las versiones con franja de título salen sin él).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let cuerpos: unknown[] = [];
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada);
  if (url === "/api/clips") return json({ clips: [CLIP] });
  if (url === "/api/estilos") return json({ estilos: [] });
  if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
  if (url === "/api/clips/C1/versiones" && init?.method === "POST") {
    cuerpos.push(JSON.parse(String(init.body)));
    return json({ trabajo_id: "T1" }, 202);
  }
  if (url.endsWith("/versiones")) return json({ versiones: [] });
  if (url === "/api/trabajos/T1") return json({ id: "T1", tipo: "versiones", estado: "en_cola", progreso: 0, paso: null, resultado: null });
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
const boton = (clave: Parameters<typeof traducir>[1]) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === traducir("es", clave)) ?? null;
const pausa = () => new Promise((r) => setTimeout(r, 100));

beforeEach(async () => {
  cuerpos = [];
  localStorage.setItem("mclips_idioma", "es");
  vi.stubGlobal("fetch", fetchFalso);
  window.history.replaceState(null, "", "/versiones?clip=C1");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones)));
  await esperar(() => boton("b.ver.crear") && !boton("b.ver.crear")!.disabled, "el botón de crear");
});
afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones · crear sin título", () => {
  it("pide confirmar y no encola hasta «Crear sin título»", async () => {
    boton("b.ver.crear")!.click();
    await pausa();
    expect(cuerpos).toEqual([]);
    expect(caja.textContent).toContain(traducir("es", "b.ver.sin_titulo_aviso"));
    boton("b.ver.sin_titulo_seguir")!.click();
    await esperar(() => cuerpos.length === 1, "la petición de versiones");
    expect(cuerpos[0]).toEqual({});
  });

  it("«Escribir un título» cierra el aviso y lleva al campo, sin encolar", async () => {
    boton("b.ver.crear")!.click();
    await esperar(() => boton("b.ver.sin_titulo_volver"), "el aviso");
    boton("b.ver.sin_titulo_volver")!.click();
    await pausa();
    expect(cuerpos).toEqual([]);
    expect(caja.textContent).not.toContain(traducir("es", "b.ver.sin_titulo_aviso"));
    expect(document.activeElement?.id).toBe("ver-titulo");
  });

  it("con título no pregunta", async () => {
    const campo = caja.querySelector("input#ver-titulo") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "reels salvaje");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await pausa();
    boton("b.ver.crear")!.click();
    await esperar(() => cuerpos.length === 1, "la petición de versiones");
    expect(cuerpos[0]).toEqual({ titulo: "reels salvaje" });
  });

  it("textos en español y en inglés", () => {
    expect(traducir("es", "b.ver.sin_titulo_aviso")).toBe("No has escrito título: las versiones que llevan título saldrán sin él. ¿Las creas así?");
    expect(traducir("es", "b.ver.sin_titulo_seguir")).toBe("Crear sin título");
    expect(traducir("es", "b.ver.sin_titulo_volver")).toBe("Escribir un título");
    expect(traducir("en", "b.ver.sin_titulo_aviso")).toBe("You have not typed a title: the versions that carry one will come out without it. Create them like this?");
    expect(traducir("en", "b.ver.sin_titulo_seguir")).toBe("Create without a title");
    expect(traducir("en", "b.ver.sin_titulo_volver")).toBe("Type a title");
  });
});

describe("EV-4: la versión base", () => {
  it("se llama «Base» a secas: lleva el gancho de 3 s, no va «sin título»", () => {
    expect(traducir("es", "b.ver.formato_base")).toBe("Base");
    expect(traducir("en", "b.ver.formato_base")).toBe("Base");
  });
});
