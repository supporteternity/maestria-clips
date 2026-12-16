// @vitest-environment jsdom
// E1: el buscador «Buscar… ⌘K» de la cabecera (docs/maqueta-v2.html) hecho paleta de órdenes accesible, y la tarjeta «yo» del pie
// de la barra lateral con el nombre de la persona y su rol.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

const empujar = vi.fn();
vi.mock("next/navigation", () => {
  const params = new URLSearchParams("");
  const router = { push: (h: string) => empujar(h), replace: () => undefined, refresh: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CabeceraVista } = await import("@/componentes/Cabecera");
const { filtrarResultados, normalizarBusqueda } = await import("@/componentes/Buscador");
type Estado = Parameters<typeof CabeceraVista>[0]["estado"];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
let pedidas: string[] = [];

const onboarding = { progreso: { plataforma: "mac", hechos: [], pospuesto: false }, pasos: [], mostrar: false };
const RESPUESTAS: Record<string, unknown> = {
  "/api/central/formacion/onboarding": onboarding,
  "/api/central/clippers": { cliente: { id: "C", nombre: "Hugo" }, rol: "superadmin", metas: { clips: 5, trials: 10 }, tarifa_por_mil: 1, clippers: [{ persona_id: "p1", nombre: "Mateo Rodríguez", cuentas: 2, clips_hoy: 1, trials_hoy: 0, vistas_mes: 10, en_prueba: false }] },
  "/api/central/equipo": { cliente_id: "C", rol: "superadmin", yo: "P", personas: [{ persona_id: "p2", nombre: "Luis Pérez", email: "luis@prueba.local", rol: "admin", en_prueba: false, responsable_id: null, cliente_id: "C" }] },
  "/api/cuentas": { cuentas: [{ id: "k1", red: "tiktok", usuario: "hugoclips", estado: "activa" }] },
  "/api/central/publicado": { rol: "superadmin", umbral_pegando: 1000, pegando: [], publicaciones: [{ clave: "x1", nombre: "Cómo cerrar una venta", red: "instagram", tipo: "reel", publicada_en: "2026-12-10T10:00:00Z", publicados: 1, vistas: 10, likes: 0, comentarios: 0, compartidos: 0 }] },
};

beforeEach(() => {
  pedidas = [];
  empujar.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = String(url);
      pedidas.push(u);
      const clave = Object.keys(RESPUESTAS).find((k) => u.split("?")[0] === k);
      return new Response(JSON.stringify(clave ? RESPUESTAS[clave] : { clientes: [] }), { status: 200 });
    }),
  );
});

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function pintar(estado: Estado, ruta = "/pagos"): Promise<HTMLDivElement> {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta, estado }, null))));
  return caja;
}

