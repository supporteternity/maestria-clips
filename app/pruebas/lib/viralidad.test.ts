// Diseño 2026-12-18 §3.3: Viral ≥ 3×, Bueno ≥ 1,5×, Normal < 1,5×; sin dato, sin etiqueta. Y los textos b.comp2.* en es/en.
import { describe, it, expect } from "vitest";
import { etiquetaViralidad, vecesCorto } from "@/lib/pantallas-b";
import { TEXTOS } from "@/i18n/textos";
import { es, en } from "@/i18n/v2/comp2";

describe("etiquetaViralidad", () => {
  it("corta en 3 y en 1,5", () => {
    expect(etiquetaViralidad(3)).toBe("viral");
    expect(etiquetaViralidad(2.99)).toBe("bueno");
    expect(etiquetaViralidad(1.5)).toBe("bueno");
    expect(etiquetaViralidad(1.49)).toBe("normal");
    expect(etiquetaViralidad(0.2)).toBe("normal");
    expect(etiquetaViralidad(null)).toBeNull();
  });
});

describe("vecesCorto", () => {
  it("«4× su media» en los dos idiomas, con coma decimal en español", () => {
    expect(vecesCorto(4, "es")).toBe("4× su media");
    expect(vecesCorto(2.5, "es")).toBe("2,5× su media");
    expect(vecesCorto(2.5, "en")).toBe("2.5× their average");
  });
  it("sin dato → «—»", () => {
    expect(vecesCorto(null, "es")).toBe("—");
  });
});

describe("textos b.comp2.*", () => {
  it("existen en los dos idiomas, no vacíos, y están unidos a TEXTOS", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort());
    expect(Object.keys(es).length).toBeGreaterThan(0);
    for (const clave of Object.keys(es)) {
      expect(clave.startsWith("b.comp2.")).toBe(true);
      expect(TEXTOS.es[clave as keyof typeof TEXTOS.es], `es.${clave}`).toBe(es[clave as keyof typeof es]);
      expect(TEXTOS.en[clave as keyof typeof TEXTOS.en]?.trim(), `en.${clave}`).toBeTruthy();
    }
  });
});
