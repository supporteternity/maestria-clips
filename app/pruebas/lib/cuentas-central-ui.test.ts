// @vitest-environment jsdom
// F3a · pantalla Cuentas en modo central: filtro por red, clipper asignado, compartir y ubicación por cuenta o global.
// Front fácil (plan 2026-12-20 §2a, maqueta v3): las mismas tarjetas que en local, con asignar, compartir y Zernio dentro
// de cada tarjeta. Permisos con puede() de lib/permisos; el usuario la ve en solo lectura.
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

import { ACuentas, FormConectar } from "@/componentes/ACuentas";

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

const tarjetas = (b: HTMLElement) => [...b.querySelectorAll("article.cuenta")];

function form(conZernio: boolean, clippers: { id: string; nombre: string }[] | null): HTMLElement {
  const html = renderToStaticMarkup(
    createElement(FormConectar, { redes: ["instagram", "tiktok", "youtube", "facebook"], conZernio, clippers, sub: null, alHecho: () => undefined, alCancelar: () => undefined }),
  );
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

describe("Cuentas en modo central (V.cuentas)", () => {
  it("filtro Todas, Instagram, TikTok, YouTube y Facebook", () => {
    expect(textos(pantalla({ rol: "admin_clippers" }), '[data-filtro-red] button')).toEqual(["Todas", "Instagram", "TikTok", "YouTube", "Facebook"]);
  });

  it("cada cuenta es una tarjeta con el distintivo de su red, su clipper y su estado", () => {
    const b = pantalla({ rol: "clipper" });
    const t = tarjetas(b);
    expect(t).toHaveLength(3);
    expect(t.map((f) => f.querySelector(".red")!.getAttribute("class"))).toEqual(["red ig", "red tt", "red yt"]);
    expect(t.map((f) => f.querySelector("[data-estado]")!.textContent)).toEqual(["Lista", "Sin conectar", "Lista"]);
    expect(t[1].querySelector("[data-clipper]")!.textContent).toContain("Lucía P.");
    expect(b.querySelector("table")).toBeNull();
  });

  it("quien conecta cuentas (admin_clippers) asigna a un clipper y comparte dentro de la tarjeta; el alta deja elegir red y clipper", () => {
    const b = pantalla({ rol: "admin_clippers" });
    expect(tarjetas(b).map((t) => t.querySelectorAll("select[data-asignar]").length)).toEqual([1, 1, 1]);
    expect(textos(b, "article.cuenta button[data-compartir]")).toEqual(["Compartir", "Compartir", "Dejar de compartir"]);
    expect(b.querySelector("button[data-conectar]")).not.toBeNull();
    const f = form(true, CLIPPERS);
    expect([...f.querySelectorAll('input[name="red"]')].map((r) => r.getAttribute("value"))).toEqual(["instagram", "tiktok", "youtube", "facebook"]);
    expect(textos(f, "select[name=clipper] option")).toEqual(["Sin asignar", "Mateo R.", "Lucía P."]);
  });

  it("el clipper no asigna a otros: ve el nombre y comparte solo las suyas", () => {
    const b = pantalla({ rol: "clipper" });
    expect(b.querySelectorAll("select[data-asignar]")).toHaveLength(0);
    expect(b.querySelectorAll("article.cuenta button[data-compartir]")).toHaveLength(1);
    expect(b.querySelector("button[data-conectar]")).not.toBeNull();
    const f = form(false, null);
    expect(f.querySelector("select[name=clipper]")).toBeNull();
    expect(f.querySelectorAll('input[name="red"]')).toHaveLength(4);
  });

  it("S2-2: el clipper no pone el id de Zernio, ni al dar de alta ni en su cuenta sin él; quien conecta cuentas, sí", () => {
    const b = pantalla({ rol: "clipper", yo: LUCIA });
    expect(b.querySelector('input[aria-label="Id de Zernio de @hugo.clips.lucia"]')).toBeNull();
    expect(tarjetas(b)[1].querySelector(".falta")!.textContent).toContain("Sin id de Zernio: lo pone dirección");
    expect(form(false, null).querySelector("#conectar-zernio")).toBeNull();
    const g = pantalla({ rol: "admin_clippers" });
    const falta = tarjetas(g)[1].querySelector(".falta")!;
    expect(falta.textContent).toContain("Falta conectarla para publicar");
    expect(falta.querySelector('input[aria-label="Id de Zernio de @hugo.clips.lucia"]')).not.toBeNull();
    expect(form(true, CLIPPERS).querySelector("#conectar-zernio")).not.toBeNull();
  });

  it("el usuario la ve en solo lectura: sin conectar, sin botones ni selectores en las tarjetas y sin pestaña de ubicaciones", () => {
    const b = pantalla({ rol: "usuario" });
    expect(b.textContent).toContain("Solo lectura");
    expect(b.querySelector("button[data-conectar]")).toBeNull();
    expect(b.querySelectorAll("form")).toHaveLength(0);
    expect(b.querySelectorAll("article.cuenta button, article.cuenta select")).toHaveLength(0);
    expect(b.querySelector('[role="tablist"]')).toBeNull();
  });

  it("metas al día (20261229000100): admin y director las editan; admin de clippers, clipper y usuario solo las ven", () => {
    for (const rol of ["admin", "director", "superadmin"]) {
      const b = pantalla({ rol });
      expect(b.querySelectorAll("article.cuenta details [data-metas] input")).toHaveLength(6);
      expect(b.querySelector('input[aria-label="Reels normales al día de @hugo.clips.mateo"]')!.getAttribute("value")).toBe("3");
    }
    for (const rol of ["admin_clippers", "clipper", "usuario"]) {
      const b = pantalla({ rol });
      expect(b.querySelectorAll("article.cuenta [data-metas] input")).toHaveLength(0);
      expect(b.querySelector("article.cuenta [data-metas]")!.textContent).toMatch(/3.*Reels normales al día.*—.*Trial Reels al día/);
    }
  });

  it("ubicación global: sin selector por cuenta y con el aviso de que es la misma para todas", () => {
    const b = pantalla({ rol: "admin", ubicacion_modo: "global" });
    expect(b.querySelectorAll("article.cuenta select[data-ubicacion]")).toHaveLength(0);
    expect(textos(b, "article.cuenta [data-ubicacion-global]")[0]).toBe("La misma para todas");
  });

  it("ubicación por cuenta: un selector por cuenta, dentro de «Ajustes de la cuenta»", () => {
    expect(pantalla({ rol: "admin" }).querySelectorAll("article.cuenta details select[data-ubicacion]")).toHaveLength(3);
  });

  it("en inglés", () => {
    const b = pantalla({ rol: "usuario", ubicacion_modo: "global" }, "en");
    expect(textos(b, "[data-filtro-red] button")).toEqual(["All", "Instagram", "TikTok", "YouTube", "Facebook"]);
    expect(b.textContent).toContain("Read only");
    expect(textos(b, "article.cuenta [data-ubicacion-global]")[0]).toBe("The same for all");
  });

  // B8 (pasada visual, 375 px): las pestañas salían de la pantalla. Ahora se parten y las tarjetas van en rejilla.
  it("en móvil: el filtro se parte y las tarjetas van en la rejilla .cuentas", () => {
    const b = pantalla({ rol: "admin" });
    const clases = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);
    expect(clases(b.querySelector("[data-filtro-red]"))).toEqual(expect.arrayContaining(["flex-wrap", "max-w-full"]));
    expect(b.querySelector("article.cuenta")!.parentElement!.className).toBe("cuentas");
  });
});
