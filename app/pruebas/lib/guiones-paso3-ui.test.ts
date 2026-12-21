// @vitest-environment jsdom
// Front fácil · Fase 3 (tanda G): paso 3 como la maqueta v3 (rehacer arriba del texto y chip con la duración estimada),
// ayudas de una línea, «Mis guiones» vacío con botón al paso 1 y el enlace del paso 1 a lo ancho en móvil.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { GGuiones } from "@/componentes/GGuiones";
import { PRehacerGuion } from "@/componentes/PRehacerGuion";
import { traducir } from "@/i18n/textos";
import { es, en } from "@/i18n/v2/gui3";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/guiones" }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEXTO = Array(95).fill("palabra").join(" ");
const GUION = { id: "G1", estructura_id: null, tema: "Mi tema", texto: TEXTO, version: 1, creado_en: "2026-12-11T10:00:00Z" };
const VIDEO = { id: "V1", usuario: "otro", red: "instagram", url: "https://www.instagram.com/reel/ABC/", transcrito: true, vistas: 10, fotograma_url: null };
const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const ES = (c: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", c, v);

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

async function montar(guiones: unknown[], url = "/guiones") {
  localStorage.setItem("mclips_idioma", "es");
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL) => {
      const u = String(entrada);
      if (u === "/api/guiones") return json({ guiones });
      if (u === "/api/estructuras") return json({ estructuras: [] });
      if (u === "/api/videos-competencia") return json({ videos: [VIDEO] });
      if (u === "/api/guiones/G1/rehacer") return new Response(JSON.stringify({ error: { codigo: "claude_no_conectado", mensaje: "x" } }), { status: 409, headers: { "content-type": "application/json" } });
      return json({ brutos: [] });
    }),
  );
  history.replaceState(null, "", url);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(GGuiones))));
}

afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

describe("Guiones · paso 3 como la maqueta", () => {
  it("rehacer va arriba del texto y hay un chip con la duración estimada", async () => {
    await montar([GUION]);
    const tarjeta = () => caja.querySelector<HTMLButtonElement>(`button[aria-label="${ES("gui3.abrir", { tema: GUION.tema })}"]`);
    await esperar(tarjeta, "el guion en Mis guiones");
    await act(async () => tarjeta()!.click());
    const grupo = caja.querySelector(`[role=group][aria-label="${ES("p.reh_titulo")}"]`)!;
    const texto = caja.querySelector("#gui3-texto")!;
    expect(grupo.compareDocumentPosition(texto) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(caja.textContent).toContain(ES("gui3.duracion", { n: 38 }));
  });
  it("rehacer va en la fila del título y del chip, tras un espaciador, y baja de línea en móvil", async () => {
    await montar([GUION]);
    const tarjeta = () => caja.querySelector<HTMLButtonElement>(`button[aria-label="${ES("gui3.abrir", { tema: GUION.tema })}"]`);
    await esperar(tarjeta, "el guion en Mis guiones");
    await act(async () => tarjeta()!.click());
    const grupo = caja.querySelector<HTMLElement>(`[role=group][aria-label="${ES("p.reh_titulo")}"]`)!;
    const fila = grupo.parentElement!;
    expect(fila.className).toMatch(/\bfila\b/);
    expect(fila.querySelector("h2")).not.toBeNull();
    expect(fila.textContent).toContain(ES("gui3.duracion", { n: 38 }));
    expect(grupo.previousElementSibling?.className).toMatch(/\bsp\b/);
    expect(grupo.className).not.toMatch(/\bmt-3\b/);
    expect(grupo.querySelector("div")!.className).toMatch(/\bflex-wrap\b/);
  });
  it("en la fila, el error de rehacer ocupa su propia línea (fuera del grupo de botones)", async () => {
    await montar([GUION]);
    const tarjeta = () => caja.querySelector<HTMLButtonElement>(`button[aria-label="${ES("gui3.abrir", { tema: GUION.tema })}"]`);
    await esperar(tarjeta, "el guion en Mis guiones");
    await act(async () => tarjeta()!.click());
    const grupo = caja.querySelector<HTMLElement>(`[role=group][aria-label="${ES("p.reh_titulo")}"]`)!;
    await act(async () => grupo.querySelectorAll("button")[1].click());
    await esperar(() => caja.querySelector("[role=alert]"), "el error de rehacer");
    const aviso = caja.querySelector<HTMLElement>("[role=alert]")!;
    expect(aviso.className).toMatch(/\bbasis-full\b/);
    expect(aviso.parentElement).toBe(caja.querySelector(`[role=group][aria-label="${ES("p.reh_titulo")}"]`)!.parentElement);
  });
  it("sin enLinea conserva su aspecto (margen de arriba y avisos dentro del grupo)", async () => {
    localStorage.setItem("mclips_idioma", "es");
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const g = { id: "G1", texto: TEXTO, version: 1 };
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(PRehacerGuion, { guion: g, alRehacer: () => undefined }))));
    const grupo = caja.querySelector<HTMLElement>(`[role=group][aria-label="${ES("p.reh_titulo")}"]`)!;
    expect(grupo.className).toMatch(/\bmt-3\b/);
  });
  it("el paso 3 tiene una sola línea de ayuda", async () => {
    await montar([GUION]);
    const tarjeta = () => caja.querySelector<HTMLButtonElement>(`button[aria-label="${ES("gui3.abrir", { tema: GUION.tema })}"]`);
    await esperar(tarjeta, "el guion en Mis guiones");
    await act(async () => tarjeta()!.click());
    expect(caja.textContent).toContain(ES("gui3.texto_ayuda"));
    expect(caja.querySelector("#gui3-grabar-ayuda")).toBeNull();
    expect("gui3.grabar_ayuda" in es).toBe(false);
  });
});

