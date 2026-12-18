// N7b · Mi marca, bloque «Logo»: a 375 px la frase no se aprieta en una columna estrecha ni la tapa el botón.
// El logo y la frase van juntos en un grupo con ancho mínimo (basis); el botón es otro elemento de la fila con flex-wrap y baja si no cabe.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { FilaLogo } from "@/componentes/GMarca";

const pintar = (ruta: string | null) =>
  renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(FilaLogo, { ruta, ocupado: null, alQuitar: () => {} })));

describe("FilaLogo", () => {
  it("con logo propio: fila con flex-wrap; logo y frase en su grupo con ancho mínimo; el botón fuera de ese grupo", () => {
    const html = pintar("marca/logo-X.png");
    const fila = /^<div class="([^"]*)"><div class="([^"]*)">(.*?)<\/div><button[^>]*>(.*?)<\/button><\/div>$/.exec(html);
    expect(fila, html).not.toBeNull();
    const [, claseFila, claseGrupo, grupo, boton] = fila!;
    expect(claseFila.split(" ")).toContain("flex-wrap");
    expect(claseGrupo).toMatch(/\bbasis-/);
    expect(claseGrupo.split(" ")).toContain("min-w-0");
    expect(grupo).toContain("Usas tu logo.");
    expect(grupo).toContain("/api/marca/logo?r=");
    // F5: el botón lleva el icono de la maqueta (svg decorativo, aria-hidden); su texto no cambia.
    expect(boton).toMatch(/^<svg[^>]*aria-hidden="true"[^>]*>.*<\/svg>Volver al de Maestria$/);
  });

  it("con el de Maestria: sin botón y la frase junto al logo", () => {
    const html = pintar(null);
    expect(html).toContain("Usas el logo de Maestria.");
    expect(html).toContain("/maestria-m.png");
    expect(html).not.toContain("<button");
  });
});

describe("U6-5 · el fallo al subir el logo sale en el idioma de la interfaz", () => {
  it("pasa por traducirError (como GMusicaMarca), no enseña el mensaje en español tal cual", async () => {
    const fs = await import("node:fs");
    const ruta = await import("node:path");
    const s = fs.readFileSync(ruta.resolve(__dirname, "../../src/componentes/GMarca.tsx"), "utf8");
    const logo = s.slice(s.indexOf("function Logo()"), s.indexOf("function Logo()") + 2500);
    expect(logo).toContain("traducirError(r.error, idioma).mensaje");
    // (quitar va por llamar(), que ya traduce; la subida usa fetch con FormData y no pasaba por ahí)
    expect(logo).not.toMatch(/!r\.error \? t\("app\.error_red"\) : r\.error\.mensaje\)/);
  });
});
