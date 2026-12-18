// Colores exactos del logo en Mi marca (diseño 2026-12-18): lo que el logo no da se queda como estaba guardado, y en el
// modo logo cada hueco solo deja elegir entre las muestras de la paleta del logo.
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { MuestrasDelLogo, ponerDelLogo } from "@/componentes/GColoresMarca";

const pintar = (el: React.ReactElement) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, el));
};
const PALETA = [{ hex: "#E0201A", peso: 0.7 }, { hex: "#101010", peso: 0.3 }];

describe("ponerDelLogo", () => {
  it("pone lo que da el logo y deja lo demás como estaba guardado (no inventa)", () => {
    const base = { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111", letra: "Inter" };
    const r = ponerDelLogo({ accent: "#E0201A", good: null, bad: "#E0201A", ink: "#101010" }, base);
    expect(r).toEqual({ accent: "#E0201A", good: "#16A34A", bad: "#E0201A", ink: "#101010", letra: "Inter" });
  });
});

describe("MuestrasDelLogo", () => {
  it("una opción por color del logo, marcada la elegida y con su hex para leer", () => {
    const html = pintar(createElement(MuestrasDelLogo, { etiqueta: "Principal", paleta: PALETA, valor: "#101010", elegir: () => {} }));
    expect(html).toContain('role="radiogroup"');
    expect((html.match(/role="radio"/g) ?? []).length).toBe(2);
    expect(html).toMatch(/aria-checked="true"[^>]*aria-label="#101010, 30 % del logo"/);
    expect(html).toMatch(/aria-checked="false"[^>]*aria-label="#E0201A, 70 % del logo"/);
  });

  it("una sola parada de Tab por grupo: la elegida, o la primera si no hay ninguna", () => {
    const elegida = pintar(createElement(MuestrasDelLogo, { etiqueta: "Principal", paleta: PALETA, valor: "#101010", elegir: () => {} }));
    expect(elegida).toMatch(/tabindex="-1"[^>]*aria-label="#E0201A/);
    expect(elegida).toMatch(/tabindex="0"[^>]*aria-label="#101010/);
    const ninguna = pintar(createElement(MuestrasDelLogo, { etiqueta: "Verde", paleta: PALETA, valor: "#16A34A", elegir: () => {} }));
    expect(ninguna).toMatch(/tabindex="0"[^>]*aria-label="#E0201A/);
    expect((ninguna.match(/tabindex="0"/g) ?? []).length).toBe(1);
  });

  it("si el color actual no es del logo, ninguna marcada", () => {
    const html = pintar(createElement(MuestrasDelLogo, { etiqueta: "Verde", paleta: PALETA, valor: "#16A34A", elegir: () => {} }));
    expect(html).not.toContain('aria-checked="true"');
  });
});
