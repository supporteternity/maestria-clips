// @vitest-environment jsdom
// T14 (pasada visual, 19-dic): en Vídeos, la fila de un reel de la competencia lleva la marca de SU red (TT para TikTok,
// no IG para todos), y el texto de la sección dice lo que hace «Transcribir» desde T16 (pide el texto, no baja el reel).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVideos } from "@/componentes/BVideos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const VIDEOS = [
  { id: "V1", url: "https://www.tiktok.com/@rival/video/1", red: "tiktok", vistas: 10, duracion_s: 20, transcripcion: null },
  { id: "V2", url: "https://www.instagram.com/reel/ABC/", red: "instagram", vistas: 10, duracion_s: 20, transcripcion: null },
];

let raiz: Root;
let caja: HTMLDivElement;
const fila = (url: string) => [...caja.querySelectorAll("li")].find((li) => li.querySelector(`a[href="${url}"]`)) ?? null;

afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Vídeos · reels de la competencia (T14)", () => {
  it("cada fila lleva la marca de su red", async () => {
    localStorage.setItem("mclips_idioma", "es");
    vi.stubGlobal("fetch", vi.fn(async (u: RequestInfo | URL) => {
      const url = String(u);
      if (url === "/api/videos-competencia") return json({ videos: VIDEOS });
      if (url === "/api/brutos") return json({ brutos: [] });
      if (url.startsWith("/api/estructuras") || url.startsWith("/api/guiones")) return json({ estructuras: [], guiones: [] });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }));
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVideos))));
    for (let i = 0; i < 150 && !fila(VIDEOS[1].url); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    expect(fila(VIDEOS[0].url)?.querySelector(".red")?.textContent).toBe("TT");
    expect(fila(VIDEOS[0].url)?.querySelector(".red.tt")).not.toBeNull();
    expect(fila(VIDEOS[1].url)?.querySelector(".red.ig")?.textContent).toBe("IG");
  });

  it("el texto de la sección no dice que «Transcribir» baja el reel", () => {
    expect(traducir("es", "b.vid.comp_sub")).not.toMatch(/baja|este equipo/);
    expect(traducir("en", "b.vid.comp_sub")).not.toMatch(/download|this computer/);
  });
});
