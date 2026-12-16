// @vitest-environment jsdom
// R4 · V2-FR-070 en la pantalla Formación: «Editar» y «Borrar» (con confirmación) para quien crea lecciones. Las de
// «para todos» (cliente null) solo las toca el superadmin, como la RLS del central.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";

vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});

import { FormacionCuerpo, formDeLeccion, cuerpoLeccion } from "@/componentes/Formacion";
import type { DatosFormacion } from "@/app/api/central/formacion/tipos";

const HUGO = "01JCJ0HN000000000000000000";
const datos: DatosFormacion = {
  cliente: { id: HUGO, nombre: "Hugo · Digital Guidance" },
  rol: "admin",
  puede_crear: true,
  lecciones: [
    { id: "L1", cliente_id: null, titulo: "Para todos", duracion: "", video_url: null, video_embebido: null, resumen: "", pasos: [], mapa: [], orden: 1, vista: false },
    { id: "L2", cliente_id: HUGO, titulo: "De Hugo", duracion: "8 min", video_url: "https://iframe.mediadelivery.net/play/1/a", video_embebido: null, resumen: "R", pasos: ["uno", "dos"], mapa: ["a"], orden: 2, vista: false },
  ],
};

const base = { pestana: "resumen" as const, alElegir: () => {}, alPestana: () => {}, alMarcar: () => {}, alNueva: () => {}, marcando: false, alEditar: () => {}, alPedirBorrar: () => {}, alBorrar: () => {} };
const pintar = (props: Partial<Parameters<typeof FormacionCuerpo>[0]> & { elegida: string }) => {
  const html = renderToStaticMarkup(createElement(FormacionCuerpo, { datos, ...base, ...props }));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
};
const botones = (b: HTMLElement) => [...b.querySelectorAll("button")].map((x) => x.textContent?.trim());

describe("Formación: editar y borrar una lección", () => {
  it("el admin ve «Editar» y «Borrar» en una lección de su cliente", () => {
    const b = pintar({ elegida: "L2" });
    expect(botones(b)).toEqual(expect.arrayContaining(["Editar", "Borrar"]));
  });

  it("en una de «para todos», el admin no; el superadmin sí", () => {
    expect(botones(pintar({ elegida: "L1" }))).not.toContain("Editar");
    expect(botones(pintar({ elegida: "L1" }))).not.toContain("Borrar");
    expect(botones(pintar({ elegida: "L1", datos: { ...datos, rol: "superadmin" } }))).toEqual(expect.arrayContaining(["Editar", "Borrar"]));
  });

  it("quien no crea lecciones no ve ni «Editar» ni «Borrar»", () => {
    const b = pintar({ elegida: "L2", datos: { ...datos, rol: "clipper", puede_crear: false } });
    expect(botones(b)).not.toContain("Editar");
    expect(botones(b)).not.toContain("Borrar");
  });

  it("al pedir borrar, pregunta antes con el título y deja cancelar", () => {
    const b = pintar({ elegida: "L2", porBorrar: "L2" });
    const caja = b.querySelector('[role="alertdialog"]')!;
    expect(caja.textContent).toContain("¿Borrar «De Hugo»?");
    expect(botones(caja as HTMLElement)).toEqual(["Cancelar", "Sí, borrar"]);
  });

  it("el formulario de editar sale relleno con la lección y manda lo mismo que tiene", () => {
    const f = formDeLeccion(datos.lecciones[1]);
    expect(f).toEqual({ titulo: "De Hugo", duracion: "8 min", video_url: "https://iframe.mediadelivery.net/play/1/a", resumen: "R", pasos: "uno\ndos", mapa: "a", para_todos: false });
    expect(cuerpoLeccion(f)).toMatchObject({ titulo: "De Hugo", pasos: ["uno", "dos"], mapa: ["a"] });
  });
});
