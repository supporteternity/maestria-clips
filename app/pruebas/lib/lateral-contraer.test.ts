// Front fácil, Fase 1 (docs/superpowers/plans/2026-12-20-front-facil.md): la barra lateral se pliega a solo iconos, se recuerda en
// localStorage["mclips_lateral"] y SCRIPT_LATERAL la aplica en el <head> antes de pintar (como el tema). Por debajo de 900 px, nada.
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CabeceraVista, type EstadoCabecera } from "@/componentes/Cabecera";
import { CLASE_PLEGADO, CLAVE_LATERAL, SCRIPT_LATERAL, aplicarPlegado, guardarPlegado, leerPlegado } from "@/lib/lateral";
import { TEXTOS } from "@/i18n/textos";

afterEach(() => vi.unstubAllGlobals());

const raiz = path.resolve(__dirname, "../..");
const leer = (r: string) => fs.readFileSync(path.join(raiz, r), "utf8");

function raizFalsa() {
  const clases = new Set<string>();
  return { clases, classList: { toggle: (c: string, f: boolean) => (f ? clases.add(c) : clases.delete(c), f) } };
}

function ejecutarScript(guardado: string | null, roto = false) {
  const html = raizFalsa();
  const ls = roto ? { getItem: () => { throw new Error("bloqueado"); } } : { getItem: (k: string) => (k === CLAVE_LATERAL ? guardado : null) };
  new Function("localStorage", "document", SCRIPT_LATERAL)(ls, { documentElement: html });
  return html.clases;
}

describe("lib/lateral · preferencia", () => {
  it("abierta por defecto; plegada solo con «plegado»", () => {
    expect(CLAVE_LATERAL).toBe("mclips_lateral");
    expect(leerPlegado({ getItem: () => null })).toBe(false);
    expect(leerPlegado({ getItem: () => "abierto" })).toBe(false);
    expect(leerPlegado({ getItem: () => "plegado" })).toBe(true);
    expect(leerPlegado({ getItem: () => { throw new Error("x"); } })).toBe(false);
    expect(leerPlegado(null)).toBe(false);
  });

  it("guarda «plegado» / «abierto» y no rompe sin almacén", () => {
    const datos = new Map<string, string>();
    const a = { setItem: (k: string, v: string) => void datos.set(k, v) };
    guardarPlegado(a, true);
    expect(datos.get(CLAVE_LATERAL)).toBe("plegado");
    guardarPlegado(a, false);
    expect(datos.get(CLAVE_LATERAL)).toBe("abierto");
    expect(() => guardarPlegado({ setItem: () => { throw new Error("x"); } }, true)).not.toThrow();
  });

  it("aplicarPlegado pone y quita la clase de <html>", () => {
    const r = raizFalsa();
    aplicarPlegado(r, true);
    expect(r.clases.has(CLASE_PLEGADO)).toBe(true);
    aplicarPlegado(r, false);
    expect(r.clases.has(CLASE_PLEGADO)).toBe(false);
  });
});

describe("SCRIPT_LATERAL (antes de pintar)", () => {
  it("hace lo mismo que leerPlegado + aplicarPlegado", () => {
    expect(ejecutarScript("plegado").has(CLASE_PLEGADO)).toBe(true);
    expect(ejecutarScript("abierto").has(CLASE_PLEGADO)).toBe(false);
    expect(ejecutarScript(null).has(CLASE_PLEGADO)).toBe(false);
    expect(() => ejecutarScript(null, true)).not.toThrow();
  });

  it("va en el <head> del layout, junto al del tema", () => {
    const layout = leer("src/app/layout.tsx");
    expect(layout).toMatch(/import \{ SCRIPT_LATERAL \} from "@\/lib\/lateral"/);
    const head = layout.slice(layout.indexOf("<head>"), layout.indexOf("</head>"));
    expect(head).toContain("__html: SCRIPT_TEMA");
    expect(head).toContain("__html: SCRIPT_LATERAL");
  });
});

const estado: EstadoCabecera = { sesion: true, nombre: "Marca", email: "a@b.test", errores: 3 };
const pintar = (e: EstadoCabecera = estado) => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  return renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta: "/", estado: e }, createElement("p", null, "C"))));
};

