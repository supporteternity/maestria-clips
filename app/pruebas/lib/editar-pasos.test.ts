// @vitest-environment jsdom
// Front fácil · Fase 4a: Editar en 3 pasos (docs/maqueta-v3.html, V.editar). 1 · Tu vídeo: soltar/elegir un archivo o
// pegar un enlace (se transcribe y se recorta solo) y la galería; 2 · Elige el estilo: tarjetas con la foto de cada estilo;
// 3 · Resultado: el estudio y debajo Publicar, 5 versiones y Sacar el jugo. Con fetch falso (sin red ni app).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { VVersiones } from "@/componentes/VClip";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const NO = (url: string) => json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
const estilo = (id: string, nombre: string) => ({ id, nombre, motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [], tiene_poster: true });
const ESTILOS = [estilo("S1", "Uno"), estilo("S2", "Dos")];
const CLIPS = [
  { id: "c2", bruto_id: "B1", inicio_s: 0, fin_s: 30, puntuacion: 0.64, creado_en: "2026-12-13T10:00:00Z", estado: "sin_versiones" },
  { id: "c1", bruto_id: "B1", inicio_s: 0, fin_s: 30, puntuacion: null, creado_en: "2026-12-13T12:00:00Z", estado: "sin_versiones" },
];
const EDICIONES = {
  clip_origen_id: "c2",
  ediciones: [{ id: "E1", numero: 1, padre_id: null, origen: "estilo", pedido: null, estado: "hecha", clip_id: "c1", estilo: { id: "S1", nombre: "Uno" }, creado_en: "2026-12-13T12:00:00Z" }],
  chat: [],
};

let raiz: Root;
let caja: HTMLDivElement;
let llamadas: { url: string; metodo: string; cuerpo: unknown }[];

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 150; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const pasoActual = () => caja.querySelector('nav [aria-current="step"]')?.textContent;

function api(extra: (url: string, metodo: string) => Response | null = () => null, clips = CLIPS) {
  return vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? "GET";
    llamadas.push({ url, metodo, cuerpo: init?.body });
    const r = extra(url, metodo);
    if (r) return r;
    if (url === "/api/clips") return json({ clips });
    if (url === "/api/brutos" && metodo === "GET") return json({ brutos: [{ id: "B1", nombre: "oficina.mp4", duracion_s: 30, creado_en: "2026-12-13T08:00:00Z" }] });
    if (url === "/api/estilos") return json({ estilos: ESTILOS });
    if (url === "/api/estilos/carpetas") return NO(url);
    if (url.endsWith("/versiones")) return json({ versiones: [] });
    if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
    return NO(url);
  });
}

