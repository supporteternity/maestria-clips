import { describe, it, expect } from "vitest";
import { TEXTOS, traducir } from "@/i18n/textos";

describe("textos de la interfaz en español e inglés (FR-009)", () => {
  it("los dos idiomas tienen exactamente las mismas claves y ninguna vacía", () => {
    const es = Object.keys(TEXTOS.es).sort();
    const en = Object.keys(TEXTOS.en).sort();
    expect(en).toEqual(es);
    for (const idioma of ["es", "en"] as const) {
      for (const [clave, valor] of Object.entries(TEXTOS[idioma])) expect(valor.trim(), `${idioma}.${clave}`).not.toBe("");
    }
  });

  it("cada texto en inglés lleva los mismos marcadores {x} que su español", () => {
    const marcas = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const distintas = Object.entries(TEXTOS.es)
      .filter(([clave, valor]) => marcas(valor).join() !== marcas((TEXTOS.en as Record<string, string>)[clave] ?? "").join())
      .map(([clave]) => clave);
    expect(distintas).toEqual([]);
  });

  it("sustituye variables y, si falta la clave, devuelve la propia clave", () => {
    expect(traducir("es", "logs.veces", { n: 3 })).toContain("3");
    expect(traducir("en", "no.existe" as never)).toBe("no.existe");
  });
});
