// D8 y R7 del front fácil (20-dic): «Música desde: su parte fuerte / el principio» (audio.musica_desde) en los ajustes del
// estilo y su validador. La pista recomendada solo se sugiere: la música nunca va por defecto (D8).
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { aplicarAjustes, leerAjustes, MUSICA_DESDE } from "@/lib/ajustes-estilo";
import { validarAudioReplica } from "@/lib/replica";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EMusicaEstilo } from "@/componentes/EMusicaEstilo";
import { TEXTOS } from "@/i18n/textos";

describe("ajustes · música desde", () => {
  it("se lee de audio.musica_desde; sin él (o con otro valor), su parte fuerte", () => {
    expect(MUSICA_DESDE).toEqual(["fuerte", "inicio"]);
    expect(leerAjustes({}).musica_desde).toBe("fuerte");
    expect(leerAjustes({ audio: { musica_desde: "inicio" } }).musica_desde).toBe("inicio");
    expect(leerAjustes({ audio: { musica_desde: "raro" } }).musica_desde).toBe("fuerte");
  });
  it("«inicio» se guarda en audio.musica_desde sin tocar el resto del audio; «fuerte» lo quita", () => {
    const r = aplicarAjustes({ audio: { sfx: "propios" } }, { musica_desde: "inicio" });
    expect(r.ok && r.spec.audio).toEqual({ sfx: "propios", musica_desde: "inicio" });
    const f = aplicarAjustes({ audio: { sfx: "propios", musica_desde: "inicio" } }, { musica_desde: "fuerte" });
    expect(f.ok && f.spec.audio).toEqual({ sfx: "propios" });
    const solo = aplicarAjustes({ audio: { musica_desde: "inicio" } }, { musica_desde: "fuerte" });
    expect(solo.ok && solo.spec.audio).toBeUndefined();
    const mal = aplicarAjustes({}, { musica_desde: "medio" });
    expect(!mal.ok && mal.errores[0].campo).toBe("musica_desde");
  });
  it("textos en español e inglés", () => {
    for (const k of ["aj.musica_desde", "aj.musica_desde.fuerte", "aj.musica_desde.inicio"]) {
      expect((TEXTOS.es as Record<string, string>)[k]).toBeTruthy();
      expect((TEXTOS.en as Record<string, string>)[k]).toBeTruthy();
    }
  });
});

describe("validador · audio.musica_desde", () => {
  it("solo «fuerte» o «inicio»", () => {
    for (const v of ["fuerte", "inicio"]) {
      const e: string[] = [];
      validarAudioReplica({ musica_desde: v }, e, false);
      expect(e).toEqual([]);
    }
    const e: string[] = [];
    validarAudioReplica({ musica_desde: "medio" }, e, false);
    expect(e[0]).toContain("audio.musica_desde");
  });
  it("el spec de un estilo lo admite", () => {
    const r = validarSpecCopiado({ scenes: [], audio: { musica_desde: "inicio" } });
    expect(r.ok ? [] : r.errores).not.toContainEqual(expect.stringContaining("musica_desde"));
  });
});

describe("EMusicaEstilo · sin música por defecto", () => {
  const pintar = (pistaId: string | null) =>
    renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(EMusicaEstilo, { estiloId: "E", pistaId, cancion: null, pistas: [{ id: "b", nombre: "Rápida", bpm: 126 }], bpmOriginal: 124 })));
  it("sin pista elegida sugiere la recomendada, pero no dice que se use sola al editar (D8)", () => {
    expect(pintar(null)).toContain("data-pista-recomendada");
    expect(pintar(null)).not.toContain("data-pista-por-defecto");
  });
});
