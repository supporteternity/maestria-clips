// @vitest-environment jsdom
// F3a · pantalla Cuentas en modo central (maqueta v2, V.cuentas): pestañas por red, clipper asignado, compartir y
// ubicación por cuenta o global. Permisos con puede() de lib/permisos; el usuario la ve en solo lectura.
// En modo local (sin `central` en GET /api/cuentas) la pantalla sigue como en la v1 (cuentas-tabla-ancho.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";

const estado = vi.hoisted(() => ({ idioma: "es" as "es" | "en", central: {} as Record<string, unknown> }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return {
    ...real,
    useIdioma: () => ({ idioma: estado.idioma, cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir(estado.idioma, k, v) }),
  };
});

const MATEO = "00000000-0000-4000-a000-000000000005";
const LUCIA = "00000000-0000-4000-a000-000000000006";
const CUENTAS = [
  { id: "C1", red: "instagram", usuario: "hugo.clips.mateo", zernio_cuenta_id: "zr1", estado: "activa", ubicacion_id: null, clipper_id: MATEO, compartida: false, meta_reels_dia: 3, meta_trials_dia: null },
  { id: "C2", red: "tiktok", usuario: "hugo.clips.lucia", zernio_cuenta_id: null, estado: "activa", ubicacion_id: "U1", clipper_id: LUCIA, compartida: false },
  { id: "C3", red: "youtube", usuario: "hugodigital", zernio_cuenta_id: "zr3", estado: "activa", ubicacion_id: null, clipper_id: null, compartida: true },
];
vi.mock("@/componentes/useCarga", () => ({
  useCarga: (ruta: string) => {
    const datos: Record<string, unknown> = {
      "/api/cuentas": { cuentas: CUENTAS, central: estado.central },
      "/api/ubicaciones": { ubicaciones: [{ id: "U1", ciudad: "Newark", estado: "New Jersey", pais: "Estados Unidos", codigo: "US", latitud: 40.7, longitud: -74.1 }] },
      "/api/marca": { ubicacion_defecto_id: null },
    };
    return { carga: { cargando: false, datos: datos[ruta] }, recargar: () => undefined, refrescar: () => undefined };
  },
}));

import { ACuentas } from "@/componentes/ACuentas";

const CLIPPERS = [{ id: MATEO, nombre: "Mateo R." }, { id: LUCIA, nombre: "Lucía P." }];

