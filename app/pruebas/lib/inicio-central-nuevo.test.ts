// @vitest-environment jsdom
// Inicio nuevo en modo central (19-dic, opción A): los bloques de hoy del Inicio local ARRIBA en HoyClipper (sus cuentas)
// e InicioEquipo (todas, con el panel de siempre dentro de «Más datos» plegado). Metas por cuenta del central.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir } from "@/i18n/textos";

const ROUTER = { push: () => undefined, replace: () => undefined };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { BloquesHoy, resumenInicio } = await import("@/componentes/Inicio");
const { HoyClipper } = await import("@/componentes/HoyClipper");
const { InicioEquipo } = await import("@/componentes/InicioEquipo");
type DatosInicio = Parameters<typeof resumenInicio>[0];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (c: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", c, v);
const AHORA = new Date("2026-12-19T15:00:00");

function pintar(parcial: Partial<DatosInicio>): Document {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
  const d: DatosInicio = { brutos: [], clips: [], trabajos: [], publicaciones: [], cuentas: [], versiones_listas: {}, ...parcial };
  const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(BloquesHoy, { resumen: resumenInicio(d, AHORA) })));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BloquesHoy en modo central", () => {
  it("sin metas y sin permiso para ponerlas: «Tu admin aún no ha puesto metas», sin botón a /cuentas", () => {
    const s = pintar({ cuentas: [{ id: "CA", usuario: "cuenta.a" }], puede_editar_metas: false }).querySelector('section[aria-labelledby="inicio-objetivos"]')!;
    expect(s.textContent).toContain(ES("ini.hoy_obj_sin_permiso"));
    expect(s.querySelector('a[href="/cuentas"]')).toBeNull();
  });

  it("sin metas y con permiso: el botón a /cuentas", () => {
    const s = pintar({ cuentas: [{ id: "CA", usuario: "cuenta.a" }], puede_editar_metas: true }).querySelector('section[aria-labelledby="inicio-objetivos"]')!;
    expect(s.querySelector("a")?.getAttribute("href")).toBe("/cuentas");
  });

  it("sin red: los objetivos con lo último leído y el aviso", () => {
    const s = pintar({ cuentas: [{ id: "CA", usuario: "cuenta.a", meta_reels_dia: 2 }], objetivos_sin_conexion: true }).querySelector('section[aria-labelledby="inicio-objetivos"]')!;
    expect(s.textContent).toContain(ES("ini.hoy_obj_sin_red"));
    expect(s.querySelector("summary")?.textContent).toContain("@cuenta.a · 0/2");
  });
});

describe("HoyClipper e InicioEquipo: el Inicio nuevo arriba", () => {
  let raiz: Root | null = null;
  afterEach(async () => {
    if (raiz) await act(async () => raiz!.unmount());
    raiz = null;
  });

  async function montar(componente: () => unknown) {
    const urls: string[] = [];
    const json = (c: unknown) => new Response(JSON.stringify(c), { status: 200, headers: { "content-type": "application/json" } });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const url = String(entrada);
        urls.push(url);
        if (url === "/api/sesion") return json({ sesion_abierta: true });
        if (url.startsWith("/api/central/objetivos"))
          return json({
            cuentas: [{ id: "CA", usuario: "cuenta.a", meta_reels_dia: 1, meta_trials_dia: null }],
            publicaciones: [],
            versiones_listas: { CA: 2 },
            puede_editar_metas: false,
            sin_conexion: false,
          });
        if (url === "/api/trabajos") return json({ trabajos: [] });
        if (/^\/api\/central\/(hoy|panel)/.test(url)) return new Response(JSON.stringify({ error: { codigo: "sin_conexion", mensaje: "sin red" } }), { status: 503, headers: { "content-type": "application/json" } });
        return json({});
      }),
    );
    const caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(componente as () => null))));
    for (let i = 0; i < 50 && !caja.querySelector('[aria-labelledby="inicio-objetivos"]'); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    return { caja, urls };
  }

  it("el clipper: Toca publicar y Objetivos de hoy arriba, leídos de /api/central/objetivos con la zona", async () => {
    const { caja, urls } = await montar(HoyClipper);
    expect(urls.some((u) => /^\/api\/central\/objetivos\?zona=/.test(u))).toBe(true);
    expect(caja.querySelector('[aria-labelledby="inicio-toca"] a')?.getAttribute("href")).toBe("/publicar?cuenta=CA&tipo=normal");
    expect(caja.querySelector('[aria-labelledby="inicio-objetivos"]')?.textContent).toContain("@cuenta.a · 0/1");
    // QA: el Inicio central tiene su <h1> (solo para lectores de pantalla, como el local) y debajo los bloques de hoy.
    expect(caja.firstElementChild?.outerHTML).toBe(`<h1 class="sr-only">${ES("nav.bienvenida")}</h1>`);
    expect(caja.querySelectorAll("h1")).toHaveLength(1);
    // Lo de siempre del clipper, debajo (aquí en su aviso de error, porque /api/central/hoy no da datos en esta prueba).
    expect(caja.firstElementChild?.nextElementSibling?.getAttribute("aria-labelledby")).toBe("inicio-hoy");
    caja.remove();
  });

  it("el resto de roles: los bloques arriba y el panel de siempre dentro de «Más datos», plegado", async () => {
    const { caja } = await montar(InicioEquipo);
    expect(caja.firstElementChild?.tagName).toBe("H1");
    expect(caja.querySelectorAll("h1")).toHaveLength(1);
    expect(caja.firstElementChild?.nextElementSibling?.getAttribute("aria-labelledby")).toBe("inicio-hoy");
    const mas = caja.querySelector("details.mas-datos")!;
    expect(mas.hasAttribute("open")).toBe(false);
    expect(mas.querySelector("summary")?.textContent).toBe(ES("ini.hoy_mas_datos"));
    expect(caja.querySelector('[aria-labelledby="inicio-objetivos"]')!.compareDocumentPosition(mas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    caja.remove();
  });
});

describe("<h1> del Inicio mientras carga (QA)", () => {
  it("local y central: el <h1> ya está con el esqueleto", async () => {
    const { Inicio, InicioHoyCentral } = await import("@/componentes/Inicio");
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
    for (const C of [Inicio, InicioHoyCentral]) {
      const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(C)));
      expect(html).toContain('aria-busy="true"');
      expect(html.startsWith(`<h1 class="sr-only">${ES("nav.bienvenida")}</h1>`)).toBe(true);
    }
  });
});