async function pintar(url: string, f: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", f);
  window.history.replaceState(null, "", url);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones))));
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  llamadas = [];
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Paso 1 · Tu vídeo", () => {
  it("la zona de soltar y la galería con la foto del gancho siempre (ruta de póster del clip y su texto debajo)", async () => {
    await pintar("/versiones", api());
    await esperar(() => caja.querySelectorAll("button.v2-clip").length > 0, "la galería");
    expect(pasoActual()).toContain(ES("edi3.paso1"));
    expect(caja.textContent).toContain(ES("edi3.soltar"));
    const img = caja.querySelector("button.v2-clip img");
    expect(img?.getAttribute("src")).toMatch(/^\/api\/clips\/c[12]\/poster$/);
    expect(caja.querySelector("button.v2-clip .gui3-sin-foto")?.textContent).toBeTruthy();
  });

  it("sin clips también se puede subir (no manda a /videos): el vacío lleva un botón que va a la zona de subir", async () => {
    await pintar("/versiones", api(() => null, []));
    await esperar(() => caja.textContent?.includes(ES("edi3.sin_clips")), "el vacío");
    expect(caja.textContent).toContain(ES("edi3.soltar"));
    await act(async () => boton(ES("edi3.sin_clips_subir"))!.click());
    expect(document.activeElement?.classList.contains("edi3-soltar")).toBe(true);
  });

  it("la cabecera de cada vídeo de la galería lleva su foto (póster del bruto) y, si falla, su nombre sobre color", async () => {
    await pintar("/versiones", api());
    await esperar(() => caja.querySelector(".v2-grupo-bruto"), "la cabecera del bruto");
    const cabecera = caja.querySelector(".v2-grupo-bruto")!;
    expect(cabecera.querySelector("img")?.getAttribute("src")).toBe("/api/brutos/B1/poster");
    expect(cabecera.querySelector(".gui3-sin-foto")?.textContent).toBe("oficina.mp4");
  });

  it("en modo local no pide GET /api/central/revision (daba 404 en la consola); en central, sí", async () => {
    const sesion = (modo: string) => (url: string) => (url === "/api/sesion" ? json({ hay_cuenta: true, sesion_abierta: true, modo }) : null);
    await pintar("/versiones", api(sesion("local")));
    await esperar(() => caja.querySelector("button.v2-clip") && llamadas.some((l) => l.url === "/api/sesion"), "la galería y la sesión");
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(llamadas.some((l) => l.url === "/api/central/revision")).toBe(false);
    await act(async () => raiz.unmount());
    caja.remove();
    llamadas = [];
    await pintar("/versiones", api(sesion("central")));
    await esperar(() => llamadas.some((l) => l.url === "/api/central/revision"), "la petición de revisión en central");
  });

  it("un archivo de más de 5 GB pide confirmar antes de subirlo; «Subirlo igualmente» lo manda con aceptar_grande", async () => {
    const f = api((url, metodo) => (url.startsWith("/api/brutos?") && metodo === "POST" ? json({ error: { codigo: "x", mensaje: "parado" } }, 500) : null));
    await pintar("/versiones", f);
    await esperar(() => caja.querySelector("[data-edi3-archivo]"), "la zona de subir");
    const archivo = new File([new Uint8Array([1])], "enorme.mov", { type: "video/quicktime" });
    Object.defineProperty(archivo, "size", { value: 6 * 1024 ** 3 });
    const entrada = caja.querySelector<HTMLInputElement>("[data-edi3-archivo]")!;
    Object.defineProperty(entrada, "files", { value: [archivo], configurable: true });
    await act(async () => entrada.dispatchEvent(new Event("change", { bubbles: true })));
    const aviso = caja.querySelector('[role="alertdialog"]')!;
    expect(aviso.textContent).toContain(ES("edi3.grande", { nombre: "enorme.mov" }));
    expect(llamadas.some((l) => l.metodo === "POST")).toBe(false);
    await act(async () => boton(ES("edi3.grande_subir"))!.click());
    await esperar(() => llamadas.some((l) => l.url.startsWith("/api/brutos?")), "la subida");
    const q = new URLSearchParams(llamadas.find((l) => l.url.startsWith("/api/brutos?"))!.url.split("?")[1]);
    expect(q.get("aceptar_grande")).toBe("1");
    expect(q.get("nombre")).toBe("enorme.mov");
  });

  it("al elegir un archivo: lo sube en el cuerpo con su nombre y el guion de ?grabar=, y luego transcribe y recorta solo", async () => {
    const f = api((url, metodo) => {
      if (url.startsWith("/api/brutos?") && metodo === "POST") return json({ bruto: { id: "B9" } }, 201);
      if (url === "/api/transcripciones") return json({ trabajo_id: "T1" }, 202);
      if (url === "/api/brutos/B9/recortar") return json({ trabajo_id: "T2" }, 202);
      if (url.startsWith("/api/trabajos/")) return json({ id: url.split("/").pop(), tipo: "x", estado: "hecho", progreso: 1, resultado: { datos: {} } });
      return null;
    });
    await pintar("/versiones?grabar=G1&tema=Mi%20tema", f);
    await esperar(() => caja.querySelector("[data-edi3-archivo]"), "la zona de subir");
    expect(caja.textContent).toContain(ES("fr016.grabacion_guion", { tema: "Mi tema" }));
    const archivo = new File([new Uint8Array([1, 2, 3])], "mi vídeo.mp4", { type: "video/mp4" });
    const entrada = caja.querySelector<HTMLInputElement>("[data-edi3-archivo]")!;
    Object.defineProperty(entrada, "files", { value: [archivo], configurable: true });
    await act(async () => entrada.dispatchEvent(new Event("change", { bubbles: true })));
    await esperar(() => caja.textContent?.includes(ES("edi3.listo")), "el aviso de listo");
    const subida = llamadas.find((l) => l.url.startsWith("/api/brutos?"))!;
    const q = new URLSearchParams(subida.url.split("?")[1]);
    expect(q.get("nombre")).toBe("mi vídeo.mp4");
    expect(q.get("guion_id")).toBe("G1");
    expect(subida.cuerpo).toBe(archivo);
    const orden = llamadas.filter((l) => l.metodo === "POST").map((l) => l.url.split("?")[0]);
    expect(orden).toEqual(["/api/brutos", "/api/transcripciones", "/api/brutos/B9/recortar"]);
    expect(JSON.parse(String(llamadas.find((l) => l.url === "/api/transcripciones")!.cuerpo))).toEqual({ video: "B9" });
  });

  it("un enlace pide la descarga sin transcribir en el servidor y sigue la cadena con el bruto que deja", async () => {
    const f = api((url, metodo) => {
      if (url === "/api/brutos" && metodo === "POST") return json({ trabajo_id: "TD" }, 202);
      if (url === "/api/trabajos/TD") return json({ id: "TD", tipo: "descargar", estado: "hecho", progreso: 1, resultado: { datos: { bruto_id: "B7" } } });
      if (url === "/api/transcripciones") return json({ trabajo_id: "T1" }, 202);
      if (url === "/api/brutos/B7/recortar") return json({ trabajo_id: "T2" }, 202);
      if (url.startsWith("/api/trabajos/")) return json({ id: "T", tipo: "x", estado: "hecho", progreso: 1, resultado: { datos: {} } });
      return null;
    });
    await pintar("/versiones", f);
    await esperar(() => caja.querySelector("#edi3-enlace"), "el campo del enlace");
    const campo = caja.querySelector<HTMLInputElement>("#edi3-enlace")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "https://ejemplo.com/v.mp4");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => boton(ES("edi3.usar_enlace"))!.click());
    await esperar(() => caja.textContent?.includes(ES("edi3.listo")), "el aviso de listo");
    expect(JSON.parse(String(llamadas.find((l) => l.url === "/api/brutos" && l.metodo === "POST")!.cuerpo))).toEqual({ url: "https://ejemplo.com/v.mp4", transcribir: false });
    expect(llamadas.some((l) => l.url === "/api/brutos/B7/recortar")).toBe(true);
  });
});