function pantalla(central: Record<string, unknown>, idioma: "es" | "en" = "es"): HTMLElement {
  estado.idioma = idioma;
  estado.central = { ubicacion_modo: "por_cuenta", clippers: CLIPPERS, yo: MATEO, ...central };
  const html = renderToStaticMarkup(createElement(ACuentas));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

const textos = (b: HTMLElement, sel: string) => [...b.querySelectorAll(sel)].map((e) => e.textContent?.trim());

afterEach(() => {
  estado.idioma = "es";
});

describe("Cuentas en modo central (V.cuentas)", () => {
  it("pestañas Todas, Instagram, TikTok, YouTube y Facebook", () => {
    expect(textos(pantalla({ rol: "admin_clippers" }), '[data-filtro-red] button')).toEqual(["Todas", "Instagram", "TikTok", "YouTube", "Facebook"]);
  });

  it("cada cuenta con el distintivo de su red, su clipper y su estado", () => {
    const b = pantalla({ rol: "admin_clippers" });
    const filas = [...b.querySelectorAll("tbody tr")];
    expect(filas).toHaveLength(3);
    expect(filas.map((f) => f.querySelector(".red")!.getAttribute("class"))).toEqual(["red ig flex-none", "red tt flex-none", "red yt flex-none"]);
    expect(b.querySelector("thead")!.textContent).toMatch(/Cuenta.*Clipper.*Ubicación.*Estado/);
  });

  it("quien conecta cuentas (admin_clippers) asigna a un clipper y comparte; el alta deja elegir red y clipper", () => {
    const b = pantalla({ rol: "admin_clippers" });
    expect(b.querySelectorAll("tbody select[data-asignar]")).toHaveLength(3);
    expect(textos(b, "tbody button[data-compartir]")).toEqual(["Compartir", "Compartir", "Dejar de compartir"]);
    expect(textos(b, "select[name=red] option")).toEqual(["Instagram", "TikTok", "YouTube", "Facebook"]);
    expect(textos(b, "select[name=clipper] option")).toEqual(["Sin asignar", "Mateo R.", "Lucía P."]);
  });

  it("el clipper no asigna a otros: ve el nombre, comparte solo las suyas y da de alta a su nombre", () => {
    const b = pantalla({ rol: "clipper" });
    expect(b.querySelectorAll("select[data-asignar]")).toHaveLength(0);
    expect(b.querySelector("tbody")!.textContent).toContain("Lucía P.");
    expect(b.querySelectorAll("tbody button[data-compartir]")).toHaveLength(1);
    expect(b.querySelector("select[name=clipper]")).toBeNull();
    expect(b.querySelector("select[name=red]")).not.toBeNull();
  });

  it("S2-2: el clipper no pone el id de Zernio, ni al dar de alta ni en su cuenta sin él; quien conecta cuentas, sí", () => {
    const b = pantalla({ rol: "clipper", yo: LUCIA });
    expect(b.querySelector('input[aria-label="Id de Zernio de @hugo.clips.lucia"]')).toBeNull();
    expect(b.textContent).not.toContain("Identificador de la cuenta en Zernio");
    expect(b.querySelector("tbody")!.textContent).toContain("Sin id de Zernio: lo pone dirección");
    // El texto del alta tampoco le pide el id de Zernio.
    expect(b.textContent).not.toContain("el id que te da Zernio");
    expect(b.textContent).toContain("El id de Zernio lo pone dirección");
    const g = pantalla({ rol: "admin_clippers" });
    expect(g.querySelector('input[aria-label="Id de Zernio de @hugo.clips.lucia"]')).not.toBeNull();
    expect(g.textContent).toContain("Identificador de la cuenta en Zernio");
    expect(g.textContent).toContain("el id que te da Zernio");
  });

  it("el usuario la ve en solo lectura: sin alta, sin botones y sin selectores", () => {
    const b = pantalla({ rol: "usuario" });
    expect(b.textContent).toContain("Solo lectura");
    expect(b.querySelectorAll("form")).toHaveLength(0);
    expect(b.querySelectorAll("tbody button, tbody select")).toHaveLength(0);
  });

  it("metas al día (20261229000100): admin y director las editan; admin de clippers, clipper y usuario solo las ven", () => {
    for (const rol of ["admin", "director", "superadmin"]) {
      const b = pantalla({ rol });
      expect(b.querySelector("thead")!.textContent).toContain("Metas al día");
      expect(b.querySelectorAll("tbody [data-metas] input")).toHaveLength(6);
      expect(b.querySelector('input[aria-label="Reels normales al día de @hugo.clips.mateo"]')!.getAttribute("value")).toBe("3");
    }
    for (const rol of ["admin_clippers", "clipper", "usuario"]) {
      const b = pantalla({ rol });
      expect(b.querySelectorAll("tbody [data-metas] input")).toHaveLength(0);
      expect(b.querySelector("tbody [data-metas]")!.textContent).toMatch(/3.*Reels normales al día.*—.*Trial Reels al día/);
    }
  });

  it("ubicación global: sin selector por cuenta y con el aviso de que es la misma para todas", () => {
    const b = pantalla({ rol: "admin", ubicacion_modo: "global" });
    expect(b.querySelectorAll("tbody select[data-ubicacion]")).toHaveLength(0);
    expect(textos(b, "tbody td[data-ubicacion-global]")[0]).toBe("La misma para todas");
  });

  it("ubicación por cuenta: un selector por cuenta", () => {
    expect(pantalla({ rol: "admin" }).querySelectorAll("tbody select[data-ubicacion]")).toHaveLength(3);
  });

  it("en inglés", () => {
    const b = pantalla({ rol: "usuario", ubicacion_modo: "global" }, "en");
    expect(textos(b, "[data-filtro-red] button")).toEqual(["All", "Instagram", "TikTok", "YouTube", "Facebook"]);
    expect(b.textContent).toContain("Read only");
    expect(textos(b, "tbody td[data-ubicacion-global]")[0]).toBe("The same for all");
  });

  // B8 (pasada visual, 375 px): las pestañas salían de la pantalla (412 px de ancho) y la tabla aplastaba el usuario
  // letra a letra y el campo de Zernio a 20 px. Ahora las pestañas se parten y la tabla se desplaza dentro de su caja.
  it("en móvil: las pestañas se parten y la tabla se desplaza en su caja sin aplastar las celdas", () => {
    const b = pantalla({ rol: "admin" });
    const clases = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);
    expect(clases(b.querySelector("[data-filtro-red]"))).toEqual(expect.arrayContaining(["flex-wrap", "max-w-full"]));
    const tabla = b.querySelector("table");
    expect(clases(tabla?.parentElement ?? null)).toContain("overflow-x-auto");
    expect(clases(tabla).some((c) => /^min-w-\[\d+px\]$/.test(c))).toBe(true);
  });
});
