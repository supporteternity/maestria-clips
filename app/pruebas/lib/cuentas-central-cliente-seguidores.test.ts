// @vitest-environment jsdom
// R4 · Cuentas en modo central: cada tarjeta dice el cliente activo (su marca local lleva su nombre) y los seguidores.
// Los seguidores no se guardan en la base local ni en el central: se enseña un guion (no se llama a Zernio para pintar).
// Front fácil (plan 2026-12-20 §2a): de columnas de tabla a la línea de debajo del @usuario en la tarjeta.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";

const estado = vi.hoisted(() => ({ idioma: "es" as "es" | "en", marca: { ubicacion_defecto_id: null, nombre: "Hugo · Digital Guidance" } as Record<string, unknown> | undefined }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return {
    ...real,
    useIdioma: () => ({ idioma: estado.idioma, cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir(estado.idioma, k, v) }),
  };
});

const MATEO = "00000000-0000-4000-a000-000000000005";
const CUENTAS = [
  { id: "C1", red: "instagram", usuario: "hugo.clips.mateo", zernio_cuenta_id: "zr1", estado: "activa", ubicacion_id: null, clipper_id: MATEO, compartida: false },
  { id: "C2", red: "tiktok", usuario: "hugo.clips.lucia", zernio_cuenta_id: "zr2", estado: "activa", ubicacion_id: null, clipper_id: null, compartida: false },
];
vi.mock("@/componentes/useCarga", () => ({
  useCarga: (ruta: string) => {
    const datos: Record<string, unknown> = {
      "/api/cuentas": { cuentas: CUENTAS, central: { rol: "admin", yo: MATEO, ubicacion_modo: "por_cuenta", clippers: [{ id: MATEO, nombre: "Mateo R." }] } },
      "/api/ubicaciones": { ubicaciones: [] },
      "/api/marca": estado.marca,
    };
    return { carga: { cargando: false, datos: datos[ruta] }, recargar: () => undefined, refrescar: () => undefined };
  },
}));

import { ACuentas } from "@/componentes/ACuentas";

function pantalla(idioma: "es" | "en" = "es"): HTMLElement {
  estado.idioma = idioma;
  const html = renderToStaticMarkup(createElement(ACuentas));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

const textos = (b: HTMLElement, sel: string) => [...b.querySelectorAll(sel)].map((e) => e.textContent?.trim());

afterEach(() => {
  estado.idioma = "es";
  estado.marca = { ubicacion_defecto_id: null, nombre: "Hugo · Digital Guidance" };
});

describe("Cuentas en modo central: cliente y seguidores en la tarjeta", () => {
  it("cada tarjeta lleva el nombre del cliente activo y un guion en seguidores (no hay dato guardado)", () => {
    const b = pantalla();
    expect(textos(b, "article.cuenta [data-cliente]")).toEqual(["Hugo · Digital Guidance", "Hugo · Digital Guidance"]);
    expect(textos(b, "article.cuenta [data-seguidores]")).toEqual(["—", "—"]);
  });

  it("sin el nombre del cliente, guion", () => {
    estado.marca = undefined;
    expect(textos(pantalla(), "article.cuenta [data-cliente]")).toEqual(["—", "—"]);
  });

  it("en inglés", () => {
    const b = pantalla("en");
    expect(textos(b, '[role="tab"]')).toEqual(["Accounts · 2", "Locations"]);
    expect(textos(b, "article.cuenta [data-estado]")).toEqual(["Ready", "Ready"]);
  });
});
