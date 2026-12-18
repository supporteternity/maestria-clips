// @vitest-environment jsdom
// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §6): tarjeta «Ganchos que aprenden» de Ajustes. Lee GET
// /api/ganchos/aprenden, guarda con PUT /api/marca (interruptor, tope diario de Claude y aspecto) y enseña lo que verá
// Claude: los medidos, los mejores, los peores y la media por origen. No llama a Claude.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { AjGanchos } from "@/componentes/AjGanchos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}\n${caja.innerHTML}`);
}

const BASE = {
  ganchos_ia: false,
  claude_tope_dia: 20,
  gancho_aspecto: "maestria",
  llamadas_hoy: 3,
  quedan_hoy: 17,
  medidos: 0,
  minimo: 5,
  mejores: [] as unknown[],
  peores: [] as unknown[],
  por_origen: [] as unknown[],
};

function servidor(inicial: typeof BASE) {
  const puts: unknown[] = [];
  let datos = inicial; // tras un PUT, el GET devuelve lo guardado (como la app)
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      if (url === "/api/ganchos/aprenden") return json(datos);
      if (url === "/api/marca" && init?.method === "PUT") {
        const c = JSON.parse(String(init.body));
        puts.push(c);
        datos = { ...datos, ...c };
        return json({ id: "M", nombre: "Maestria", ...c });
      }
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  return puts;
}

async function pintar() {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AjGanchos))));
  await esperar(() => caja.querySelector("#gan-tope"), "el formulario");
}

const t = (clave: Parameters<typeof traducir>[1], vars?: Record<string, string | number>) => traducir("es", clave, vars);

describe("Ajustes · Ganchos que aprenden", () => {
  it("sin medidos: lo dice, enseña las llamadas de hoy y guarda los tres ajustes", async () => {
    const puts = servidor(BASE);
    await pintar();
    // Apagado: sin «Claude escribirá…» (Claude no escribe). U6-4: el bloque dice lo guardado, no lo marcado sin guardar.
    expect(caja.textContent).toContain(t("v2.gan.sin_medidos_apagado"));
    expect(caja.textContent).not.toContain(t("v2.gan.sin_medidos", { minimo: 5 }));
    expect(caja.textContent).toContain(t("v2.gan.hoy", { usadas: 3, tope: 20 }));
    const interruptor = caja.querySelector("#gan-activar") as HTMLInputElement;
    expect(interruptor.checked).toBe(false);
    await act(async () => interruptor.click());
    expect(caja.textContent).not.toContain(t("v2.gan.sin_medidos", { minimo: 5 }));
    const tope = caja.querySelector("#gan-tope") as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(tope, "7");
      tope.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const aspecto = caja.querySelector("#gan-aspecto") as HTMLSelectElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
      set.call(aspecto, "classic");
      aspecto.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => (caja.querySelector("form") as HTMLFormElement).requestSubmit());
    await esperar(() => puts.length === 1, "el PUT");
    expect(puts[0]).toEqual({ ganchos_ia: true, claude_tope_dia: 7, gancho_aspecto: "classic" });
    await esperar(() => caja.textContent?.includes(t("g.aju_guardado")), "el guardado");
    // U6-4: tras guardar se vuelve a leer: el tope nuevo en «Hoy» y el bloque ya encendido.
    await esperar(() => caja.textContent?.includes(t("v2.gan.hoy", { usadas: 3, tope: 7 })), "el tope nuevo");
    expect(caja.textContent).toContain(t("v2.gan.sin_medidos", { minimo: 5 }));
    expect(caja.textContent).toContain(t("g.aju_guardado"));
  });

  it("un tope que no vale no se envía", async () => {
    const puts = servidor(BASE);
    await pintar();
    const tope = caja.querySelector("#gan-tope") as HTMLInputElement;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(tope, "500");
      tope.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => (caja.querySelector("form") as HTMLFormElement).requestSubmit());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toBe(t("v2.gan.tope_mal"));
    expect(puts).toEqual([]);
  });

  it("con medidos: los mejores y los peores con sus vistas y la media por origen", async () => {
    servidor({
      ...BASE,
      ganchos_ia: true,
      medidos: 12,
      mejores: [{ gancho: "El que más", vistas_24h: 5000, tipo: null }],
      peores: [{ gancho: "El que menos", vistas_24h: 12, tipo: null }],
      por_origen: [{ origen: "ia", medidos: 4, media_vistas_24h: 900 }],
    });
    await pintar();
    expect(caja.textContent).toContain(t("v2.gan.medidos", { n: 12, mejores: 1, peores: 1 }));
    expect(caja.textContent).toContain("El que más");
    expect(caja.textContent).toContain("El que menos");
    expect(caja.textContent).toContain(t("v2.gan.origen_ia"));
    expect(caja.textContent).toContain(t("v2.gan.media", { media: "900", n: 4 }));
  });
});

describe("Versiones · aviso de Ganchos que aprenden debajo de «Crear las 5 versiones»", () => {
  async function pintarAviso(datos: typeof BASE | null) {
    vi.stubGlobal("fetch", vi.fn(async () => (datos ? json(datos) : json({ error: { codigo: "x", mensaje: "x" } }, 500))));
    localStorage.setItem("mclips_idioma", "es");
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const { AvisoGanchosVersiones } = await import("@/componentes/AjGanchos");
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AvisoGanchosVersiones))));
    for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
  }

  it("apagado o sin datos: nada", async () => {
    await pintarAviso(BASE);
    expect(caja.textContent).toBe("");
    await act(async () => raiz!.unmount());
    raiz = null;
    caja.remove();
    await pintarAviso(null);
    expect(caja.textContent).toBe("");
  });

  it("encendido: cuántos medidos y las llamadas que quedan hoy; sin ejemplos lo dice; con el tope, que van plantillas", async () => {
    await pintarAviso({ ...BASE, ganchos_ia: true, medidos: 14, mejores: [{ gancho: "a", vistas_24h: 1, tipo: null }] });
    expect(caja.textContent).toBe(t("v2.gan.aviso_con", { n: 14, quedan: 17 }));
    await act(async () => raiz!.unmount());
    caja.remove();
    await pintarAviso({ ...BASE, ganchos_ia: true });
    expect(caja.textContent).toBe(t("v2.gan.aviso_sin", { minimo: 5, quedan: 17 }));
    await act(async () => raiz!.unmount());
    caja.remove();
    await pintarAviso({ ...BASE, ganchos_ia: true, quedan_hoy: 0 });
    expect(caja.textContent).toBe(t("v2.gan.aviso_tope"));
  });

  it("U6-4: con 5 medidos dice «los 5 mejores» (no «6 mejores y 4 peores»)", async () => {
    const cinco = [1, 2, 3, 4, 5].map((n) => ({ gancho: `G${n}`, vistas_24h: n * 100, tipo: null }));
    servidor({ ...BASE, ganchos_ia: true, medidos: 5, mejores: cinco, peores: [] });
    await pintar();
    expect(caja.textContent).toContain(t("v2.gan.medidos_sin_peores", { n: 5, mejores: 5 }));
    expect(caja.textContent).toContain("Claude aprende de los 5 mejores.");
    expect(caja.textContent).not.toMatch(/6 mejores|4 peores/);
  });
});