describe("Paso 2 · Elige el estilo", () => {
  it("tarjetas con la foto de cada estilo, la primera «Copiar el estilo de un reel» a /estilos, y ?estilo= deja ese elegido", async () => {
    await pintar("/versiones?clip=c2&estilo=S2", api());
    await esperar(() => caja.querySelector("input[type=checkbox][value='S2']"), "las tarjetas");
    expect(pasoActual()).toContain(ES("edi3.paso2"));
    expect(caja.querySelector<HTMLInputElement>("input[value='S2']")!.checked).toBe(true);
    expect(caja.querySelector<HTMLInputElement>("input[value='S1']")!.checked).toBe(false);
    expect(boton(ES("edi3.editar_con", { estilo: "Dos" }))).not.toBeNull();
    const tarjeta = caja.querySelector("input[value='S1']")!.closest("label")!;
    expect(tarjeta.querySelector("img")?.getAttribute("src")).toBe("/api/estilos/S1/poster?gancho=1");
    expect(tarjeta.querySelector(".gui3-sin-foto")?.textContent).toBe("Uno");
    const copiar = caja.querySelector<HTMLAnchorElement>(".edi3-estilos > a")!;
    // Lleva el clip: al volver con «Usarlo en un vídeo» se abre este mismo clip.
    expect(copiar.getAttribute("href")).toBe("/estilos?clip=c2");
    expect(copiar.textContent).toContain(ES("edi3.copiar"));
    // La palabra del cierre va en «Más opciones».
    expect(caja.querySelector("#edi-palabra")!.closest("details")?.querySelector("summary")?.textContent).toBe(ES("edi3.mas_opciones"));
  });
});

