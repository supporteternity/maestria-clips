// @vitest-environment jsdom
// Prueba en el navegador del 20-dic: al entrar, el clipper veía a la vez la bienvenida (OnboardingV2 automático) y, encima,
// «Te falta para la meta de hoy» (AvisoMeta). Ahora el aviso de la meta espera a que se cierre la bienvenida.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";

const ruta = vi.hoisted(() => ({ actual: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => ruta.actual }));

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { OnboardingV2 } = await import("@/componentes/OnboardingV2");
const { AvisoMeta } = await import("@/componentes/AvisoMeta");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const META = { mostrar: true, clips: 0, trials: 1, meta_clips: 5, meta_trials: 10, faltan_clips: 5, faltan_trials: 9, pct_clips: 0, pct_trials: 10 };
const PROGRESO = { plataforma: "mac", hechos: [], pospuesto: false };

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
  ruta.actual = "/";
});

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}\n${document.body.innerHTML}`);
}

const hayMeta = () => document.body.textContent?.includes("Te falta para la meta de hoy");
const hayBienvenida = () => !!document.querySelector(".capa");

describe("aviso de la meta y bienvenida al entrar", () => {
  it("no salen a la vez: la meta espera a que se cierre la bienvenida", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
        const url = String(entrada);
        if (url === "/api/sesion") return json({ modo: "central", sesion_abierta: true, persona: { id: "P1" }, rol: "clipper" });
        if (url.startsWith("/api/central/metas")) return json(META);
        if (url === "/api/central/formacion/onboarding") {
          return json(init?.method === "PUT" ? { progreso: { ...PROGRESO, pospuesto: true } } : { progreso: PROGRESO, pasos: [], mostrar: true });
        }
        if (url === "/api/conexiones/estado") return json({ filas: [] });
        return json({});
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => {
      raiz!.render(createElement(ProveedorIdioma, null, createElement(Fragment, null, createElement(OnboardingV2, { automatico: true }), createElement(AvisoMeta))));
    });
    await esperar(hayBienvenida, "la bienvenida");
    // Le da tiempo de sobra al aviso de la meta: con la bienvenida abierta no sale.
    for (let i = 0; i < 10; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    expect(hayMeta()).toBe(false);

    const luego = [...document.querySelectorAll(".capa button")].find((b) => b.textContent?.trim() === "Luego") as HTMLButtonElement;
    expect(luego).toBeTruthy();
    await act(async () => luego.click());
    await esperar(hayMeta, "el aviso de la meta, tras cerrar la bienvenida");
    expect(hayBienvenida()).toBe(false);
  });
});

describe("aviso de la meta: solo tras entrar o en Inicio (QA)", () => {
  it("en otra pantalla no sale ni pregunta; al llegar a Inicio, sí", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const url = String(entrada);
        urls.push(url);
        if (url === "/api/sesion") return json({ modo: "central", sesion_abierta: true, persona: { id: "P2" }, rol: "clipper" });
        if (url.startsWith("/api/central/metas")) return json(META);
        return json({});
      }),
    );
    ruta.actual = "/publicar";
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const pintar = () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AvisoMeta)));
    await act(async () => pintar());
    for (let i = 0; i < 10; i++) await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
    expect(hayMeta()).toBe(false);
    expect(urls.some((u) => u.startsWith("/api/central/metas"))).toBe(false);

    ruta.actual = "/";
    await act(async () => pintar());
    await esperar(hayMeta, "el aviso de la meta en Inicio");
  });
});
