// @vitest-environment jsdom
// Cuentas en modo local. Front fácil (plan 2026-12-20 §2a, maqueta v3 V.cuentas): la tabla pasa a tarjetas; «Conectar
// cuenta» arriba; una línea de aviso si falta Zernio; metas y ubicación en «Ajustes de la cuenta»; ubicaciones en su
// pestaña. Se conserva lo de antes: el usuario largo se parte tras «.» y «_» (2026-12-14-cuentas-usuario-largo) y nada se pierde.
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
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

import { ACuentas, FormConectar } from "@/componentes/ACuentas";

afterEach(() => {
  idiomaPrueba.actual = "es";
});

function pantalla(idioma: "es" | "en" = "es"): HTMLElement {
  idiomaPrueba.actual = idioma;
  const html = renderToStaticMarkup(createElement(ACuentas));
  return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
}

const clases = (el: Element | null | undefined) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("Cuentas · tarjetas en modo local", () => {
  it("arriba, «Tus cuentas» con el botón grande «Conectar cuenta»; sin tabla", () => {
    const b = pantalla();
    const boton = b.querySelector("button[data-conectar]")!;
    expect(boton.textContent).toBe("Conectar cuenta");
    expect(clases(boton)).toContain("btn-primario");
    expect(b.querySelector("h2")!.textContent).toBe("Tus cuentas");
    // El botón va antes que cualquier tarjeta.
    expect(boton.compareDocumentPosition(b.querySelector("article.cuenta")!) & 4).toBeTruthy();
    expect(b.querySelector("table")).toBeNull();
  });

  it("pestañas «Cuentas · 2» y «Ubicaciones»: la de ubicaciones queda oculta hasta elegirla", () => {
    const b = pantalla();
    const pestanas = [...b.querySelectorAll('[role="tablist"] [role="tab"]')];
    expect(pestanas.map((p) => p.textContent)).toEqual(["Cuentas · 2", "Ubicaciones"]);
    expect(pestanas[0].getAttribute("aria-selected")).toBe("true");
    expect(b.querySelector("#cue-panel-cuentas")!.hasAttribute("hidden")).toBe(false);
    expect(b.querySelector("#cue-panel-ubicaciones")!.hasAttribute("hidden")).toBe(true);
  });

  it("cada cuenta es una tarjeta con avatar, red, @usuario y estado; sin Zernio, «Sin conectar» y la línea de aviso", () => {
    const [lista, sinZernio] = [...pantalla().querySelectorAll("article.cuenta")];
    expect(lista.querySelector(".avatar .red.ig")!.getAttribute("aria-label")).toBe("Instagram");
    expect(lista.querySelector(".chip.ok")!.textContent).toBe("Lista");
    expect(lista.querySelector(".falta")).toBeNull();
    expect(sinZernio.querySelector("[data-estado]")!.textContent).toBe("Sin conectar");
    expect(sinZernio.querySelector(".falta")!.textContent).toContain("Falta conectarla para publicar");
    expect(sinZernio.querySelector(".falta button")!.textContent).toBe("¿Dónde lo encuentro?");
  });

  it("metas y ubicación van dentro de «Ajustes de la cuenta», plegado", () => {
    for (const tarjeta of pantalla().querySelectorAll("article.cuenta")) {
      const ajustes = tarjeta.querySelector("details")!;
      expect(ajustes.hasAttribute("open")).toBe(false);
      expect(ajustes.querySelector("summary")!.textContent).toBe("Ajustes de la cuenta");
      expect(ajustes.querySelector("[data-metas]")).not.toBeNull();
      expect(ajustes.querySelector("select[data-ubicacion]")).not.toBeNull();
    }
  });

  // docs/superpowers/specs/2026-12-14-cuentas-usuario-largo-design.md
  it("el usuario se parte después de «.» y «_», no en mitad de palabra, y se lee tal cual", () => {
    const [corto, largo] = [...pantalla().querySelectorAll("article.cuenta b")];
    expect(largo.innerHTML).toBe("@estudio.<wbr>fotografia.<wbr>vallarta_<wbr>mx");
    expect(largo.textContent).toBe("@estudio.fotografia.vallarta_mx");
    expect(corto.innerHTML).toBe("@estudiodemo");
    for (const nombre of [corto, largo]) {
      expect(clases(nombre)).not.toContain("[overflow-wrap:anywhere]");
      expect(clases(nombre)).toContain("[overflow-wrap:break-word]");
    }
  });

  it("no se pierde nada: cada cuenta tiene su estado y su selector de ubicación con nombre, en los dos idiomas", () => {
    for (const idioma of ["es", "en"] as const) {
      const tarjetas = [...pantalla(idioma).querySelectorAll("article.cuenta")];
      expect(tarjetas).toHaveLength(2);
      tarjetas.forEach((tarjeta, i) => {
        const usuario = ["estudiodemo", "estudio.fotografia.vallarta_mx"][i];
        expect(tarjeta.querySelector("[data-estado]")!.textContent).toBe(traducir(idioma, i === 0 ? "cue.lista" : "cue.sin_conectar"));
        const select = tarjeta.querySelector("select")!;
        expect(select.closest("label")!.textContent).toContain(traducir(idioma, "a.cue_ubi_de_cuenta", { usuario }));
        expect(select.querySelectorAll("option")).toHaveLength(2);
      });
    }
  });
});

