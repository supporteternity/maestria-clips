// Fase 7 · R3: la tarjeta de música del estilo enseña el ritmo del original y marca la pista de ritmo más parecido.
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EMusicaEstilo } from "@/componentes/EMusicaEstilo";
import { TEXTOS } from "@/i18n/textos";

const pintar = (props: Partial<Parameters<typeof EMusicaEstilo>[0]>) =>
  renderToStaticMarkup(
    createElement(ProveedorIdioma, null,
      createElement(EMusicaEstilo, { estiloId: "E1", pistaId: null, cancion: null, pistas: [], ...props })),
  );

const PISTAS = [{ id: "a", nombre: "Lenta", bpm: 80 }, { id: "b", nombre: "Rápida", bpm: 126 }, { id: "c", nombre: "Sin medir" }];

describe("EMusicaEstilo · ritmo del original", () => {
  it("muestra «Ritmo del original: N bpm» y marca la recomendada; la persona sigue eligiendo (nada elegido)", () => {
    const html = pintar({ bpmOriginal: 123.6, pistas: PISTAS });
    expect(html).toContain("Ritmo del original: 124 bpm");
    expect(html).toContain("Rápida · recomendada");
    expect(html).toContain("Recomendada: Rápida (126 bpm)");
    expect(html).not.toContain("Lenta · recomendada");
    expect(html).not.toMatch(/<option[^>]*selected[^>]*value="b"|value="b"[^>]*selected/);
  });
  it("con la energía del original, entre ritmos parecidos recomienda la de energía más cercana", () => {
    const pistas = [{ id: "a", nombre: "Fuerte", bpm: 120, energia: "alta" as const }, { id: "b", nombre: "Suave", bpm: 121, energia: "baja" as const }];
    expect(pintar({ bpmOriginal: 120, pistas })).toContain("Recomendada: Fuerte (120 bpm)");
    expect(pintar({ bpmOriginal: 120, energiaOriginal: "baja", pistas })).toContain("Recomendada: Suave (121 bpm)");
  });
  it("sin bpm del original o sin pistas medidas, como antes", () => {
    const sin = pintar({ pistas: PISTAS });
    expect(sin).not.toContain("data-ritmo-original");
    expect(sin).not.toContain("recomendada");
    expect(pintar({ bpmOriginal: 120, pistas: [{ id: "c", nombre: "Sin medir" }] })).not.toContain("data-pista-recomendada");
  });
  it("textos en español e inglés", () => {
    for (const k of ["e.mus_ritmo", "e.mus_recomendada", "e.mus_opcion_recomendada"] as const) {
      expect((TEXTOS.es as Record<string, string>)[k]).toBeTruthy();
      expect((TEXTOS.en as Record<string, string>)[k]).toBeTruthy();
    }
  });
});