const base = { sesion: true, nombre: "Hugo", email: "mateo@prueba.local", errores: 0 };
const boton = () => document.querySelector<HTMLButtonElement>(".cabecera button.buscar")!;
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const entrada = () => dialogo()!.querySelector<HTMLInputElement>("input")!;
const opciones = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
async function tecla(objetivo: EventTarget, key: string, extra: KeyboardEventInit = {}) {
  await act(async () => {
    objetivo.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra }));
  });
}
async function escribir(valor: string) {
  const i = entrada();
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(i, valor);
    i.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const esperar = () => act(async () => new Promise((r) => setTimeout(r, 0)));

describe("filtrarResultados", () => {
  const pantallas = [
    { tipo: "pantalla" as const, texto: "Mis pagos", href: "/pagos" },
    { tipo: "pantalla" as const, texto: "Formación", href: "/formacion" },
  ];
  const otros = [{ tipo: "clipper" as const, texto: "Mateo Rodríguez", href: "/clippers" }];

  it("sin consulta: solo las pantallas", () => {
    expect(filtrarResultados([...pantallas, ...otros], "").map((r) => r.texto)).toEqual(["Mis pagos", "Formación"]);
  });

  it("sin acentos ni mayúsculas, por palabras", () => {
    expect(normalizarBusqueda("  FormaCIÓN ")).toBe("formacion");
    expect(filtrarResultados([...pantallas, ...otros], "formacion").map((r) => r.texto)).toEqual(["Formación"]);
    expect(filtrarResultados([...pantallas, ...otros], "rodriguez mat").map((r) => r.texto)).toEqual(["Mateo Rodríguez"]);
  });

  it("lo que empieza por la consulta va antes", () => {
    const r = filtrarResultados([{ tipo: "clip", texto: "Un pago rápido", href: "/publicado" }, ...pantallas], "pag");
    expect(r[0].texto).toBe("Mis pagos");
  });
});

describe("botón «Buscar… ⌘K» de la cabecera", () => {
  it("con sesión va en la cabecera antes del botón de tema", async () => {
    await pintar({ ...base, rol: "clipper" });
    const b = boton();
    expect(b).toBeTruthy();
    expect(b.textContent).toContain("Buscar…");
    expect(b.textContent).toContain("⌘K");
    expect(b.getAttribute("aria-haspopup")).toBe("dialog");
    const botones = [...document.querySelectorAll(".cabecera > button")];
    expect(botones.indexOf(b)).toBeLessThan(botones.findIndex((x) => x.getAttribute("aria-label")?.toLowerCase().includes("tema")));
  });

  it("sin sesión no hay buscador", async () => {
    await pintar({ sesion: false, nombre: null, email: null, errores: 0 }, "/bienvenida");
    expect(document.querySelector("button.buscar")).toBeNull();
  });
});

describe("paleta de órdenes", () => {
  it("se abre con clic: diálogo modal con el foco en la entrada; Esc cierra y devuelve el foco", async () => {
    await pintar({ ...base, rol: "clipper" });
    await act(async () => boton().click());
    const d = dialogo()!;
    expect(d).toBeTruthy();
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(entrada());
    expect(entrada().getAttribute("role")).toBe("combobox");
    await tecla(entrada(), "Escape");
    expect(dialogo()).toBeNull();
    expect(document.activeElement).toBe(boton());
  });

  it("se abre con ⌘K, Ctrl+K y «/» (pero «/» no mientras se escribe en un campo)", async () => {
    await pintar({ ...base, rol: "clipper" });
    await tecla(document.body, "k", { metaKey: true });
    expect(dialogo()).toBeTruthy();
    await tecla(entrada(), "Escape");
    await tecla(document.body, "k", { ctrlKey: true });
    expect(dialogo()).toBeTruthy();
    await tecla(entrada(), "Escape");
    await tecla(document.body, "/");
    expect(dialogo()).toBeTruthy();
    await tecla(entrada(), "Escape");
    const campo = document.createElement("input");
    document.body.appendChild(campo);
    await tecla(campo, "/");
    expect(dialogo()).toBeNull();
  });

  it("busca en las pantallas del menú del rol; flechas y Enter abren la elegida", async () => {
    await pintar({ ...base, rol: "clipper" });
    await act(async () => boton().click());
    // Sin consulta, las pantallas del menú del clipper («Hoy», «Mis pagos»…), no las de dirección.
    const textos = opciones().map((o) => o.textContent);
    expect(textos.some((x) => x?.includes("Mis pagos"))).toBe(true);
    expect(textos.some((x) => x?.includes("Clientes"))).toBe(false);
    await escribir("pagos");
    expect(opciones()[0].textContent).toContain("Mis pagos");
    expect(opciones()[0].getAttribute("aria-selected")).toBe("true");
    expect(entrada().getAttribute("aria-activedescendant")).toBe(opciones()[0].id);
    await escribir("");
    await tecla(entrada(), "ArrowDown");
    expect(opciones()[1].getAttribute("aria-selected")).toBe("true");
    await tecla(entrada(), "ArrowUp");
    await tecla(entrada(), "ArrowUp");
    expect(opciones().at(-1)!.getAttribute("aria-selected")).toBe("true");
    await escribir("pagos");
    await tecla(entrada(), "Enter");
    expect(empujar).toHaveBeenCalledWith("/pagos");
    expect(dialogo()).toBeNull();
  });

  it("Tab no sale del diálogo", async () => {
    await pintar({ ...base, rol: "clipper" });
    await act(async () => boton().click());
    const enfocables = [...dialogo()!.querySelectorAll<HTMLElement>("input, button")];
    enfocables.at(-1)!.focus();
    await tecla(enfocables.at(-1)!, "Tab");
    expect(document.activeElement).toBe(enfocables[0]);
    await tecla(enfocables[0], "Tab", { shiftKey: true });
    expect(document.activeElement).toBe(enfocables.at(-1));
  });

  it("modo central: también clippers, equipo, cuentas y clips del cliente activo, con rutas que ya existen", async () => {
    await pintar({ ...base, rol: "superadmin", quien: "Fernando" });
    await act(async () => boton().click());
    await esperar();
    for (const [q, texto, href] of [
      ["rodriguez", "Mateo Rodríguez", "/clippers"],
      ["luis", "Luis Pérez", "/equipo"],
      ["hugoclips", "@hugoclips", "/cuentas"],
      ["venta", "Cómo cerrar una venta", "/publicado"],
    ] as const) {
      await escribir(q);
      expect(opciones()[0]?.textContent).toContain(texto);
      await act(async () => opciones()[0].click());
      expect(empujar).toHaveBeenLastCalledWith(href);
      await act(async () => boton().click());
      await esperar();
    }
    expect(pedidas).toEqual(expect.arrayContaining(["/api/central/clippers", "/api/central/equipo", "/api/cuentas", "/api/central/publicado"]));
  });

  it("el clipper no pide el equipo (no puede invitar) ni la tabla de clippers (no está en su menú)", async () => {
    await pintar({ ...base, rol: "clipper", quien: "Mateo" });
    await act(async () => boton().click());
    await esperar();
    expect(pedidas).not.toContain("/api/central/equipo");
    expect(pedidas).not.toContain("/api/central/clippers");
  });

  it("modo local: solo las pantallas de la v1, sin llamadas al central", async () => {
    await pintar(base);
    await act(async () => boton().click());
    await esperar();
    expect(opciones().length).toBeGreaterThan(3);
    expect(pedidas.filter((u) => u.startsWith("/api/central") || u === "/api/cuentas")).toEqual([]);
    await escribir("zzzz");
    expect(opciones()).toEqual([]);
    expect(dialogo()!.textContent).toContain("zzzz");
  });
});

describe("tarjeta «yo» del pie de la barra lateral", () => {
  const yo = () => document.querySelector<HTMLElement>(".lateral .yo")!;

  it("modo central: inicial, nombre de la persona y nombre del rol; Ajustes y Salir", async () => {
    await pintar({ ...base, rol: "clipper", quien: "Mateo R." });
    expect(yo().querySelector(".ava")!.textContent).toBe("M");
    expect(yo().querySelector("b")!.textContent).toBe("Mateo R.");
    expect(yo().querySelector("small")!.textContent).toBe("Clipper");
    expect(yo().querySelector('a[href="/ajustes"]')).toBeTruthy();
    expect(yo().querySelector('button[aria-label="Salir"]')).toBeTruthy();
  });

  it("los nombres de los roles, también en inglés", async () => {
    await pintar({ ...base, rol: "superadmin", quien: "Fernando" });
    expect(yo().querySelector("small")!.textContent).toBe("Superadmin");
    await act(async () => raiz!.unmount());
    raiz = null;
    caja.remove();
    localStorage.setItem("mclips_idioma", "en");
    await pintar({ ...base, rol: "admin_clippers", quien: "Coordinador" });
    expect(yo().querySelector("small")!.textContent).toBe("Clipper admin");
  });

  it("modo central sin nombre: el email, con el rol debajo", async () => {
    await pintar({ ...base, rol: "director" });
    expect(yo().querySelector("b")!.textContent).toBe("mateo@prueba.local");
    expect(yo().querySelector("small")!.textContent).toBe("Director");
  });

  it("modo local: el email, como antes, sin rol", async () => {
    await pintar(base);
    expect(yo().querySelector("b")!.textContent).toBe("mateo@prueba.local");
    expect(yo().querySelector("small")).toBeNull();
  });
});
