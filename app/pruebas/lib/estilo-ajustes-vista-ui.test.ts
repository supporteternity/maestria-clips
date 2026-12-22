// @vitest-environment jsdom
// Revisión en el navegador (21-dic) de la vista previa del panel de ajustes (EAjustesEstilo): sin muestra no se pide (EC-4),
// reemplazada por otra pestaña se vuelve a pedir sin aviso (AV-2), «Música desde» y «Limpiar ruido» no recomponen (AV-5),
// y la maquetación a 375 y 1440 px (AV-3, AV-4). fetch falso: nada real.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EAjustesEstilo } from "@/componentes/EAjustesEstilo";
import { MUSICA_DESDE } from "@/lib/ajustes-estilo";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AJUSTES = {
  tam_subtitulos: 86, graficos: true, graficos_cada_s: 6, tipos: [], destacar: null, broll: false, broll_cada_s: 5, limpiar_audio: false,
  variar_transiciones: false, efectos_cortes: "todos", adelanto_ms: 0, trazo: "limpio", anim_subtitulo: "pop", cierre: "box", con_cierre: true, gancho: null, versus: "tarjetas", musica_desde: MUSICA_DESDE[0],
};
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root;
let caja: HTMLDivElement;
let posts: number;
let respuestas: Response[];

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  posts = 0;
  respuestas = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/estilos/E1/ajustes") return json({ ajustes: AJUSTES });
    if (url === "/api/estilos/E1/vista-previa" && init?.method === "POST") {
      posts++;
      return respuestas.shift() ?? json({ url: `/api/estilos/E1/vista-previa/K${posts}/index.html` });
    }
    return json({});
  }));
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const espera = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await espera(10);
  }
  throw new Error(`No llegó: ${que}`);
}
const pintar = (props: object = {}) => act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EAjustesEstilo, { estiloId: "E1", fijo: true, ...props }))));
const player = () => caja.querySelector("hyperframes-player")?.getAttribute("src");

