// @vitest-environment jsdom
// T1 · V2-FR-060 (maqueta v2, «Añadir nuevo estilo de edición»): la carpeta se elige en un desplegable con «+ Nueva carpeta»
// al final. Vale para mover un estilo (EEstilosCarpetas) y al crearlo (EAnadirEstilo, EEstiloEnlace). Solo en modo central.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilosCarpetas } from "@/componentes/EEstilosCarpetas";
import { EAnadirEstilo } from "@/componentes/EAnadirEstilo";
import { EEstiloEnlace } from "@/componentes/EEstiloEnlace";
import { traducir } from "@/i18n/textos";
import { formularioEstilo } from "@/lib/edicion-ui";
import { NUEVA_CARPETA } from "@/lib/estilos-carpetas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const e = (id: string, nombre: string, carpeta_menu: string) => ({ id, nombre, motor: "reelkit", carpeta_menu, origen: "local", publicado_id: null, publicado_version: null });
const nodo = (ruta: string, estilos: unknown[] = [], subcarpetas: unknown[] = []) => ({ ruta, nombre: ruta.split("/").at(-1), estilos, subcarpetas, total: estilos.length });
const CARPETAS = (central: boolean) => ({
  central,
  carpetas: [nodo("Viral", [e("E1", "Explosivo", "Viral")]), nodo("Motion"), nodo("Talking head")],
  rotos: [],
  puede: { publicar_cliente: false, publicar_global: false },
});

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; init?: RequestInit }[];
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 150; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
const poner = (el: HTMLInputElement | HTMLSelectElement, valor: string) =>
  act(async () => {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
const elegirArchivo = (el: HTMLInputElement, f: File) =>
  act(async () => {
    Object.defineProperty(el, "files", { value: [f], configurable: true });
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });

async function pintar(hijo: ReactElement, central: boolean, otras: (url: string, init?: RequestInit) => Response | null = () => null) {
  pedidos = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      const url = String(u);
      pedidos.push({ url, init });
      if (url === "/api/estilos/carpetas") return json(CARPETAS(central));
      return otras(url, init) ?? json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  await act(async () => {
    raiz.render(createElement(ProveedorIdioma, null, hijo));
  });
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("formularioEstilo · carpeta", () => {
  it("añade «carpeta» solo si se da", () => {
    const f = new File(["{}"], "x");
    expect([...formularioEstilo({ nombre: "a", spec: f, muestra: f, transcripcion: null, capturas: [], carpeta: "Motion" }).entries()].find(([k]) => k === "carpeta")?.[1]).toBe("Motion");
    expect([...formularioEstilo({ nombre: "a", spec: f, muestra: f, transcripcion: null, capturas: [] }).keys()]).not.toContain("carpeta");
  });
});

describe("EEstilosCarpetas · «+ Nueva carpeta» al mover", () => {
  it("mueve el estilo a una carpeta nueva escrita; si no vale, avisa y no deja mover", async () => {
    await pintar(createElement(EEstilosCarpetas), true, (url) => (url === "/api/estilos/E1/carpeta" ? json({ estilo: { id: "E1", carpeta_menu: "Viral/Ganchos" } }) : null));
    await esperar(() => caja.querySelector("select#f7-mover-E1"), "el desplegable de mover");
    const sel = caja.querySelector("select#f7-mover-E1") as HTMLSelectElement;
    expect([...sel.options].at(-1)!.textContent).toBe(ES("v2.f7.nueva"));
    await poner(sel, NUEVA_CARPETA);
    const campo = caja.querySelector("input#f7-mover-E1-nueva") as HTMLInputElement;
    expect(campo).not.toBeNull();
    await poner(campo, "../fuera");
    expect(caja.textContent).toContain(ES("v2.f7.nueva_mal"));
    expect(boton(ES("v2.f7.mover_aplicar"))!.disabled).toBe(true);
    await poner(campo, " Viral / Ganchos ");
    expect(boton(ES("v2.f7.mover_aplicar"))!.disabled).toBe(false);
    await act(async () => boton(ES("v2.f7.mover_aplicar"))!.click());
    await esperar(() => pedidos.some((p) => p.url === "/api/estilos/E1/carpeta"), "el PUT");
    const put = pedidos.find((p) => p.url === "/api/estilos/E1/carpeta")!;
    expect(put.init?.method).toBe("PUT");
    expect(JSON.parse(String(put.init?.body))).toEqual({ carpeta: "Viral/Ganchos" });
  });
});

describe("EAnadirEstilo · carpeta al crear", () => {
  async function rellenar() {
    await act(async () => caja.querySelector<HTMLButtonElement>("button[data-anadir-estilo]")!.click());
    await poner(caja.querySelector("input#estilo-nombre") as HTMLInputElement, "Nuevo");
    await elegirArchivo(caja.querySelector("input#estilo-spec") as HTMLInputElement, new File(["{}"], "spec.json", { type: "application/json" }));
    await elegirArchivo(caja.querySelector("input#estilo-muestra") as HTMLInputElement, new File(["x"], "m.mp4", { type: "video/mp4" }));
  }
  const crearOk = (url: string) => (url === "/api/estilos" ? json({ estilo: { id: "N1", nombre: "Nuevo", motor: "reelkit", estado: "borrador", validado_en: null, creado_en: "x" } }, 201) : null);

  it("en modo central elige la carpeta (Viral por defecto, o una nueva) y la manda en el formulario", async () => {
    await pintar(createElement(EAnadirEstilo, { alCambiar: () => {} }), true, crearOk);
    await rellenar();
    await esperar(() => caja.querySelector("select#estilo-carpeta"), "el desplegable de carpeta");
    const sel = caja.querySelector("select#estilo-carpeta") as HTMLSelectElement;
    expect(sel.value).toBe("Viral");
    await poner(sel, NUEVA_CARPETA);
    await poner(caja.querySelector("input#estilo-carpeta-nueva") as HTMLInputElement, "Entrevistas");
    await act(async () => boton(ES("e.add_boton"))!.click());
    await esperar(() => pedidos.some((p) => p.url === "/api/estilos"), "el POST");
    const cuerpo = pedidos.find((p) => p.url === "/api/estilos")!.init!.body as FormData;
    expect(cuerpo.get("carpeta")).toBe("Entrevistas");
  });

  it("en modo local no hay desplegable y no manda carpeta", async () => {
    await pintar(createElement(EAnadirEstilo, { alCambiar: () => {} }), false, crearOk);
    await rellenar();
    await esperar(() => pedidos.some((p) => p.url === "/api/estilos/carpetas"), "la lectura de carpetas");
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(caja.querySelector("select#estilo-carpeta")).toBeNull();
    await act(async () => boton(ES("e.add_boton"))!.click());
    await esperar(() => pedidos.some((p) => p.url === "/api/estilos"), "el POST");
    expect((pedidos.find((p) => p.url === "/api/estilos")!.init!.body as FormData).has("carpeta")).toBe(false);
  });
});

describe("EEstiloEnlace · carpeta al copiar", () => {
  it("manda la carpeta elegida en la vista previa", async () => {
    const previa = { que_pasara: "x", coste_creditos: 1, avisos: [], token_confirmacion: "conf_1", requiere_confirmacion_extra: false };
    await pintar(createElement(EEstiloEnlace, { lista: null, alCambiar: () => {} }), true, (url) => (url === "/api/estilos/enlace/vista-previa" ? json(previa) : null));
    await esperar(() => caja.querySelector("select#enlace-carpeta"), "el desplegable de carpeta");
    await poner(caja.querySelector("input#enlace-url") as HTMLInputElement, "https://www.instagram.com/reel/ABC/");
    await poner(caja.querySelector("input#enlace-nombre") as HTMLInputElement, "Copiado");
    await poner(caja.querySelector("select#enlace-carpeta") as HTMLSelectElement, "Motion");
    await act(async () => caja.querySelector<HTMLButtonElement>("button[data-enlace-coste]")!.click());
    await esperar(() => pedidos.some((p) => p.url === "/api/estilos/enlace/vista-previa"), "la vista previa");
    expect(JSON.parse(String(pedidos.find((p) => p.url === "/api/estilos/enlace/vista-previa")!.init!.body))).toEqual({ url: "https://www.instagram.com/reel/ABC/", nombre: "Copiado", carpeta: "Motion" });
  });
});
