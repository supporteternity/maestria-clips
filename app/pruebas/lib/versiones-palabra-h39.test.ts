// @vitest-environment jsdom
// H39 (reglas 48 y 50): si el estilo elegido deja la palabra del cierre por elegir (`apariencia.cierre.palabra === null`),
// «Palabra para comentar» se ve obligatoria (chip «Obligatorio» que ya existe y `required`) y no se puede editar sin ella.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const estilo = (palabra: string | null) => ({
  id: "S1", nombre: "Mi estilo", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [],
  apariencia: { escenas: [], subtitulos: null, musica: null, cierre: { texto: "Comenta", palabra } },
});
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let cuerpos: unknown[] = [];
const fetchCon = (palabra: string | null) =>
  vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    if (url === "/api/clips") return json({ clips: [CLIP] });
    if (url === "/api/estilos") return json({ estilos: [estilo(palabra)] });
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
const EDITAR = traducir("es", "edi3.editar_con", { estilo: "Mi estilo" });
const OBLIGATORIO = traducir("es", "onb.con_obligatorio");

async function montar(palabra: string | null) {
  localStorage.setItem("mclips_idioma", "es");
  cuerpos = [];
  vi.stubGlobal("fetch", fetchCon(palabra));
  window.history.replaceState(null, "", "/versiones?clip=C1");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones)));
  await esperar(() => boton(EDITAR) && caja.querySelector("input#edi-palabra"), "el formulario de editar");
  await new Promise((r) => setTimeout(r, 30));
}

afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones · palabra obligatoria si el estilo la exige (H39)", () => {
  it("se ve obligatoria y no deja editar vacía; escrita, sí", async () => {
    await montar(null);
    const campo = caja.querySelector("input#edi-palabra") as HTMLInputElement;
    expect(campo.required).toBe(true);
    expect(caja.querySelector('label[for="edi-palabra"]')?.textContent).toContain(OBLIGATORIO);
    expect(boton(EDITAR)!.disabled).toBe(true);
    const poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    poner.call(campo, "   ");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(boton(EDITAR)!.disabled).toBe(true);
    poner.call(campo, "GUIA");
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    await esperar(() => !boton(EDITAR)!.disabled, "el botón activo");
    boton(EDITAR)!.click();
    await esperar(() => cuerpos.length === 1, "la petición de editar");
    expect(cuerpos[0]).toEqual({ estilo_id: "S1", palabra: "GUIA" });
  });

  it("si el estilo ya trae su palabra, sigue opcional", async () => {
    await montar("INFO");
    const campo = caja.querySelector("input#edi-palabra") as HTMLInputElement;
    expect(campo.required).toBe(false);
    expect(caja.querySelector('label[for="edi-palabra"]')?.textContent).toBe(traducir("es", "e.edi_palabra"));
    expect(boton(EDITAR)!.disabled).toBe(false);
  });
});