describe("vista previa del panel de ajustes", () => {
  it("EC-4: sin muestra no pide la vista previa y lo dice", async () => {
    await pintar({ sinMuestra: true });
    await esperar(() => caja.querySelector("[data-vista-previa]"), "el panel");
    await espera(600);
    expect(posts).toBe(0);
    expect(caja.querySelector("[data-vista-previa]")!.textContent).toContain(traducir("es", "aj.vista_sin_muestra"));
  });

  it("AV-2: si otra pestaña la reemplaza, la vuelve a pedir una vez sin aviso", async () => {
    respuestas = [json({ error: { codigo: "vista_previa_reemplazada", mensaje: "Otra petición…", mensaje_en: "Another…" } }, 409)];
    await pintar();
    await esperar(() => player(), "el reproductor");
    expect(posts).toBe(2);
    expect(caja.querySelector("[data-vista-previa]")!.textContent).not.toContain("Otra petición");
  });

  it("AV-2: en la primera carga, con dos 409 seguidos vuelve a pedir y no se queda en «Preparando…»", async () => {
    const reemplazada = () => json({ error: { codigo: "vista_previa_reemplazada", mensaje: "Otra petición…", mensaje_en: "Another…" } }, 409);
    respuestas = [reemplazada(), reemplazada()];
    await pintar();
    await esperar(() => player(), "el reproductor");
    expect(posts).toBe(3);
  });

  it("AV-2: si sigue reemplazada sin vista previa anterior, lo dice en vez de quedarse en «Preparando…»", async () => {
    const reemplazada = () => json({ error: { codigo: "vista_previa_reemplazada", mensaje: "Otra petición…", mensaje_en: "Another…" } }, 409);
    respuestas = [reemplazada(), reemplazada(), reemplazada()];
    await pintar();
    await esperar(() => posts === 3, "el tercer intento");
    await esperar(() => caja.querySelector("[data-vista-previa]")!.textContent!.includes("Otra petición"), "el aviso");
    expect(caja.querySelector("[data-vista-previa]")!.textContent).not.toContain(traducir("es", "aj.vista_preparando"));
  });

  it("AV-5: «Música desde» y «Limpiar ruido de fondo» no recomponen; otro ajuste sí", async () => {
    await pintar();
    await esperar(() => player(), "el reproductor");
    expect(posts).toBe(1);
    const musica = [...caja.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === MUSICA_DESDE[1]))!;
    await act(async () => {
      musica.value = MUSICA_DESDE[1];
      musica.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const limpiar = [...caja.querySelectorAll("label")].find((l) => l.textContent === traducir("es", "aj.limpiar_audio"))!.querySelector("input")!;
    await act(async () => limpiar.click());
    expect(limpiar.checked).toBe(true);
    await espera(600);
    expect(posts).toBe(1);
    const tam = caja.querySelector<HTMLInputElement>("input[type=number]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tam, "90");
      tam.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await esperar(() => posts === 2, "la vista previa nueva");
  });

  it("P6 (22-dic): el interruptor del cierre lo quita de la vista previa y apaga el selector del cierre", async () => {
    const cuerpos: Record<string, unknown>[] = [];
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/estilos/E1/vista-previa" && init?.method === "POST") cuerpos.push(JSON.parse(String(init.body)));
      return base(url, init);
    }));
    await pintar();
    await esperar(() => player(), "el reproductor");
    const caja_cierre = [...caja.querySelectorAll("label")].find((l) => l.textContent === traducir("es", "aj.con_cierre"))!.querySelector("input")!;
    const selector = [...caja.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === "sting"))!;
    expect(caja_cierre.checked).toBe(true);
    expect(selector.disabled).toBe(false);
    await act(async () => caja_cierre.click());
    expect(selector.disabled).toBe(true);
    await esperar(() => cuerpos.length === 2, "la vista previa sin cierre");
    expect(JSON.stringify(cuerpos[1])).toContain('"con_cierre":false');
  });

  it("navegador 21-dic (7): al cambiar un ajuste mientras compone, cancela la petición anterior (sin 409 en la consola)", async () => {
    const senales: AbortSignal[] = [];
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/estilos/E1/vista-previa" && init?.method === "POST" && senales.length === 0) {
        senales.push(init.signal!);
        posts++;
        return new Promise<Response>((_, mal) => init.signal!.addEventListener("abort", () => mal(new DOMException("abortada", "AbortError"))));
      }
      return base(url, init);
    }));
    await pintar();
    await esperar(() => posts === 1, "la primera petición");
    const tam = caja.querySelector<HTMLInputElement>("input[type=number]")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tam, "90");
      tam.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(senales[0].aborted).toBe(true);
    await esperar(() => player(), "el reproductor de la segunda");
    expect(posts).toBe(2);
  });

  it("navegador 21-dic (6): vista_previa_lenta enseña el aviso con «Reintentar», que la vuelve a pedir", async () => {
    respuestas = [json({ error: { codigo: "vista_previa_lenta", mensaje: "El equipo va muy cargado…", mensaje_en: "The computer…" } }, 503)];
    await pintar();
    await esperar(() => caja.querySelector("[data-vista-previa]")?.textContent?.includes("El equipo va muy cargado"), "el aviso");
    const boton = [...caja.querySelectorAll("button")].find((b) => b.textContent === traducir("es", "aj.vista_reintentar"))!;
    expect(boton).toBeTruthy();
    await act(async () => boton.click());
    await esperar(() => player(), "el reproductor");
    expect(posts).toBe(2);
    expect([...caja.querySelectorAll("button")].some((b) => b.textContent === traducir("es", "aj.vista_reintentar"))).toBe(false);
  });

  it("navegador 21-dic (6): si tarda más de 10 s, dice que el equipo va cargado", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
      vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/estilos/E1/vista-previa") { posts++; return new Promise<Response>(() => {}); }
        return base(url, init);
      }));
      await pintar();
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(posts).toBe(1);
      const vista = () => caja.querySelector("[data-vista-previa]")!.textContent;
      expect(vista()).toContain(traducir("es", "aj.vista_preparando"));
      expect(vista()).not.toContain(traducir("es", "aj.vista_preparando_cargado"));
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      expect(vista()).toContain(traducir("es", "aj.vista_preparando_cargado"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("navegador 21-dic (6): el aviso «va cargado» no pasa a la petición siguiente", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Response>;
      vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/estilos/E1/vista-previa") { posts++; return new Promise<Response>(() => {}); }
        return base(url, init);
      }));
      await pintar();
      await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
      const vista = () => caja.querySelector("[data-vista-previa]")!.textContent;
      expect(vista()).toContain(traducir("es", "aj.vista_preparando_cargado"));
      const tam = caja.querySelector<HTMLInputElement>("input[type=number]")!;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tam, "90");
        tam.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(500); });
      expect(posts).toBe(2);
      expect(vista()).toContain(traducir("es", "aj.vista_preparando"));
      expect(vista()).not.toContain(traducir("es", "aj.vista_preparando_cargado"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("AV-3 y AV-4: la vista previa queda fija al bajar y los selectores van en 1 columna en el móvil", async () => {
    await pintar();
    await esperar(() => caja.querySelector("[data-vista-previa]"), "el panel");
    expect(caja.querySelector("[data-vista-previa]")!.className).toMatch(/md:sticky md:top-0 md:self-start/);
    const rejillas = [...caja.querySelectorAll("[data-ajustes-estilo] .grid")].filter((g) => g.className.includes("grid-cols-2"));
    expect(rejillas.length).toBe(2);
    for (const g of rejillas) expect(g.className.split(" ")).toEqual(expect.arrayContaining(["grid-cols-1", "sm:grid-cols-2"]));
  });

  it.each(["es", "en"] as const)("AV-5: el aviso de la vista previa dice que la música y la limpieza solo van en el final (%s)", (idioma) => {
    expect(traducir(idioma, "aj.vista_difiere")).toContain(idioma === "es" ? "La música y la limpieza del ruido solo se oyen en el vídeo final" : "Music and noise cleanup are only heard in the final video");
  });
});