describe("Cabecera · botón para plegar", () => {
  it("está junto al logo, con aria-expanded y «Contraer el menú»", () => {
    const html = pintar();
    const marca = html.slice(html.indexOf('class="marca"'), html.indexOf("<nav"));
    // Plegada solo queda el logo: el enlace lleva el nombre de la marca.
    expect(marca).toMatch(/<a [^>]*aria-label="Marca"[^>]*href="\/"|<a [^>]*href="\/"[^>]*aria-label="Marca"/);
    expect(marca).toMatch(/<button[^>]*class="ic plegar"[^>]*aria-expanded="true"[^>]*aria-controls="lateral"[^>]*aria-label="Contraer el menú"/);
  });

  it("cada enlace lleva aria-label y data-tip; el nombre va en .txt (lo que se esconde al plegar)", () => {
    const html = pintar();
    const nav = html.slice(html.indexOf("<nav"), html.indexOf("</nav>"));
    const enlaces = [...nav.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    expect(enlaces.length).toBeGreaterThan(5);
    for (const a of enlaces) {
      expect(a).toMatch(/aria-label="[^"]+"/);
      expect(a).toMatch(/data-tip="[^"]+"/);
    }
    expect(nav).toContain('<span class="txt">Inicio</span>');
  });

  it("el contador de Errores: número a la vista (punto al plegar) y entero en el aria-label", () => {
    const nav = pintar().split("<nav")[1];
    expect(nav).toMatch(/<a [^>]*aria-label="Errores · 3 sin arreglar"[^>]*data-tip="Errores"/);
    expect(nav).toMatch(/<span class="num" aria-hidden="true">3<\/span>/);
  });

  it("modo central: el selector de cliente va en .selector-lateral (se esconde al plegar)", () => {
    const html = pintar({ ...estado, rol: "superadmin", quien: "Ana" });
    expect(html).toContain('class="selector-lateral"');
    expect(html).toContain('class="ic plegar"');
    expect(html.split("<nav")[1]).toMatch(/data-tip=/);
  });

  it("textos es/en", () => {
    expect(TEXTOS.es["lat.contraer"]).toBe("Contraer el menú");
    expect(TEXTOS.es["lat.abrir"]).toBe("Abrir el menú");
    expect(TEXTOS.en["lat.contraer"]).toBe("Collapse menu");
    expect(TEXTOS.en["lat.abrir"]).toBe("Expand menu");
  });
});

describe("globals.css · bloque front-facil:L", () => {
  const css = leer("src/app/globals.css");
  const bloque = css.slice(css.indexOf("/* front-facil:L"));

  it("existe, al final y en @layer components", () => {
    expect(css.indexOf("/* front-facil:L")).toBeGreaterThan(0);
    expect(bloque).toMatch(/^\/\* front-facil:L[\s\S]*?\*\/\s*@layer components \{/);
  });

  it("plegada mide 78 px y solo desde 900 px (el cajón móvil no cambia)", () => {
    const media = bloque.indexOf("@media (min-width: 900px)");
    expect(media).toBeGreaterThan(0);
    expect(bloque.slice(media)).toMatch(/\.lateral-plegado \.lateral \{ width: 78px;/);
    // Fuera del @media solo está el botón escondido (no hay botón de plegar en el cajón).
    expect(bloque.slice(0, media)).not.toContain(".lateral-plegado");
    expect(bloque.slice(0, media)).toMatch(/\.plegar \{ display: none;/);
  });

  it("esconde textos y grupos (raya fina), punto en el contador y nombre al pasar el ratón o con el foco", () => {
    expect(bloque).toMatch(/\.lateral-plegado \.lateral \.txt, \.lateral-plegado \.nav \.grupo/);
    expect(bloque).toMatch(/\.lateral-plegado \.nav \[role="group"\] \{ border-top: 1px solid var\(--borde\)/);
    expect(bloque).toMatch(/\.lateral-plegado \.nav \.num \{ width: 8px; height: 8px;[^}]*font-size: 0;/);
    expect(bloque).toMatch(/\.lateral-plegado \.nav a\[data-tip\]:is\(:hover, :focus-visible\)::after \{ content: attr\(data-tip\);/);
    // A la altura del enlace aunque el menú esté desplazado: --tip-y lo pone la Cabecera al pasar el ratón o enfocar.
    expect(bloque).toMatch(/::after \{[^}]*top: var\(--tip-y, 50%\);/);
    const cabecera = leer("src/componentes/Cabecera.tsx");
    expect(cabecera).toMatch(/onMouseOver=\{colocarTip\} onFocus=\{colocarTip\}/);
    expect(cabecera).toContain('setProperty("--tip-y"');
  });
});
