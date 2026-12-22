// @vitest-environment jsdom
// B1 · CLIP-15: cada versión dice si su audio es distinto del de las demás (huella de audio del motor de versiones,
// distintas_de_verdad.audio). Sin el dato (versiones de antes o sin audio), no se pinta nada.
import { afterEach, describe, expect, it } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { VVersiones, type DistintasDeVerdad } from "@/componentes/VClip";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  localStorage.clear();
});

const lista = (k: number) => Array.from({ length: k }, (_, i) => ({ id: `V${i + 1}`, numero: i + 1, formato: "base", limpio: true }));
async function pintar(idioma: "es" | "en", distintas: DistintasDeVerdad | null, versiones = lista(5)) {
  localStorage.setItem("mclips_idioma", idioma);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(VVersiones, { clipId: "C", versiones, etiquetaFormato: (f: string) => f, distintas }))));
}
const audio = (iguales: number[]) => ({
  umbral: 0.2,
  metodo: "landmarks",
  versiones: [1, 2, 3, 4, 5].map((numero) => ({ numero, distinto: !iguales.includes(numero), parecido: iguales.includes(numero) ? 0.52 : 0.012 })),
});
const celdas = () => Array.from(caja.querySelectorAll("[data-audio-distinto]"));

describe("Versiones · audio distinto", () => {
  it("una línea por versión: sí con su % de parecido, o no (mismo audio) en aviso", async () => {
    await pintar("es", { distintas: 5, total: 5, pares_parecidos: [], audio: audio([2, 4]) });
    const c = celdas();
    expect(c).toHaveLength(5);
    expect(c[0].textContent).toBe(traducir("es", "b1.audio_distinto", { valor: traducir("es", "b1.si", { pct: 1 }) }));
    expect(c[1].textContent).toBe(traducir("es", "b1.audio_distinto", { valor: traducir("es", "b1.no", { pct: 52 }) }));
    expect(c[1].getAttribute("data-audio-distinto")).toBe("no");
    expect(c[0].getAttribute("data-audio-distinto")).toBe("si");
  });

  it("en inglés y con versiones de antes delante (los números se corren)", async () => {
    await pintar("en", { distintas: 5, total: 5, pares_parecidos: [], audio: audio([1]) }, lista(7));
    const c = celdas();
    expect(c).toHaveLength(5);
    expect(c[0].textContent).toBe(traducir("en", "b1.audio_distinto", { valor: traducir("en", "b1.no", { pct: 52 }) }));
    expect(caja.textContent).toContain("Different audio");
  });

  it("sin audio medido, o con un dato raro, no pinta la línea", async () => {
    await pintar("es", { distintas: 5, total: 5, pares_parecidos: [] });
    expect(celdas()).toHaveLength(0);
    await act(async () => raiz!.unmount());
    raiz = null;
    await pintar("es", { distintas: 5, total: 5, pares_parecidos: [], audio: { versiones: "raro" } as unknown as DistintasDeVerdad["audio"] });
    expect(celdas()).toHaveLength(0);
  });
});
