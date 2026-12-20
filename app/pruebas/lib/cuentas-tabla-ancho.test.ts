// @vitest-environment jsdom
// Cuentas · la tabla de cuentas conectadas a 640–1024 px (docs/superpowers/specs/2026-12-14-cuentas-tabla-ancho-design.md).
// Con un usuario largo y una cuenta sin id de Zernio la tabla medía 799 px en una caja de 574–702 px: la ubicación (la única
// acción de la fila) quedaba cortada y el estado, fuera de la vista. Las celdas de texto ahora se parten; nada se pierde.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { traducir, type ClaveTexto } from "@/i18n/textos";

const idiomaPrueba = vi.hoisted(() => ({ actual: "es" as "es" | "en" }));
vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return {
    ...real,
    useIdioma: () => ({ idioma: idiomaPrueba.actual, cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir(idiomaPrueba.actual, k, v) }),
  };
});

const DATOS: Record<string, unknown> = {
  "/api/cuentas": {
    cuentas: [
      { id: "C1", red: "instagram", usuario: "estudiodemo", zernio_cuenta_id: "6b0da654283ea7d256e96ad2", estado: "activa", ubicacion_id: null },
      { id: "C2", red: "instagram", usuario: "estudio.fotografia.vallarta_mx", zernio_cuenta_id: null, estado: "desconectada", ubicacion_id: "U1" },
    ],
  },
  "/api/ubicaciones": { ubicaciones: [{ id: "U1", ciudad: "San Sebastián del Oeste", estado: "Jalisco", pais: "México", codigo: "46990", latitud: 20.76, longitud: -104.85 }] },
  "/api/marca": { ubicacion_defecto_id: null },
};
vi.mock("@/componentes/useCarga", () => ({
  useCarga: (ruta: string) => ({ carga: { cargando: false, datos: DATOS[ruta] }, recargar: () => undefined, refrescar: () => undefined }),
}));

import { ACuentas } from "@/componentes/ACuentas";

afterEach(() => {
  idiomaPrueba.actual = "es";
});

function pantalla(idioma: "es" | "en" = "es"): HTMLElement {
  idiomaPrueba.actual = idioma;
  const html = renderToStaticMarkup(createElement(ACuentas));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

const clases = (el: Element | null | undefined) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("Cuentas · tabla de cuentas conectadas entre 640 y 1024 px", () => {
  it("tabla desde sm y lista por debajo, alternadas con display:none (el lector de pantalla solo oye una)", () => {
    const b = pantalla();
    const caja = b.querySelector("table")!.parentElement!;
    expect(clases(caja)).toEqual(expect.arrayContaining(["hidden", "sm:block", "relative"]));
    expect(clases(b.querySelector("ul"))).toContain("sm:hidden");
    expect(b.querySelectorAll('th[scope="col"]')).toHaveLength(5);
  });

  it("el usuario de la tabla se parte en vez de ensanchar la columna", () => {
    const filas = [...pantalla().querySelectorAll("tbody tr")];
    expect(filas).toHaveLength(2);
    const celda = filas[1].querySelector("td")!;
    expect(celda.innerHTML).not.toMatch(/whitespace-nowrap/);
    const nombre = celda.querySelector("b")!;
    expect(nombre.textContent).toBe("@estudio.fotografia.vallarta_mx");
    expect(clases(nombre)).toContain("min-w-0");
  });

  // docs/superpowers/specs/2026-12-14-cuentas-usuario-largo-design.md
  it("en tabla y lista, el usuario se parte después de «.» y «_», no en mitad de palabra, y se lee tal cual", () => {
    const b = pantalla();
    for (const vista of [b.querySelector("tbody")!, b.querySelector("ul")!]) {
      const [corto, largo] = [...vista.querySelectorAll("b")];
      expect(largo.innerHTML).toBe("@estudio.<wbr>fotografia.<wbr>vallarta_<wbr>mx");
      expect(largo.textContent).toBe("@estudio.fotografia.vallarta_mx");
      expect(corto.innerHTML).toBe("@estudiodemo");
      // `anywhere` en todo el nombre dejaba que la tabla estrechase la columna hasta partir «@corali|alabs»; ahora solo
      // `break-word`, que no cuenta para el ancho mínimo de la columna.
      for (const nombre of [corto, largo]) {
        expect(clases(nombre)).not.toContain("[overflow-wrap:anywhere]");
        expect(clases(nombre)).toContain("[overflow-wrap:break-word]");
      }
    }
  });

  it("el aviso «Sin id de Zernio» de la tabla puede ocupar varias líneas", () => {
    const chip = pantalla().querySelectorAll("tbody tr")[1].querySelectorAll("td")[1].querySelector(".chip.aviso")!;
    expect(chip.textContent).toBe("Sin id de Zernio: no se puede publicar");
    expect(clases(chip)).toContain("!whitespace-normal");
  });

  it("no se pierde nada: en tabla y lista, cada cuenta tiene su estado y su selector de ubicación con nombre", () => {
    for (const idioma of ["es", "en"] as const) {
      const b = pantalla(idioma);
      for (const vista of [b.querySelector("tbody")!, b.querySelector("ul")!]) {
        const filas = [...vista.querySelectorAll(":scope > tr, :scope > li")];
        expect(filas).toHaveLength(2);
        filas.forEach((fila, i) => {
          const usuario = ["estudiodemo", "estudio.fotografia.vallarta_mx"][i];
          expect([...fila.querySelectorAll(".chip")].map((c) => c.textContent)).toContain(traducir(idioma, i === 0 ? "a.cue_estado_activa" : "a.cue_estado_desconectada"));
          const select = fila.querySelector("select")!;
          expect(select.closest("label")!.textContent).toContain(traducir(idioma, "a.cue_ubi_de_cuenta", { usuario }));
          expect(select.querySelectorAll("option")).toHaveLength(2);
        });
      }
    }
  });
});

describe("Cuentas · metas diarias y ubicación (diseño 2026-12-19-mejoras-plataforma)", () => {
  it("cada cuenta tiene sus dos metas (0–50) con nombre, en tabla y lista", () => {
    const b = pantalla();
    for (const vista of [b.querySelector("tbody")!, b.querySelector("ul")!]) {
      const campos = [...vista.querySelectorAll('input[type="number"]')];
      expect(campos.map((c) => c.getAttribute("aria-label"))).toEqual([
        "Reels normales al día de @estudiodemo",
        "Trial Reels al día de @estudiodemo",
        "Reels normales al día de @estudio.fotografia.vallarta_mx",
        "Trial Reels al día de @estudio.fotografia.vallarta_mx",
      ]);
      expect(campos.every((c) => c.getAttribute("min") === "0" && c.getAttribute("max") === "50")).toBe(true);
    }
  });

  it("ubicación: solo ciudad y país obligatorios; latitud y longitud bajo «Avanzado», opcionales; ayuda de metadatos", () => {
    const b = pantalla();
    const form = [...b.querySelectorAll("form")].find((f) => f.textContent?.includes(traducir("es", "a.cue_ubi_ciudad")))!;
    expect([...form.querySelectorAll("input[required]")].map((i) => i.closest("label")!.textContent)).toEqual([traducir("es", "a.cue_ubi_ciudad"), traducir("es", "a.cue_ubi_pais")]);
    const avanzado = form.querySelector("details")!;
    expect(avanzado.querySelector("summary")!.textContent).toBe(traducir("es", "a.cue_ubi_avanzado"));
    expect(avanzado.querySelectorAll("input")).toHaveLength(2);
    expect(form.textContent).toContain("No es la etiqueta de ubicación de Instagram.");
  });
});