describe("Guiones · «Mis guiones» vacío", () => {
  it("tiene un botón que lleva al paso 1", async () => {
    await montar([], "/guiones?video=V1");
    await esperar(() => caja.querySelector('[aria-current="step"]')?.textContent?.includes(ES("gui3.paso2")), "el paso 2");
    await esperar(() => boton(ES("gui3.mis_ir_paso1")), "el botón del vacío");
    await act(async () => boton(ES("gui3.mis_ir_paso1"))!.click());
    expect(caja.querySelector('[aria-current="step"]')?.textContent).toContain(ES("gui3.paso1"));
  });
});

describe("Guiones · textos y enlace en móvil", () => {
  it("la ayuda del paso 3 es de una línea corta (una frase, ≤ 70 caracteres)", () => {
    for (const d of [es, en])
      for (const k of ["gui3.texto_ayuda"] as const) {
        expect(d[k].length).toBeLessThanOrEqual(70);
        expect(d[k].replace(/[.…]$/, "")).not.toMatch(/[.;] /);
      }
  });
  it("el campo del enlace ocupa toda la fila en móvil y vuelve a su ancho en escritorio", async () => {
    await montar([]);
    const campo = caja.querySelector("#gui3-enlace")!;
    expect(campo.className).toMatch(/\bbasis-full\b/);
    expect(campo.className).toMatch(/\bsm:basis-auto\b/);
  });
});

describe("G1: tras rehacer sale el aviso del guion nuevo", () => {
  it("pulsar rehacer pone el guion nuevo, su texto y el aviso «Guion nuevo (versión n)»", async () => {
    await montar([GUION]);
    const anterior = globalThis.fetch;
    const NUEVO = { ...GUION, id: "G2", texto: "texto nuevo del guion", version: 2 };
    vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => (String(entrada) === "/api/guiones/G1/rehacer" ? json({ guion: NUEVO }) : anterior(entrada, init))));
    const tarjeta = () => caja.querySelector<HTMLButtonElement>(`button[aria-label="${ES("gui3.abrir", { tema: GUION.tema })}"]`);
    await esperar(tarjeta, "el guion en Mis guiones");
    await act(async () => tarjeta()!.click());
    await act(async () => boton(ES("p.reh_otro_gancho"))!.click());
    await esperar(() => caja.querySelector("[role=status]")?.textContent === ES("p.reh_hecho", { n: 2 }), "el aviso del guion nuevo");
    expect(caja.querySelector<HTMLTextAreaElement>("#gui3-texto")!.value).toBe(NUEVO.texto);
  });
});
