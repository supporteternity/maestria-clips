// @vitest-environment jsdom
// Front fácil P (plan 2026-12-20 §6, maqueta v3 V.publicar): Publicar enseña un paso cada vez. «Siguiente» y «Revisar y
// publicar» avanzan, la barra de pasos vuelve a uno ya hecho, en el paso 3 «Publicar ahora» y «Programar» van arriba y
// con ?version= se empieza en el paso 2. Sobre el fondo de color sale la primera frase del vídeo (su gancho).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

const url = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(url.query), usePathname: () => "/publicar", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CPublicar } = await import("@/componentes/CPublicar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ES = (c: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", c, v);

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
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

async function pintar(query: string, o: { cuentas?: number; publicaciones?: unknown[] } = {}) {
  url.query = query;
  const cuentas = [{ id: "A1", usuario: "uno", estado: "activa", zernio_cuenta_id: "z1" }, { id: "A2", usuario: "dos", estado: "activa", zernio_cuenta_id: "z2" }].slice(0, o.cuentas ?? 2);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL) => {
      const u = String(entrada);
      if (u === "/api/cuentas") return json({ cuentas });
      if (u === "/api/publicaciones") return json({ publicaciones: o.publicaciones ?? [], ultimos_tipos: {} });
      if (u === "/api/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 32, puntuacion: 0.9, estado: "con_versiones", gancho: "Nadie te cuenta esto" }, { id: "C2", inicio_s: 40, fin_s: 70, puntuacion: 0.8, estado: "con_versiones", gancho: null }] });
      if (u === "/api/clips/C1/versiones") return json({ versiones: [{ id: "V1", formato: "base", limpio: true }] });
      return json({ error: { codigo: "no_encontrado", mensaje: u } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CPublicar))));
  await esperar(() => caja.querySelector("[data-clip=C1]") && caja.querySelector("[data-cuenta=A1]"), "la pantalla");
}

const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const pulsar = async (b: Element | null) => {
  expect(b).not.toBeNull();
  await act(async () => (b as HTMLElement).click());
};
const visto = (id: string) => !caja.querySelector(`#pub3-paso-${id}`)!.closest("[hidden]");
const pasosVistos = () => [1, 2, 3].filter((n) => visto(String(n)));
const enCurso = () => caja.querySelector("nav [aria-current=step]")?.textContent ?? "";
const paso = (clave: "pub3.paso_clip" | "pub3.paso_cuenta" | "pub3.paso_publicar") => [...caja.querySelectorAll("nav button")].find((b) => b.textContent?.includes(ES(clave))) as HTMLButtonElement;

describe("Publicar · un paso cada vez (front fácil P)", () => {
  it("sin parámetros: solo el paso 1; «Siguiente» espera a la versión y lleva al 2; «Revisar y publicar» al 3; la barra vuelve atrás", async () => {
    await pintar("");
    expect(pasosVistos()).toEqual([1]);
    expect(enCurso()).toContain(ES("pub3.paso_clip"));
    expect(boton(ES("pub3.siguiente"))!.disabled).toBe(true);
    expect(paso("pub3.paso_cuenta").disabled).toBe(true);
    await pulsar(caja.querySelector("[data-clip=C1] button"));
    await esperar(() => caja.querySelector("[data-version=V1]"), "las versiones");
    await pulsar(caja.querySelector("[data-version=V1]"));
    expect(pasosVistos()).toEqual([1]); // elegir la versión no salta solo: lo decide «Siguiente»
    await pulsar(boton(ES("pub3.siguiente")));
    expect(pasosVistos()).toEqual([2]);
    expect(enCurso()).toContain(ES("pub3.paso_cuenta"));
    expect(boton(ES("pub3.revisar"))!.disabled).toBe(true); // con dos cuentas, falta elegir una
    await pulsar(caja.querySelector("[data-cuenta=A2]"));
    await pulsar(boton(ES("pub3.revisar")));
    expect(pasosVistos()).toEqual([3]);
    expect(paso("pub3.paso_clip").className).toContain("hecho");
    await pulsar(paso("pub3.paso_clip"));
    expect(pasosVistos()).toEqual([1]);
    expect(caja.querySelector("[data-version=V1]")!.getAttribute("aria-pressed")).toBe("true"); // lo elegido sigue
  });

  it("con ?version= y ?tipo= empieza en el paso 2 con el clip ya elegido", async () => {
    await pintar("version=V1&tipo=trial");
    expect(pasosVistos()).toEqual([2]);
    expect(caja.querySelector("#pub3-paso-2 img")?.getAttribute("src")).toBe("/api/versiones/V1/poster");
    await esperar(() => caja.querySelector("[data-clip=C1] button")?.getAttribute("aria-pressed") === "true", "el clip de la versión");
  });

  it("en el paso 3, «Publicar ahora» y «Programar» van antes del resumen; los recientes siguen debajo", async () => {
    await pintar("clip=C1&version=V1&cuenta=A1", { publicaciones: [{ id: "P1", estado: "publicada", tipo: "normal", version_id: "V1", cuenta_social_id: "A1", publicada_en: "2026-12-01T10:00:00Z", creado_en: "2026-12-01T10:00:00Z", error: null, reintentable: false, gancho: "Así facturé 10K" }] });
    await pulsar(boton(ES("pub3.revisar")));
    expect(pasosVistos()).toEqual([3]);
    const ahora = boton(ES("c.pub_publicar_ahora"))!;
    expect(boton(ES("c.pub_programar_boton"))).not.toBeNull();
    expect(ahora.compareDocumentPosition(caja.querySelector("#pub3-paso-3 dl")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await esperar(() => caja.querySelector("ul.pub3-recientes li"), "los recientes");
    expect(caja.querySelector("ul.pub3-recientes")!.closest("[hidden]")).toBeNull();
  });

  it("sobre el fondo de color sale el gancho del vídeo; sin gancho, la etiqueta del clip o la cuenta", async () => {
    await pintar("", { publicaciones: [
      { id: "P1", estado: "publicada", tipo: "normal", version_id: "V1", cuenta_social_id: "A1", publicada_en: "2026-12-01T10:00:00Z", creado_en: "2026-12-01T10:00:00Z", error: null, reintentable: false, gancho: "Así facturé 10K" },
      { id: "P2", estado: "publicada", tipo: "normal", version_id: "V2", cuenta_social_id: "A1", publicada_en: "2026-12-01T10:00:00Z", creado_en: "2026-12-01T10:00:00Z", error: null, reintentable: false, gancho: null },
    ] });
    expect(caja.querySelector("[data-clip=C1] .pub3-frase")?.textContent).toBe("Nadie te cuenta esto");
    expect(caja.querySelector("[data-clip=C2] .pub3-frase")?.textContent).toMatch(/^Clip 2 · 0:40–1:10/);
    await esperar(() => caja.querySelectorAll("ul.pub3-recientes li").length === 2, "los recientes");
    const frases = [...caja.querySelectorAll("ul.pub3-recientes .pub3-frase")].map((f) => f.textContent);
    expect(frases).toEqual(["Así facturé 10K", "@uno"]);
    await pulsar(caja.querySelector("[data-clip=C1] button"));
    expect(caja.querySelector("#pub3-paso-2 .pub3-frase")?.textContent).toBe("Nadie te cuenta esto");
  });
});
