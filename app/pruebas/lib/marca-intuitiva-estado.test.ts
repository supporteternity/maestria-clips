// @vitest-environment jsdom
// Mi marca intuitiva con estado (revisión de mc-ux): la barra pasa a «sin guardar» al escribir y vuelve a «Todo guardado»
// al guardar; lo escrito mientras dura el PUT no se pierde; el logo se sube al elegirlo; los tonos no pasan del tope.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined, refresh: () => undefined };
  return { useRouter: () => router, usePathname: () => "/marca", useSearchParams: () => new URLSearchParams() };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { GMarca, alternarTono, BotonesTono } = await import("@/componentes/GMarca");
const { TEXTOS } = await import("@/i18n/textos");
const { LIMITES_MARCA } = await import("@/lib/configuracion-ui");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const es = (k: string) => (TEXTOS.es as Record<string, string>)[k];
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const MARCA = { nombre: "Mi negocio", tono: "", cliente_ideal: "", oferta: "", competencia: "", logo_ruta: null };

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});

const esperar = async () => {
  for (let i = 0; i < 10; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

/** Escribe en un input o textarea controlado por React (el setter nativo, luego el evento input). */
async function escribir(el: HTMLInputElement | HTMLTextAreaElement, valor: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function pintar(alPut?: () => Promise<Response>) {
  const pedidas: { url: string; metodo: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? "GET";
      pedidas.push({ url, metodo });
      if (url === "/api/marca" && metodo === "PUT") return alPut ? alPut() : json({ ...MARCA, ...JSON.parse(String(init!.body)) });
      if (url === "/api/marca/logo" && metodo === "POST") return json({ ...MARCA, logo_ruta: "logo.png" });
      if (url === "/api/marca") return json(MARCA);
      if (url === "/api/marca/archivos") return json({ archivos: [] });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(GMarca))));
  await esperar();
  return pedidas;
}

const barra = () => caja.querySelector(".marca-ux-guardar")!.textContent ?? "";
const oferta = () => caja.querySelector<HTMLTextAreaElement>("#campo-oferta")!;
const enviar = async () => {
  await act(async () => caja.querySelector<HTMLFormElement>("form[aria-labelledby=titulo-perfil]")!.requestSubmit());
};

describe("Perfil de Mi marca con estado", () => {
  it("al escribir la barra dice «sin guardar» y al guardar vuelve a «Todo guardado»", async () => {
    await pintar();
    expect(barra()).toContain(es("g.mar_ux_todo_guardado"));
    await escribir(oferta(), "Curso de cocina");
    expect(barra()).toContain(es("g.mar_ux_sin_guardar"));
    await enviar();
    await esperar();
    expect(barra()).toContain(es("g.mar_ux_todo_guardado"));
    expect(oferta().value).toBe("Curso de cocina");
  });

  it("lo escrito mientras dura el PUT se conserva y queda «sin guardar»", async () => {
    let soltar!: (r: Response) => void;
    await pintar(() => new Promise<Response>((r) => (soltar = r)));
    await escribir(oferta(), "Curso");
    await enviar();
    await escribir(oferta(), "Curso de cocina");
    await act(async () => soltar(json({ ...MARCA, oferta: "Curso" })));
    await esperar();
    expect(oferta().value).toBe("Curso de cocina");
    expect(barra()).toContain(es("g.mar_ux_sin_guardar"));
  });

  it("el logo se sube con solo elegirlo (POST /api/marca/logo)", async () => {
    const pedidas = await pintar();
    const input = caja.querySelector<HTMLInputElement>(".marca-ux-zona input[type=file]")!;
    const archivo = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [archivo], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await esperar();
    expect(pedidas).toContainEqual({ url: "/api/marca/logo", metodo: "POST" });
  });
});

describe("tonos de un toque", () => {
  it("al quitar un tono deja el resto del texto como estaba", () => {
    expect(alternarTono("Cercano,\n  directo ,con humor", "Directo")).toBe("Cercano,con humor");
    expect(alternarTono("Cercano,  directo", "cercano")).toBe("directo");
  });

  it("no deja pulsar un tono que pasaría del tope del texto", async () => {
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const largo = "x".repeat(LIMITES_MARCA.texto - 3);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(BotonesTono, { valor: largo, alCambiar: () => {} }))));
    const botones = [...caja.querySelectorAll("button")];
    expect(botones.length).toBe(6);
    expect(botones.every((b) => b.disabled)).toBe(true);
  });
});

