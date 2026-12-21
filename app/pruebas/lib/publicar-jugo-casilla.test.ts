// @vitest-environment jsdom
// Revisión de la tanda 3, JF4 (decisión del dueño, 18-dic): «Usar los textos del jugo» viene marcada solo si la versión
// no tiene descripción; si la tiene, desmarcada y manda la descripción. Y solo sale si el jugo tiene texto para la red
// de la cuenta elegida. Front fácil (Fase 6): es un botón «Usar el texto del jugo» con aria-pressed (marcada = pulsado).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("clip=C1&version=V1");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/publicar", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CPublicar } = await import("@/componentes/CPublicar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const CASILLA = traducir("es", "pub3.usar_jugo");

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});

async function esperar(cond: () => boolean, porque: string) {
  for (let i = 0; i < 100 && !cond(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  expect(cond(), porque).toBe(true);
}

const vistos: string[] = [];
const cuerposVista: Record<string, unknown>[] = [];
afterEach(() => {
  vistos.length = 0;
  cuerposVista.length = 0;
});

/** Publicar con el clip C1: V1 con descripción, V2 sin ella; cuentas de `redes`; el jugo tiene texto para Instagram. */
async function pintar(redes: string[], { versionesFallan = false, versionesEsperan, jugoFalla = false }: { versionesFallan?: boolean; versionesEsperan?: Promise<void>; jugoFalla?: boolean } = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      vistos.push(url);
      if (url === "/api/cuentas") return json({ cuentas: redes.map((red, i) => ({ id: `A${i + 1}`, red, usuario: `cuenta_${red}`, estado: "activa", zernio_cuenta_id: "z1" })) });
      if (url === "/api/publicaciones") return json({ publicaciones: [] });
      if (url === "/api/clips") return json({ clips: [{ id: "C1", bruto_id: "B1", inicio_s: 0, fin_s: 30 }] });
      if (url === "/api/clips/C1/versiones") {
        if (versionesFallan) return json({ error: { codigo: "interno", mensaje: "Falló" } }, 500);
        if (versionesEsperan) {
          await versionesEsperan;
          return json({ versiones: [{ id: "V1", formato: "base", limpio: true, descripcion: null }] });
        }
        return json({ versiones: [{ id: "V1", formato: "base", limpio: true, descripcion: "Mi descripción" }, { id: "V2", formato: "base", limpio: true, descripcion: null }] });
      }
      if (url === "/api/jugo?clip_id=C1" && jugoFalla) return json({ error: { codigo: "interno", mensaje: "Falló" } }, 500);
      if (url === "/api/jugo?clip_id=C1") return json({ jugos: [{ id: "J1", partes: { textos: { estado: "hecha" } }, redes_con_texto: ["instagram"] }] });
      if (url === "/api/publicaciones/vista-previa") {
        cuerposVista.push(JSON.parse(String(init?.body ?? "{}")));
        return json({ error: { codigo: "interno", mensaje: "No hace falta" } }, 500);
      }
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CPublicar))));
}
/** El botón del jugo, como casilla: `checked` = aria-pressed. */
const casilla = () => {
  const b = [...caja.querySelectorAll("button")].find((x) => x.textContent?.trim() === CASILLA);
  return b ? Object.assign(b, { get checked() { return b.getAttribute("aria-pressed") === "true"; } }) : null;
};
/** Pulsa la ficha de una cuenta (data-cuenta) o el botón de una versión (data-version). */
async function elegir(selector: string) {
  const b = caja.querySelector<HTMLButtonElement>(selector);
  expect(b, selector).not.toBeNull();
  await act(async () => b!.click());
}
const versionesListas = () => caja.querySelectorAll("[data-version]").length === 2;
const pedirVista = async () => {
  const b = [...caja.querySelectorAll("button")].find((x) => x.textContent?.includes(traducir("es", "c.pub_publicar_ahora")))!;
  await act(async () => b.click());
};

