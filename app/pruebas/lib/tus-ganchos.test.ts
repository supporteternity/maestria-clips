// @vitest-environment jsdom
// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §6): Métricas → tarjeta «Tus ganchos». Los mismos datos que el
// bloque de Ajustes (GET /api/ganchos/aprenden, el mismo componente TusGanchos): los 6 mejores y los 4 peores con sus
// vistas a 24 h y la media por origen. Solo lee: 0 llamadas a Claude. Apagado o sin medidos, lo dice en una línea.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CMetricas } from "@/componentes/CMetricas";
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
  ganchos_ia: true,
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
const CON_MEDIDOS = {
  ...BASE,
  medidos: 12,
  mejores: [{ gancho: "El que más", vistas_24h: 5000, tipo: null }],
  peores: [{ gancho: "El que menos", vistas_24h: 12, tipo: null }],
  por_origen: [{ origen: "ia", medidos: 4, media_vistas_24h: 900 }],
};

/** El servidor de la pantalla: la ruta de los ganchos responde `ganchos` (o `estado`); lo demás, vacío. Apunta cada petición. */
function servidor(ganchos: typeof BASE, estado = 200) {
  const peticiones: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      peticiones.push(`${init?.method ?? "GET"} ${url}`);
      if (url === "/api/ganchos/aprenden") return estado === 200 ? json(ganchos) : json({ error: { codigo: "sin_permiso", mensaje: "no" } }, estado);
      if (url === "/api/metricas") return json({ metricas: [] });
      if (url === "/api/publicaciones") return json({ publicaciones: [] });
      if (url === "/api/cuentas") return json({ cuentas: [] });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  return peticiones;
}

async function pintar(Pantalla: () => React.ReactNode) {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(Pantalla))));
}

const t = (clave: Parameters<typeof traducir>[1], vars?: Record<string, string | number>) => traducir("es", clave, vars);
const tarjeta = () => caja.querySelector('[aria-labelledby="titulo-tus-ganchos"]');
const ganchos = () => caja.querySelector("[data-tus-ganchos]");

describe("Métricas · tarjeta «Tus ganchos»", () => {
  it("con medidos: los mejores y los peores con sus vistas y la media por origen; solo lee", async () => {
    const peticiones = servidor(CON_MEDIDOS);
    await pintar(CMetricas);
    await esperar(() => tarjeta()?.textContent?.includes("El que más"), "la tarjeta con los ganchos");
    const texto = tarjeta()!.textContent!;
    expect(tarjeta()!.querySelector("h2")!.textContent).toBe(t("v2.gan.tus_titulo"));
    expect(texto).toContain(t("v2.gan.medidos", { n: 12, mejores: 1, peores: 1 }));
    expect(texto).toContain(t("v2.gan.vistas", { n: (5000).toLocaleString("es-ES") }));
    expect(texto).toContain("El que menos");
    expect(texto).toContain(t("v2.gan.origen_ia"));
    expect(texto).toContain(t("v2.gan.media", { media: "900", n: 4 }));
    expect(texto).not.toContain(t("v2.gan.apagado"));
    // Solo lee: ni PUT ni POST, y una sola lectura de los ganchos.
    expect(peticiones.filter((p) => !p.startsWith("GET "))).toEqual([]);
    expect(peticiones.filter((p) => p === "GET /api/ganchos/aprenden")).toHaveLength(1);
  });

  it("apagados y sin medidos: lo dice en una línea y enlaza a Ajustes", async () => {
    servidor({ ...BASE, ganchos_ia: false });
    await pintar(CMetricas);
    await esperar(() => tarjeta()?.textContent?.includes(t("v2.gan.apagado")), "el aviso de apagado");
    // Apagados, Claude no escribe ni aprende: nada de «Claude escribirá sin ejemplos».
    expect(tarjeta()!.textContent).toContain(t("v2.gan.sin_medidos_apagado"));
    expect(tarjeta()!.textContent).not.toContain(t("v2.gan.sin_medidos", { minimo: 5 }));
    expect(tarjeta()!.textContent).not.toContain("Claude escribirá");
    const enlace = tarjeta()!.querySelector("a")!;
    expect(enlace.getAttribute("href")).toBe("/ajustes");
    expect(enlace.textContent).toBe(t("v2.gan.ir_ajustes"));
  });

  it("apagados con medidos: enseña los medidos sin decir que Claude aprende de ellos", async () => {
    servidor({ ...CON_MEDIDOS, ganchos_ia: false });
    await pintar(CMetricas);
    await esperar(() => tarjeta()?.textContent?.includes("El que más"), "la tarjeta con los ganchos");
    const texto = tarjeta()!.textContent!;
    expect(texto).toContain(t("v2.gan.apagado"));
    expect(texto).toContain(t("v2.gan.medidos_apagado", { n: 12 }));
    expect(texto).not.toContain(t("v2.gan.medidos", { n: 12, mejores: 1, peores: 1 }));
    expect(texto).toContain("El que menos");
  });

  it("encendidos sin medidos: solo la línea de que aún no hay medidos, sin enlace", async () => {
    servidor(BASE);
    await pintar(CMetricas);
    await esperar(() => tarjeta()?.textContent?.includes(t("v2.gan.sin_medidos", { minimo: 5 })), "la línea sin medidos");
    expect(tarjeta()!.textContent).not.toContain(t("v2.gan.apagado"));
    expect(tarjeta()!.querySelector("a")).toBeNull();
  });

  it("si la ruta no deja verlo (403), la tarjeta no sale", async () => {
    servidor(BASE, 403);
    await pintar(CMetricas);
    await esperar(() => caja.querySelector('[aria-labelledby="titulo-ganadores"]'), "la pantalla");
    for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(tarjeta()).toBeNull();
  });

  it("Ajustes y Métricas pintan el mismo bloque con los mismos datos", async () => {
    servidor(CON_MEDIDOS);
    await pintar(CMetricas);
    await esperar(() => ganchos()?.textContent?.includes("El que más"), "Métricas");
    const enMetricas = ganchos()!.innerHTML;
    await act(async () => raiz!.unmount());
    caja.remove();
    await pintar(AjGanchos);
    await esperar(() => ganchos()?.textContent?.includes("El que más"), "Ajustes");
    expect(ganchos()!.innerHTML).toBe(enMetricas);
  });

  it("los textos nuevos existen en es y en", () => {
    for (const c of ["v2.gan.tus_titulo", "v2.gan.tus_sub", "v2.gan.apagado", "v2.gan.ir_ajustes", "v2.gan.medidos_apagado", "v2.gan.sin_medidos_apagado"]) {
      expect(traducir("es", c as never)).not.toBe(c);
      expect(traducir("en", c as never)).not.toBe(c);
    }
  });
});
