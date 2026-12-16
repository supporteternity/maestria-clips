// @vitest-environment jsdom
// E2 · la campana de avisos de la cabecera (docs/maqueta-v2.html): botón con el número, panel desplegable con un enlace
// por aviso, Esc y clic fuera cierran, se vuelve a leer al cambiar de ruta y cada pocos minutos. En modo local no sale.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("");
  const router = { push: () => undefined, replace: () => undefined, prefetch: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { Campana, CADA_MS } = await import("@/componentes/Campana");
const { CabeceraVista } = await import("@/componentes/Cabecera");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
let pedidas: string[];

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const AVISOS = {
  total: 3,
  incompleto: false,
  avisos: [
    { tipo: "meta_clippers", n: 2, href: "/clippers", nombres: ["Mateo R.", "Luis P."] },
    { tipo: "errores", n: 1, href: "/logs?pestana=errores" },
  ],
};

function simularFetch(respuesta: (url: string) => Response) {
  pedidas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      pedidas.push(String(url));
      return respuesta(String(url));
    }),
  );
}
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });

async function pintar(props: { ruta: string; rol?: "director" | "clipper" }) {
  const el = createElement(ProveedorIdioma, null, createElement("header", null, createElement(Campana, props)), createElement("p", { id: "fuera" }, "fuera"));
  if (!raiz) {
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
  }
  await act(async () => raiz!.render(el));
}
const boton = () => caja.querySelector<HTMLButtonElement>("button[aria-controls='campana-panel']");
const panel = () => caja.querySelector<HTMLElement>("#campana-panel");
const avisosPedidos = () => pedidas.filter((u) => u.startsWith("/api/central/avisos")).length;

describe("Campana (E2)", () => {
  it("modo local (sin rol): no se pinta ni pregunta nada", async () => {
    simularFetch(() => json(AVISOS));
    await pintar({ ruta: "/" });
    expect(boton()).toBeNull();
    expect(pedidas).toEqual([]);
  });

  it("con rol: el botón dice cuántos avisos hay y enseña el número", async () => {
    simularFetch(() => json(AVISOS));
    await pintar({ ruta: "/", rol: "director" });
    expect(pedidas[0]).toMatch(/^\/api\/central\/avisos\?zona=/);
    expect(boton()!.getAttribute("aria-label")).toBe("Avisos: 3");
    expect(boton()!.getAttribute("aria-expanded")).toBe("false");
    expect(boton()!.textContent).toContain("3");
    expect(panel()).toBeNull();
  });

  it("al pulsar abre el panel con un enlace por aviso a la pantalla que lo resuelve", async () => {
    simularFetch(() => json(AVISOS));
    await pintar({ ruta: "/", rol: "director" });
    await act(async () => boton()!.click());
    expect(boton()!.getAttribute("aria-expanded")).toBe("true");
    const enlaces = [...panel()!.querySelectorAll("a")];
    expect(enlaces.map((a) => a.getAttribute("href"))).toEqual(["/clippers", "/logs?pestana=errores"]);
    expect(enlaces[0].textContent).toContain("2 clippers bajo la meta de hoy");
    expect(enlaces[0].textContent).toContain("Mateo R., Luis P.");
    expect(enlaces[1].textContent).toContain("1 error sin arreglar");
  });

  it("Esc cierra y devuelve el foco al botón; un clic fuera también cierra", async () => {
    simularFetch(() => json(AVISOS));
    await pintar({ ruta: "/", rol: "director" });
    await act(async () => boton()!.click());
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(boton());
    await act(async () => boton()!.click());
    expect(panel()).not.toBeNull();
    await act(async () => caja.querySelector("#fuera")!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
    expect(panel()).toBeNull();
  });

  it("sin avisos: «Avisos: 0», sin número, y el panel lo dice", async () => {
    simularFetch(() => json({ total: 0, avisos: [], incompleto: false }));
    await pintar({ ruta: "/", rol: "clipper" });
    expect(boton()!.getAttribute("aria-label")).toBe("Avisos: 0");
    expect(boton()!.textContent).toBe("");
    await act(async () => boton()!.click());
    expect(panel()!.textContent).toContain("no hay avisos");
  });

  it("la meta del clipper dice lo que le falta", async () => {
    simularFetch(() => json({ total: 1, incompleto: false, avisos: [{ tipo: "mi_meta", n: 1, href: "/", faltan_clips: 2, faltan_trials: 1 }] }));
    await pintar({ ruta: "/", rol: "clipper" });
    await act(async () => boton()!.click());
    expect(panel()!.querySelector("a")!.textContent).toContain("Para tu meta de hoy te faltan 2 clips y 1 trial");
  });

  it("si falla o la respuesta no tiene forma, no rompe: avisa en el panel", async () => {
    simularFetch(() => json({ error: { codigo: "sin_conexion", mensaje: "x" } }, 503));
    await pintar({ ruta: "/", rol: "director" });
    expect(boton()!.getAttribute("aria-label")).toBe("Avisos: 0");
    await act(async () => boton()!.click());
    expect(panel()!.textContent).toContain("No he podido leer los avisos");
    simularFetch(() => json({ clientes: [] }));
    await pintar({ ruta: "/pagos", rol: "director" });
    expect(boton()!.getAttribute("aria-label")).toBe("Avisos: 0");
  });

  it("vuelve a leer al cambiar de ruta (y cierra el panel) y cada CADA_MS, no más", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    simularFetch(() => json(AVISOS));
    await pintar({ ruta: "/", rol: "director" });
    expect(avisosPedidos()).toBe(1);
    await act(async () => boton()!.click());
    await pintar({ ruta: "/pagos", rol: "director" });
    expect(avisosPedidos()).toBe(2);
    expect(panel()).toBeNull();
    await act(async () => vi.advanceTimersByTime(CADA_MS - 1000));
    expect(avisosPedidos()).toBe(2);
    await act(async () => vi.advanceTimersByTime(1000));
    expect(avisosPedidos()).toBe(3);
    expect(CADA_MS).toBeGreaterThanOrEqual(2 * 60_000);
  });

  it("va en la cabecera justo después del botón de tema (modo central)", async () => {
    simularFetch((url) =>
      json(url.startsWith("/api/central/formacion/onboarding") ? { progreso: { plataforma: "mac", hechos: [], pospuesto: false }, pasos: [], mostrar: false } : url.startsWith("/api/central/avisos") ? AVISOS : { clientes: [] }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const estado = { sesion: true, nombre: "Hugo", email: "navarro@prueba.local", errores: 0, rol: "director" as const };
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta: "/", estado }, null))));
    const botones = [...caja.querySelectorAll(".cabecera > button, .cabecera > * > button")];
    const i = botones.findIndex((b) => b.getAttribute("aria-controls") === "campana-panel");
    expect(i).toBeGreaterThan(0);
    expect(botones[i - 1].getAttribute("aria-label")).toMatch(/tema/i);
  });
});
