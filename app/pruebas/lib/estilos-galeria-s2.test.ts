// @vitest-environment jsdom
// Front fácil, Fase 5 (tanda S2; maqueta v3 V.estilos): la galería «Tus estilos» solo pide la foto si GET /api/estilos dice
// `tiene_poster` (sin 404 en la consola); con foto, al pasar el ratón se ve su vídeo de prueba (VMarco, con su icono de play);
// sin foto, el dibujo del estilo. Sin estilos, un estado vacío con un botón que lleva al paso 1 de «Copiar el estilo de un reel».
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilos } from "@/componentes/EEstilos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const apariencia = { acento: "#1F7AF5", escenas: [], musica: false, subtitulos: { palabras: 3, resaltadas: [] }, cierre: { texto: "Comenta:", palabra: null } };
const base = { motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [], apariencia };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
function pintar(estilos: unknown[]) {
  localStorage.setItem("mclips_idioma", "es");
  vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL) => (String(entrada) === "/api/estilos" ? json({ estilos }) : json({ error: { codigo: "no_encontrado", mensaje: "" } }, 404))));
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos)));
}
afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Estilos · galería con foto y vídeo (S2)", () => {
  it("sin tiene_poster no pide la foto ni el vídeo: se ve el dibujo", async () => {
    pintar([{ ...base, id: "S1", nombre: "sin vídeo", tiene_poster: false }, { ...base, id: "S2", nombre: "API antigua" }]);
    await esperar(() => caja.querySelectorAll("[data-ficha]").length === 2, "los dibujos");
    expect(caja.querySelector("li img")).toBeNull();
    expect(caja.querySelector("li video")).toBeNull();
  });

  it("con tiene_poster: foto de su prueba, icono de play y, al pasar el ratón, su vídeo", async () => {
    pintar([{ ...base, id: "S1", nombre: "con vídeo", tiene_poster: true, tiene_video: true }]);
    await esperar(() => caja.querySelector("[data-estilo-tarjeta=S1] img"), "la foto");
    const tarjeta = caja.querySelector<HTMLButtonElement>("[data-estilo-tarjeta=S1]")!;
    expect(tarjeta.querySelector("img")!.getAttribute("src")).toBe("/api/estilos/S1/poster?gancho=1");
    expect(tarjeta.querySelector("video")!.getAttribute("src")).toBe("/api/estilos/S1/video");
    expect(tarjeta.querySelector(".v2-play")).not.toBeNull();
    // El dibujo sigue debajo: si la foto tarda o falla, nunca se ve un hueco.
    expect(tarjeta.querySelector("[data-ficha]")).not.toBeNull();
    expect(tarjeta.querySelector(".v2-marco.vivo")).toBeNull();
    const encima = new Event("pointerover", { bubbles: true }) as Event & { pointerType?: string };
    Object.defineProperty(encima, "pointerType", { value: "mouse" });
    await act(async () => tarjeta.dispatchEvent(encima));
    await esperar(() => tarjeta.querySelector(".v2-marco.vivo"), "el vídeo vivo");
    const fuera = new Event("pointerout", { bubbles: true }) as Event & { pointerType?: string };
    Object.defineProperty(fuera, "pointerType", { value: "mouse" });
    await act(async () => tarjeta.dispatchEvent(fuera));
    await esperar(() => !tarjeta.querySelector(".v2-marco.vivo"), "el vídeo parado");
  });

  it("EC-3: con foto (muestra.mp4) pero sin prueba.mp4 no pide el vídeo ni pinta el play", async () => {
    pintar([{ ...base, id: "S1", nombre: "solo muestra", tiene_poster: true, tiene_video: false }]);
    await esperar(() => caja.querySelector("[data-estilo-tarjeta=S1] img"), "la foto");
    const tarjeta = caja.querySelector("[data-estilo-tarjeta=S1]")!;
    expect(tarjeta.querySelector("video")).toBeNull();
    expect(tarjeta.querySelector(".v2-play")).toBeNull();
  });

  it("sin estilos: estado vacío con un botón que lleva al enlace del paso 1", async () => {
    pintar([]);
    await esperar(() => caja.querySelector("[data-estilos-vacio]"), "el estado vacío");
    // Con el componente común de los estados vacíos (Estados.tsx · Vacio).
    const vacio = caja.querySelector<HTMLElement>("[data-estilos-vacio] > .vacio")!;
    expect(vacio).not.toBeNull();
    expect(vacio.textContent).toContain(traducir("es", "s2.vacio"));
    const boton = [...vacio.querySelectorAll("button")].find((b) => b.textContent === traducir("es", "s2.vacio_boton"))!;
    expect(boton).toBeTruthy();
    await act(async () => boton.click());
    expect(document.activeElement?.id).toBe("enlace-url");
  });

  it("textos en español y en inglés", () => {
    for (const c of ["s2.vacio", "s2.vacio_boton"] as const) {
      expect(traducir("es", c)).not.toBe(c);
      expect(traducir("en", c)).not.toBe(c);
      expect(traducir("en", c)).not.toBe(traducir("es", c));
    }
  });
});