describe("Cuentas · metas diarias y ubicación (diseño 2026-12-19-mejoras-plataforma)", () => {
  it("cada cuenta tiene sus dos metas (0–50) con nombre", () => {
    const campos = [...pantalla().querySelectorAll('article.cuenta input[type="number"]')];
    expect(campos.map((c) => c.getAttribute("aria-label"))).toEqual([
      "Reels normales al día de @estudiodemo",
      "Trial Reels al día de @estudiodemo",
      "Reels normales al día de @estudio.fotografia.vallarta_mx",
      "Trial Reels al día de @estudio.fotografia.vallarta_mx",
    ]);
    expect(campos.every((c) => c.getAttribute("min") === "0" && c.getAttribute("max") === "50")).toBe(true);
  });

  it("ubicación: solo ciudad y país obligatorios; latitud y longitud bajo «Avanzado», opcionales; ayuda de metadatos", () => {
    const b = pantalla();
    const form = [...b.querySelectorAll("#cue-panel-ubicaciones form")].find((f) => f.textContent?.includes(traducir("es", "a.cue_ubi_ciudad")))!;
    expect([...form.querySelectorAll("input[required]")].map((i) => i.closest("label")!.textContent)).toEqual([traducir("es", "a.cue_ubi_ciudad"), traducir("es", "a.cue_ubi_pais")]);
    const avanzado = form.querySelector("details")!;
    expect(avanzado.querySelector("summary")!.textContent).toBe(traducir("es", "a.cue_ubi_avanzado"));
    expect(avanzado.querySelectorAll("input")).toHaveLength(2);
    expect(form.textContent).toContain("No es la etiqueta de ubicación de Instagram.");
  });
});

describe("Cuentas · «Conectar cuenta» en 3 pasos", () => {
  const form = (props: Partial<Parameters<typeof FormConectar>[0]> = {}) => {
    const html = renderToStaticMarkup(
      createElement(FormConectar, { redes: ["instagram"], conZernio: true, clippers: null, sub: null, alHecho: () => undefined, alCancelar: () => undefined, ...props }),
    );
    return new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  };

  it("los 3 pasos a la vista: red, usuario y código de Zernio con «¿Dónde lo encuentro?»", () => {
    const b = form();
    expect([...b.querySelectorAll(".conectar-pasos li")].map((p) => p.textContent)).toEqual(["1Elige la red", "2Escribe el usuario", "3Pega el código de Zernio"]);
    expect(b.querySelector('.conectar-pasos [aria-current="step"]')!.textContent).toBe("2Escribe el usuario");
    expect([...b.querySelectorAll('input[name="red"]')].map((r) => r.getAttribute("value"))).toEqual(["instagram"]);
    const donde = [...b.querySelectorAll("button")].find((x) => x.textContent === "¿Dónde lo encuentro?")!;
    expect(donde.getAttribute("aria-expanded")).toBe("false");
    expect(b.querySelector("#conectar-zernio-ayuda")!.hasAttribute("hidden")).toBe(true);
  });

  it("sin id de Zernio (clipper en central): solo dos pasos y sin el campo", () => {
    const b = form({ redes: ["instagram", "tiktok", "youtube", "facebook"], conZernio: false });
    expect(b.querySelectorAll(".conectar-pasos li")).toHaveLength(2);
    expect(b.querySelector("#conectar-zernio")).toBeNull();
    expect(b.querySelectorAll('input[name="red"]')).toHaveLength(4);
  });
});

describe("Cuentas · subtítulo y vacío (auditoría front fácil)", () => {
  it("el subtítulo corto de la maqueta, en los dos idiomas", () => {
    expect(pantalla().querySelector(".vidrio.tarjeta .sub")!.textContent).toBe(traducir("es", "cue.tus_cuentas_sub"));
    expect(pantalla("en").querySelector(".vidrio.tarjeta .sub")!.textContent).toBe("Connect an account and the app posts to it.");
  });

  it("«cue.vacio» está traducido al inglés", () => {
    expect(traducir("en", "cue.vacio")).not.toBe(traducir("es", "cue.vacio"));
    expect(traducir("en", "cue.vacio")).not.toMatch(/[áéíóúñ«»]|Aún/);
  });

  it("sin cuentas: el vacío con «Conectar cuenta», que abre la misma ventana", async () => {
    const antes = DATOS["/api/cuentas"];
    DATOS["/api/cuentas"] = { cuentas: [] };
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const caja = document.createElement("div");
    document.body.appendChild(caja);
    const raiz = createRoot(caja);
    try {
      await act(async () => raiz.render(createElement(ACuentas)));
      const vacio = caja.querySelector("#cue-panel-cuentas .vacio")!;
      expect(vacio.textContent).toContain(traducir("es", "cue.vacio"));
      const boton = vacio.querySelector("button")!;
      expect(boton.textContent).toBe("Conectar cuenta");
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      await act(async () => boton.click());
      expect(document.querySelector('[role="dialog"]')!.textContent).toContain(traducir("es", "cue.conectar_titulo"));
    } finally {
      await act(async () => raiz.unmount());
      caja.remove();
      DATOS["/api/cuentas"] = antes;
    }
  });
});
