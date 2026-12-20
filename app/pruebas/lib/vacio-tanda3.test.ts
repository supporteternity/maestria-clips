// Tanda 3 (mejoras 19-dic): la pantalla vacía común lleva el texto y, si hay siguiente paso, un enlace o un botón.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Vacio } from "@/componentes/Estados";

const html = (p: Parameters<typeof Vacio>[0]) => renderToStaticMarkup(createElement(Vacio, p));

describe("Vacio", () => {
  it("solo texto: sin botón", () => {
    const h = html({ texto: "Nada" });
    expect(h).toContain("Nada");
    expect(h).not.toMatch(/<a |<button/);
  });
  it("con href: un enlace al siguiente paso", () => {
    expect(html({ texto: "Nada", boton: "Ir", href: "/competencia" })).toMatch(/<a [^>]*href="\/competencia"[^>]*>Ir<\/a>/);
  });
  it("con onClick: un botón (no envía formularios)", () => {
    expect(html({ texto: "Nada", boton: "Subir", onClick: () => {} })).toContain('<button type="button" class="btn btn-borde">Subir</button>');
  });
});