describe("Volver de «Copiar el estilo de un reel»", () => {
  it("?estilo=&clip= de un clip ya editado abre el paso 2 con ese estilo elegido (no el resultado)", async () => {
    await pintar("/versiones?estilo=S2&clip=c1", api((url) => (url === "/api/clips/c1/ediciones" ? json(EDICIONES) : null)));
    await esperar(() => caja.querySelector("input[type=checkbox][value='S2']"), "las tarjetas");
    expect(pasoActual()).toContain(ES("edi3.paso2"));
    expect(caja.querySelector<HTMLInputElement>("input[value='S2']")!.checked).toBe(true);
    expect(caja.querySelector<HTMLInputElement>("input[value='S1']")!.checked).toBe(false);
  });
});

describe("Paso 3 · Resultado", () => {
  it("un clip editado: el estudio y debajo Publicar (con el clip), 5 versiones (al título) y sin Sacar el jugo (fuera por decisión del dueño, 22-dic); «Elige el estilo» vuelve al paso 2", async () => {
    await pintar("/versiones?clip=c1", api((url) => (url === "/api/clips/c1/ediciones" ? json(EDICIONES) : null)));
    await esperar(() => pasoActual()?.includes(ES("edi3.paso3")), "el paso 3");
    await esperar(() => caja.querySelector(".edi3-acciones"), "las acciones");
    // Bajo el vídeo, en su columna (maqueta v3): en la misma tarjeta que el reproductor, no bajo todo el estudio.
    expect(caja.querySelector(".edi3-acciones")!.parentElement).toBe(caja.querySelector(".v2-reproductor")!.parentElement);
    const publicar = [...caja.querySelectorAll("a")].find((a) => a.textContent === ES("edi3.publicar"))!;
    expect(publicar.getAttribute("href")).toBe("/publicar?clip=c1");
    await act(async () => boton(ES("edi3.cinco"))!.click());
    expect(document.activeElement?.id).toBe("ver-titulo");
    expect(caja.querySelector(".edi3-acciones")!.textContent).not.toContain(ES("jugo.boton"));
    expect(caja.textContent).not.toContain(ES("jugo.boton"));
    const paso2 = [...caja.querySelectorAll("nav button")].find((b) => b.textContent?.includes(ES("edi3.paso2"))) as HTMLButtonElement;
    await act(async () => paso2.click());
    await esperar(() => caja.querySelector("#edi-titulo"), "los estilos");
    expect(pasoActual()).toContain(ES("edi3.paso2"));
  });
});

describe("Las 5 versiones", () => {
  it("cada versión sin foto enseña su gancho sobre color y, sin gancho, «Versión N» (nunca un hueco)", async () => {
    vi.stubGlobal("fetch", api());
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    const versiones = [
      { id: "v1", numero: 1, formato: "base", limpio: true, gancho: "El truco que nadie cuenta" },
      { id: "v2", numero: 2, formato: "base", limpio: true, gancho: null },
    ];
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(VVersiones, { clipId: "c1", versiones, etiquetaFormato: (f: string) => f }))));
    const respaldos = [...caja.querySelectorAll(".v2-ver .gui3-sin-foto")].map((x) => x.textContent);
    expect(respaldos).toEqual(["El truco que nadie cuenta", ES("b.ver.version", { n: 2 })]);
  });
});