describe("Publicar: «Usar los textos del jugo» (JF4)", () => {
  it("con descripción en la versión sale desmarcada; al pasar a una versión sin descripción, marcada", async () => {
    await pintar(["instagram"]);
    await esperar(() => !!casilla(), "la casilla del jugo");
    await esperar(versionesListas, "las versiones");
    expect(casilla()!.checked).toBe(false);
    await elegir("[data-version=V2]");
    await esperar(() => casilla()?.checked === true, "marcada sin descripción");
  });

  it("si las versiones no cargan, no se sabe si hay descripción: desmarcada", async () => {
    await pintar(["instagram"], { versionesFallan: true });
    await esperar(() => !!casilla(), "la casilla del jugo");
    await esperar(() => vistos.includes("/api/clips/C1/versiones"), "la petición de versiones");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(casilla()!.checked).toBe(false);
  });

  it("si la persona la desmarca antes de que carguen las versiones, no se vuelve a marcar sola (F1)", async () => {
    let soltar: () => void = () => undefined;
    await pintar(["instagram"], { versionesEsperan: new Promise<void>((r) => (soltar = r)) });
    await esperar(() => !!casilla(), "la casilla del jugo");
    if (!casilla()!.checked) await act(async () => casilla()!.click());
    await act(async () => casilla()!.click());
    expect(casilla()!.checked).toBe(false);
    await act(async () => soltar());
    await esperar(() => caja.querySelectorAll("[data-version]").length === 1 && !caja.querySelector("#ayuda-version")?.textContent?.includes("Cargando"), "las versiones");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(casilla()!.checked).toBe(false);
  });

  it("F5: las redes con texto salen de la lista del clip, sin pedir la ficha de cada paquete", async () => {
    await pintar(["instagram"]);
    await esperar(() => !!casilla(), "la casilla con Instagram");
    expect(vistos.filter((u) => u.startsWith("/api/jugo/"))).toEqual([]);
  });

  it("no sale si el jugo no tiene texto para la red de la cuenta", async () => {
    await pintar(["tiktok"]);
    await esperar(versionesListas, "las versiones");
    await esperar(() => vistos.includes("/api/jugo?clip_id=C1"), "la ficha del jugo");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(casilla()).toBeNull();
  });

  it("si la lista de jugos falla, lo dice con Reintentar (antes la casilla desaparecía sin aviso)", async () => {
    await pintar(["instagram"], { jugoFalla: true });
    await esperar(() => !!caja.textContent?.includes(traducir("es", "app.error_red")), "el aviso");
    expect(casilla()).toBeNull();
    expect([...caja.querySelectorAll("button")].some((b) => b.textContent?.includes(traducir("es", "app.reintentar")))).toBe(true);
  });

  it("al cambiar de cuenta: con Instagram sale y con TikTok se va", async () => {
    await pintar(["instagram", "tiktok"]);
    await esperar(() => vistos.includes("/api/jugo?clip_id=C1") && versionesListas(), "el jugo y las versiones");
    await elegir("[data-cuenta=A1]");
    await esperar(() => !!casilla(), "la casilla con Instagram");
    await elegir("[data-cuenta=A2]");
    await esperar(() => casilla() === null, "sin casilla con TikTok");
  });

  it("la vista previa manda usar_jugo solo si la casilla está marcada y el jugo tiene texto para la red", async () => {
    await pintar(["instagram", "tiktok"]);
    await esperar(() => vistos.includes("/api/jugo?clip_id=C1") && versionesListas(), "el jugo y las versiones");
    await elegir("[data-cuenta=A1]");
    await elegir("[data-version=V2]");
    await esperar(() => casilla()?.checked === true, "marcada");
    await pedirVista();
    await esperar(() => cuerposVista.length === 1, "la primera vista previa");
    expect(cuerposVista[0].usar_jugo).toBe("1");
    await act(async () => casilla()!.click());
    await pedirVista();
    await esperar(() => cuerposVista.length === 2, "la segunda vista previa");
    expect(cuerposVista[1]).not.toHaveProperty("usar_jugo");
    await act(async () => casilla()!.click());
    await elegir("[data-cuenta=A2]");
    await esperar(() => casilla() === null, "sin casilla con TikTok");
    await pedirVista();
    await esperar(() => cuerposVista.length === 3, "la tercera vista previa");
    expect(cuerposVista[2]).not.toHaveProperty("usar_jugo");
  });
});
