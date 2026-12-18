// @vitest-environment jsdom
// Pasada visual, hallazgo 5: el logo propio de la marca (p. ej. una M marino sobre transparente) desaparecía en oscuro.
// 18-dic (cliente: «sin el cuadrado blanco»): el logo llena su recuadro (.logo-propio), teñido de su color, marino si es claro
// o del color de su propio fondo. Diseño: docs/superpowers/specs/2026-12-18-logo-sin-placa-blanca-design.md
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push() {}, replace() {} }) }));

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { Cabecera, LogoPropio, tonoDeLogo } = await import("@/componentes/Cabecera");
const { FilaLogo } = await import("@/componentes/GMarca");
const { EncabezadoBienvenida, CapaBienvenida } = await import("@/componentes/Onboarding");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Imagen de n píxeles RGBA iguales más `transparentes` píxeles con alfa 0. */
function pixeles(rgba: [number, number, number, number], n: number, transparentes = 0): Uint8ClampedArray {
  const d = new Uint8ClampedArray((n + transparentes) * 4);
  for (let i = 0; i < n; i++) d.set(rgba, i * 4);
  return d;
}

describe("tonoDeLogo", () => {
  it("logo oscuro o de color sobre transparente: tono oscuro, con su color para el tinte del recuadro", () => {
    expect(tonoDeLogo(pixeles([13, 27, 70, 255], 100, 300))).toEqual({ tono: "oscuro", color: "#0D1B46" }); // la M marino sembrada
    expect(tonoDeLogo(pixeles([192, 44, 59, 255], 100, 300)).tono).toBe("oscuro"); // rojo
  });

  it("logo claro sobre transparente (blanco, amarillo): tono claro (recuadro marino)", () => {
    expect(tonoDeLogo(pixeles([255, 255, 255, 255], 100, 300)).tono).toBe("claro");
    expect(tonoDeLogo(pixeles([250, 220, 60, 255], 100, 300)).tono).toBe("claro");
  });

  it("logo con su propio fondo (casi sin transparencia): tono fondo, con el color del borde para llenar el recuadro", () => {
    expect(tonoDeLogo(pixeles([26, 60, 143, 255], 400), 20)).toEqual({ tono: "fondo", color: "#1A3C8F" });
    // El color sale del borde, no del centro.
    const d = pixeles([255, 0, 0, 255], 400);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) d.set([0, 0, 0, 255], (y * 20 + x) * 4);
    expect(tonoDeLogo(d, 20)).toEqual({ tono: "fondo", color: "#FF0000" });
  });

  it("con fondo propio y esquinas transparentes (icono de app, rectángulo redondeado): el color del borde visible, no oscurecido", () => {
    // Rectángulo naranja de 24×24 con radio 5: ~93 % visible, las esquinas a (0,0,0,0) como las devuelve el canvas.
    const d = new Uint8ClampedArray(24 * 24 * 4);
    for (let y = 0; y < 24; y++)
      for (let x = 0; x < 24; x++) {
        const cx = Math.min(Math.max(x + 0.5, 5), 19), cy = Math.min(Math.max(y + 0.5, 5), 19);
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= 25) d.set([242, 140, 40, 255], (y * 24 + x) * 4);
      }
    expect(tonoDeLogo(d)).toEqual({ tono: "fondo", color: "#F28C28" });
  });

  it("logos de tono medio (naranja, cian, verde, coral): el recuadro elegido les da al menos 3:1 en su peor extremo", () => {
    const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    const L = ([r, g, b]: number[]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const contraste = (a: number[], b: number[]) => (Math.max(L(a), L(b)) + 0.05) / (Math.min(L(a), L(b)) + 0.05);
    // Extremos del degradado de globals.css: «oscuro» = su color al 22 % y al 38 % con blanco; «claro» = #1c2e6a → --marino.
    const caja = (c: number[], tono: string) => (tono === "claro" ? [[0x1c, 0x2e, 0x6a], [0x0d, 0x1b, 0x46]] : [0.22, 0.38].map((p) => c.map((x) => x * p + 255 * (1 - p))));
    for (const c of [[242, 140, 40], [0, 160, 224], [76, 175, 80], [255, 87, 34], [13, 27, 70], [255, 255, 255], [192, 44, 59]]) {
      const { tono } = tonoDeLogo(pixeles([c[0], c[1], c[2], 255], 100, 300));
      const peor = Math.min(...caja(c, tono).map((f) => contraste(c, f)));
      expect(peor, `${c} → ${tono}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("sin píxeles visibles o sin datos: tono oscuro sin color (el tinte del primario)", () => {
    expect(tonoDeLogo(pixeles([255, 255, 255, 0], 0, 400))).toEqual({ tono: "oscuro", color: null });
    expect(tonoDeLogo(new Uint8ClampedArray(0))).toEqual({ tono: "oscuro", color: null });
    // Casi transparentes (alfa < 50 %) no cuentan.
    expect(tonoDeLogo(pixeles([255, 255, 255, 60], 100, 300)).color).toBeNull();
  });
});

const conIdioma = (hijo: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(ProveedorIdioma, null, hijo));
/** El primer `<span class="logo-propio …" data-tono="…"><img …></span>` del HTML. */
const placa = (html: string) => /<span class="logo-propio[^"]*" data-tono="(fondo|oscuro|claro)"[^>]*><img [^>]*src="(\/api\/marca\/logo[^"]*)"[^>]*\/?><\/span>/.exec(html);

describe("LogoPropio y sus sitios", () => {
  it("pinta el recuadro (tono oscuro, sin placa blanca, mientras carga) con la imagen dentro", () => {
    const html = renderToStaticMarkup(createElement(LogoPropio, { src: "/api/marca/logo?v=1", className: "h-10 w-10" }));
    const p = placa(html);
    expect(p, html).not.toBeNull();
    expect(p![1]).toBe("oscuro");
    expect(html).toContain("h-10 w-10");
  });

  it("Mi marca, la entrada y la capa «Bienvenida» usan la placa con el logo propio", () => {
    for (const html of [
      conIdioma(createElement(FilaLogo, { ruta: "marca/logo-X.png", ocupado: null, alQuitar: () => {} })),
      conIdioma(createElement(EncabezadoBienvenida, { marca: { nombre: "Estudio Ana", tiene_logo: true } })),
      conIdioma(createElement(CapaBienvenida, { marca: { nombre: "Estudio Ana", tiene_logo: true }, saliendo: false })),
    ]) {
      expect(placa(html), html).not.toBeNull();
    }
  });

  it("sin logo propio, sigue el de Maestria sin placa", () => {
    const html = conIdioma(createElement(FilaLogo, { ruta: null, ocupado: null, alQuitar: () => {} }));
    expect(html).toContain("logo-maestria");
    expect(html).not.toContain("logo-propio");
  });
});

describe("cabecera (barra lateral) con logo propio", () => {
  let raiz: Root | null = null;
  let caja: HTMLDivElement;
  afterEach(async () => {
    if (raiz) await act(async () => raiz!.unmount());
    raiz = null;
    caja?.remove();
    vi.unstubAllGlobals();
  });

  it("al cargar el logo, lo pinta dentro de la placa", async () => {
    const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const url = String(entrada);
        if (url === "/api/sesion") return json({ hay_cuenta: true, sesion_abierta: true, persona: { email: "a@b.c" } });
        if (url === "/api/marca") return json({ nombre: "Marca" });
        if (url === "/api/marca/publica") return json({ nombre: "Marca", tiene_logo: true });
        if (url.startsWith("/api/errores")) return json({ errores: [] });
        return json({});
      }),
    );
    // jsdom no carga imágenes: la precarga de LogoMarca responde enseguida.
    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        set src(_: string) {
          setTimeout(() => this.onload?.(), 0);
        }
      },
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(Cabecera, null, createElement("p", null, "x")))));
    for (let i = 0; i < 100 && !caja.querySelector(".logo-propio"); i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
    }
    const p = caja.querySelector(".logo-propio");
    expect(p, caja.innerHTML).not.toBeNull();
    expect(p!.getAttribute("data-tono")).toBe("oscuro");
    expect(p!.querySelector("img")?.getAttribute("src")).toMatch(/^\/api\/marca\/logo\?v=/);
  });
});

describe("globals.css", () => {
  const css = readFileSync(join(__dirname, "../../src/app/globals.css"), "utf8");
  const reglas = [...css.matchAll(/([^{}]*\.logo-propio[^{}]*)\{([^}]*)\}/g)].map((m) => ({ selector: m[1].trim(), cuerpo: m[2] }));

  it("sin placa blanca: el recuadro se tiñe del color del logo, marino para logos claros y del fondo del logo si lo trae", () => {
    const todo = reglas.map((r) => r.cuerpo).join("\n");
    expect(todo).not.toMatch(/#f1f4fa|linear-gradient\(180deg, #fff/); // la placa blanca de antes
    expect(reglas.some((r) => /^\.logo-propio$/.test(r.selector.split("\n").pop()!.trim()) && /var\(--logo-color/.test(r.cuerpo))).toBe(true);
    expect(reglas.some((r) => r.selector.includes('[data-tono="claro"]') && /--marino/.test(r.cuerpo))).toBe(true);
    expect(reglas.some((r) => r.selector.includes('[data-tono="fondo"]') && /background:\s*var\(--logo-color/.test(r.cuerpo))).toBe(true);
    // Tono oscuro: un tinte de verdad de su color (≥ 22 %), no un blanco con un toque; ni en claro ni en oscuro.
    const tintes = reglas.filter((r) => /\.logo-propio$/.test(r.selector) && /background/.test(r.cuerpo)).flatMap((r) => [...r.cuerpo.matchAll(/--logo-color[^)]*\)\)\s*(\d+)%/g)].map((m) => Number(m[1])));
    expect(tintes.length).toBeGreaterThan(0);
    for (const t of tintes) expect(t).toBeGreaterThanOrEqual(22);
    // El logo llena su recuadro, entero y sin deformar: contain (nunca cover); con su fondo, al 94 % para que el redondeo no lo corte.
    const img = reglas.find((r) => r.selector.endsWith(".logo-propio > img"));
    expect(img?.cuerpo).toMatch(/object-fit:\s*contain/);
    expect(reglas.some((r) => r.selector.includes('[data-tono="fondo"] > img') && /width:\s*94%/.test(r.cuerpo))).toBe(true);
    for (const r of reglas) expect(r.cuerpo, r.selector).not.toMatch(/object-fit:\s*cover|padding:\s*[\d.]+%/);
  });

  it("no recolorea el logo (ni filter ni invert)", () => {
    for (const r of reglas) expect(r.cuerpo, r.selector).not.toMatch(/filter|invert|mix-blend/);
  });
});
