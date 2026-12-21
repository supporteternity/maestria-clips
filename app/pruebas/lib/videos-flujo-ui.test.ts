// @vitest-environment jsdom
// Mejoras 19-dic (flujo de vídeo) en la tarjeta del bruto: «Transcribir» solo si falta (si no, «Volver a transcribir» con
// confirmación); transcrito, «Vídeo completo» y «En clips» (el completo, desactivado con más de 90 s); «Borrar vídeo
// original» con confirmación manda DELETE /api/brutos/:id y la lista se vuelve a leer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVideos } from "@/componentes/BVideos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const base = { origen: "archivo", url: null, creado_en: "2026-12-12T10:00:00Z", guion_id: null, guion_tema: null };
const SIN = { ...base, id: "B1", nombre: "sin.mp4", duracion_s: 40, transcripcion_ruta: null };
const CORTO = { ...base, id: "B2", nombre: "corto.mp4", duracion_s: 40, transcripcion_ruta: "brutos/B2/transcripcion.json" };
const LARGO = { ...base, id: "B3", nombre: "largo.mp4", duracion_s: 300, transcripcion_ruta: "brutos/B3/transcripcion.json" };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ES = (c: Parameters<typeof traducir>[1]) => traducir("es", c);

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; metodo: string; cuerpo: unknown }[];
let brutos: unknown[];
/** Si está, los POST esperan a que se llame (para ver el botón mientras se pide). */
let soltarPost: Promise<void> | null = null;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const fila = (id: string) => caja.querySelector(`#bruto-${id}`)!;
const boton = (texto: string, dentro: ParentNode) => [...dentro.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

beforeEach(async () => {
  localStorage.setItem("mclips_idioma", "es");
  pedidos = [];
  brutos = [SIN, CORTO, LARGO];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? "GET";
      if (metodo !== "GET") pedidos.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
      if (url === "/api/brutos/B2" && metodo === "DELETE") {
        brutos = brutos.filter((b) => (b as { id: string }).id !== "B2");
        return json({ borrado: "B2" });
      }
      if (url === "/api/brutos") return json({ brutos });
      if (url === "/api/brutos/B2/clips") return json({ clips: [{ id: "K1", inicio_s: 0, fin_s: 20, puntuacion: 0.5 }] });
      if (metodo === "POST") {
        if (soltarPost) await soltarPost;
        return json({ trabajo_id: "T1" }, 202);
      }
      if (url === "/api/trabajos/T1") return json({ id: "T1", tipo: "recortar", estado: "en_cola", progreso: 0, paso: null, resultado: null });
      if (url === "/api/videos-competencia") return json({ videos: [] });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVideos))));
  await esperar(() => caja.querySelector("#bruto-B3"), "los brutos");
});

afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  soltarPost = null;
});

describe("tarjeta del bruto (mejoras 19-dic)", () => {
  it("front fácil: cada bruto lleva su foto (póster) y cada clip la suya; si falla, su nombre o su tramo sobre color", async () => {
    expect(fila("B2").querySelector("img")?.getAttribute("src")).toBe("/api/brutos/B2/poster");
    expect(fila("B2").querySelector(".gui3-sin-foto")?.textContent).toBe("corto.mp4");
    await act(async () => boton(ES("b.vid.ver_clips"), fila("B2"))!.click());
    await esperar(() => fila("B2").querySelector(":scope ul li img"), "el clip");
    expect(fila("B2").querySelector(":scope ul li img")!.getAttribute("src")).toBe("/api/clips/K1/poster");
    expect(fila("B2").querySelector(":scope ul li .gui3-sin-foto")?.textContent).toBe("0:00–0:20");
  });

  it("sin transcribir: solo «Transcribir»; transcrito: «Vídeo completo», «En clips» y «Volver a transcribir»", () => {
    expect(boton(ES("b.vid.transcribir"), fila("B1"))).not.toBeNull();
    expect(boton(ES("b.vid.completo"), fila("B1"))).toBeNull();
    expect(boton(ES("b.vid.transcribir"), fila("B2"))).toBeNull();
    expect(boton(ES("b.vid.completo"), fila("B2"))!.disabled).toBe(false);
    expect(boton(ES("b.vid.recortar"), fila("B2"))).not.toBeNull();
    expect(boton(ES("b.vid.retranscribir"), fila("B2"))).not.toBeNull();
    // Más de 90 s: el completo no se puede y se dice por qué.
    expect(boton(ES("b.vid.completo"), fila("B3"))!.disabled).toBe(true);
    expect(fila("B3").textContent).toContain(ES("b.vid.completo_largo"));
  });

  it("«Vídeo completo» pide el recorte { completo: true }; «Volver a transcribir» pregunta antes", async () => {
    await act(async () => boton(ES("b.vid.completo"), fila("B2"))!.click());
    await esperar(() => pedidos.length === 1, "el recorte completo");
    expect(pedidos[0]).toMatchObject({ url: "/api/brutos/B2/recortar", cuerpo: { completo: true } });
    await act(async () => boton(ES("b.vid.retranscribir"), fila("B2"))!.click());
    expect(pedidos).toHaveLength(1);
    await act(async () => boton(ES("b.vid.retranscribir_si"), fila("B2"))!.click());
    await esperar(() => pedidos.length === 2, "la transcripción");
    expect(pedidos[1]).toMatchObject({ url: "/api/transcripciones", cuerpo: { video: "B2" } });
  });

  it("«Borrar vídeo original» pide confirmar; «Sí» manda DELETE y el bruto sale de la lista", async () => {
    await act(async () => boton(ES("b.vid.borrar"), fila("B2"))!.click());
    expect(fila("B2").textContent).toContain(ES("b.vid.borrar_pregunta"));
    expect(pedidos).toHaveLength(0);
    await act(async () => boton(ES("b.vid.borrar_si"), fila("B2"))!.click());
    await esperar(() => !caja.querySelector("#bruto-B2"), "el bruto fuera de la lista");
    expect(pedidos[0]).toMatchObject({ url: "/api/brutos/B2", metodo: "DELETE" });
  });

  it("auditoría 20-dic §6.5: mientras se pide, «Transcribir», «Vídeo completo» y «En clips» se desactivan (un doble clic no manda dos POST)", async () => {
    let soltar = () => {};
    soltarPost = new Promise<void>((r) => (soltar = r));
    await act(async () => boton(ES("b.vid.transcribir"), fila("B1"))!.click());
    expect(boton(ES("b.vid.transcribir"), fila("B1"))!.disabled).toBe(true);
    await act(async () => boton(ES("b.vid.transcribir"), fila("B1"))!.click());
    await act(async () => boton(ES("b.vid.completo"), fila("B2"))!.click());
    expect(boton(ES("b.vid.completo"), fila("B2"))!.disabled).toBe(true);
    expect(boton(ES("b.vid.recortar"), fila("B2"))!.disabled).toBe(true);
    await act(async () => boton(ES("b.vid.recortar"), fila("B2"))!.click());
    expect(pedidos).toHaveLength(2);
    await act(async () => soltar());
    await esperar(() => !boton(ES("b.vid.transcribir"), fila("B1"))!.disabled, "el botón de nuevo activo");
    expect(boton(ES("b.vid.recortar"), fila("B2"))!.disabled).toBe(false);
  });
});