/** Un evento de arrastre como el del navegador (jsdom no tiene DragEvent): `tipos` es dataTransfer.types. */
function arrastre(tipo: "dragover" | "drop", tipos: string[]) {
  const e = new Event(tipo, { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", { value: { types: tipos, dropEffect: "copy" } });
  return e as Event & { dataTransfer: { types: string[]; dropEffect: string } };
}

describe("soltar un archivo en Mi marca (mi-marca-ux-1)", () => {
  it("fuera de una zona que lo acepte, el navegador no lo abre (no se pierde lo escrito) y el cursor dice que no", async () => {
    await pintar();
    await escribir(oferta(), "Curso de cocina");
    for (const destino of [document.body, oferta(), caja.querySelector(".marca-ux-zona")!]) {
      const sobre = arrastre("dragover", ["Files"]);
      const suelta = arrastre("drop", ["Files"]);
      destino.dispatchEvent(sobre);
      destino.dispatchEvent(suelta);
      expect(sobre.defaultPrevented).toBe(true);
      expect(sobre.dataTransfer.dropEffect).toBe("none");
      expect(suelta.defaultPrevented).toBe(true);
    }
    expect(oferta().value).toBe("Curso de cocina");
  });

  it("mientras se sube el logo, soltar otro sobre la zona tampoco lo abre", async () => {
    let soltarPost: (r: Response) => void = () => {};
    vi.stubGlobal("fetch", vi.fn());
    await pintar();
    const f0 = globalThis.fetch as unknown as (u: RequestInfo | URL, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn((u: RequestInfo | URL, i?: RequestInit) => (String(u) === "/api/marca/logo" ? new Promise<Response>((r) => (soltarPost = r)) : f0(u, i))));
    const input = caja.querySelector<HTMLInputElement>(".marca-ux-zona input[type=file]")!;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array([1])], "a.png", { type: "image/png" })], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(input.disabled).toBe(true);
    const suelta = arrastre("drop", ["Files"]);
    input.dispatchEvent(suelta);
    expect(suelta.defaultPrevented).toBe(true);
    await act(async () => soltarPost(json(MARCA)));
  });

  it("sobre la zona libre el input recibe el archivo, y arrastrar texto a una caja sigue funcionando", async () => {
    await pintar();
    const input = caja.querySelector<HTMLInputElement>(".marca-ux-zona input[type=file]")!;
    const archivo = arrastre("drop", ["Files"]);
    input.dispatchEvent(archivo);
    expect(archivo.defaultPrevented).toBe(false);
    const texto = arrastre("drop", ["text/plain"]);
    oferta().dispatchEvent(texto);
    expect(texto.defaultPrevented).toBe(false);
  });

  it("al salir de Mi marca deja de frenar los arrastres", async () => {
    await pintar();
    await act(async () => raiz!.unmount());
    raiz = null;
    const suelta = arrastre("drop", ["Files"]);
    document.body.dispatchEvent(suelta);
    expect(suelta.defaultPrevented).toBe(false);
  });

  it("con cambios sin guardar, cerrar o recargar la pestaña pide confirmación; sin cambios, no", async () => {
    await pintar();
    const salir = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(salir()).toBe(false);
    await escribir(oferta(), "Curso de cocina");
    expect(salir()).toBe(true);
  });
});
