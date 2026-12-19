// «Tú vs Ellos»: el número de cada barra nunca se sale de su caja (detalle D1, 2026-12-14).
// Causa medida en el navegador: la celda del valor tenía ancho fijo `w-16` (64 px) y «1.382.967» en 13 px seminegrita
// mide 68 px; el texto sobresalía 4 px y hacía que la fila, el <li> y el <ul> midieran 4 px más que su caja
// (scrollWidth > clientWidth). jsdom no maqueta, así que se fija la estructura que lo evita.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { TuVsEllosVista } from "@/componentes/BTuVsEllos";

const AHORA = new Date("2026-12-14T12:00:00Z");
const html = renderToStaticMarkup(
  createElement(
    ProveedorIdioma,
    null,
    createElement(TuVsEllosVista, {
      reels: [{ vistas: 14498, publicada_en: "2026-12-01T10:00:00Z", duracion_s: 43 }],
      videos: [{ cuenta_competencia_id: "A", vistas: 1382967, duracion_s: 264 }],
      cuentas: [{ id: "A", usuario: "rival" }],
      ahora: AHORA,
    }),
  ),
);
const filas = html.match(/<li [^>]*>/g) ?? [];
const valores = [...html.matchAll(/<span class="([^"]*tabular-nums[^"]*)">([^<]*)</g)];

describe("TuVsEllosVista · ancho del número", () => {
  // Nota 165: cifras en formato corto como las tarjetas de los reels («1,4 M», no «1.382.967»).
  it("pinta el número largo en formato corto", () => {
    expect(html).toContain("1,4\u00a0M");
    expect(html).not.toContain("1.382.967");
    expect(valores.length).toBe(8); // 4 filas × (Tú, Ellos)
  });

  it("la celda del valor crece con su número: sin ancho fijo y sin partir líneas", () => {
    for (const [, clase] of valores) {
      expect(clase.split(" ")).not.toContain("w-16");
      expect(clase).toContain("whitespace-nowrap");
    }
  });

  // Nota 165: con columnas «max-content» cada tarjeta medía distinto y las barras de dos tarjetas vecinas no se alineaban.
  it("cada fila es una rejilla de 3 columnas fijas, igual en todas las tarjetas: las barras se alinean", () => {
    expect(filas).toHaveLength(4);
    for (const li of filas) {
      expect(li).toContain("grid");
      expect(li).toContain("grid-cols-[3rem_minmax(0,1fr)_5rem]");
    }
  });

  // Medido: el grupo de pestañas (inline-flex sin salto) medía la suma de sus botones; con «Todas» + 2 cuentas invadía
  // 16 px el relleno a 390 px y salía 23 px de la tarjeta a 360 px. Salta de línea en vez de recortar (sin overflow,
  // que cortaría el anillo de foco).
  it("las pestañas de cuentas saltan de línea y nunca miden más que la tarjeta", () => {
    const grupo = html.match(/<div class="([^"]*pestanas[^"]*)"/)?.[1].split(" ") ?? [];
    expect(grupo).toContain("flex-wrap");
    expect(grupo).toContain("max-w-full");
    expect(grupo.some((c) => c.startsWith("overflow"))).toBe(false);
  });
});
