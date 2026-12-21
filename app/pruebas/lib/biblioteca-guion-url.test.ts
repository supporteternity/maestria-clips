// @vitest-environment jsdom
// Front fácil · Fase 3: «Mis guiones» en /guiones son tarjetas con la foto del gancho del vídeo de origen (o fondo de
// color con el tema si no la hay o si falla: nunca un hueco). `/guiones?guion=<id>` (T10, «Hacer guion» de Competencia;
// `/videos?guion=` redirige aquí) abre ese guion en el paso 3. Un id que no está deja la pantalla en el paso 1.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { GGuiones } from "@/componentes/GGuiones";
import { traducir } from "@/i18n/textos";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => "/guiones" }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } });
const E = (id: string, video: string | null) => ({ id, video_competencia_id: video, nombre: `Estructura ${id}`, pasos: [], creado_en: "2026-12-01T00:00:00Z" });
const G = (id: string, estructura_id: string | null, texto: string) => ({ id, estructura_id, tema: `Tema ${id}`, texto, version: 1, creado_en: "2026-12-01T00:00:00Z" });
const FOTO = "/api/videos-competencia/V1/fotograma";
const VIDEO = { id: "V1", cuenta_competencia_id: "C1", url: "https://www.instagram.com/reel/ABC/", red: "instagram", usuario: "rival", vistas: 10, veces_sobre_media: 2, duracion_s: 20, transcripcion: null, fotograma_url: FOTO, fotograma_origen: "video", estilo_id: null };
const t = (c: string, v?: Record<string, string>) => traducir("es", c as never, v);

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 150; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const tarjeta = (id: string) => caja.querySelector<HTMLButtonElement>(`button[aria-label="${t("gui3.abrir", { tema: `Tema ${id}` })}"]`);
const texto = () => (caja.querySelector("#gui3-texto") as HTMLTextAreaElement | null)?.value;

async function pintar(url: string) {
  history.replaceState(null, "", url);
  vi.stubGlobal("fetch", vi.fn(async (ruta: string) => {
    if (ruta === "/api/estructuras") return json({ estructuras: [E("S1", null), E("S2", "V1")] });
    if (ruta === "/api/guiones") return json({ guiones: [G("G1", "S1", "Texto del primero"), G("G2", "S2", "Texto del segundo")] });
    if (ruta === "/api/videos-competencia") return json({ videos: [VIDEO] });
    if (ruta === "/api/brutos") return json({ brutos: [{ id: "B1", guion_id: "G2" }] });
    return json({});
  }));
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(GGuiones))));
  await esperar(() => tarjeta("G1") && tarjeta("G2")?.querySelector("img"), "Mis guiones con sus fotos");
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  Element.prototype.scrollIntoView = vi.fn();
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

describe("Guiones · Mis guiones con la foto del gancho", () => {
  it("cada tarjeta enseña la foto de su vídeo de origen o, sin ella, el tema sobre el fondo de color; y si está grabado", async () => {
    await pintar("/guiones");
    expect(tarjeta("G2")!.querySelector(`.v2-marco img[src="${FOTO}"]`)).not.toBeNull();
    expect(tarjeta("G2")!.textContent).toContain(t("gui3.grabado"));
    expect(tarjeta("G1")!.querySelector("img")).toBeNull();
    expect(tarjeta("G1")!.querySelector(".gui3-sin-foto")?.textContent).toBe("Tema G1");
    expect(tarjeta("G1")!.textContent).toContain(t("gui3.sin_grabar"));
  });

  it("si la foto falla al cargar, sale el fondo con el tema (nunca un hueco)", async () => {
    await pintar("/guiones");
    await act(async () => tarjeta("G2")!.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(tarjeta("G2")!.querySelector("img")).toBeNull();
    expect(tarjeta("G2")!.querySelector(".gui3-sin-foto")?.textContent).toBe("Tema G2");
  });

  it("tocar una tarjeta abre el guion en el paso 3 con el vídeo original al lado", async () => {
    await pintar("/guiones");
    await act(async () => tarjeta("G2")!.click());
    expect(texto()).toBe("Texto del segundo");
    expect(caja.querySelector('[aria-current="step"]')?.textContent).toContain(t("gui3.paso3"));
    expect(caja.querySelectorAll(`img[src="${FOTO}"]`).length).toBeGreaterThan(1);
    expect(caja.querySelector(`a[href="${VIDEO.url}"]`)).not.toBeNull();
    expect(tarjeta("G2")!.getAttribute("aria-pressed")).toBe("true");
  });
});

describe("Guiones con ?guion=", () => {
  it("abre ese guion en el paso 3", async () => {
    await pintar("/guiones?guion=G2");
    await esperar(() => texto() === "Texto del segundo", "texto del guion");
  });

  it("con un id que no está, se queda en el paso 1 y nada abierto", async () => {
    await pintar("/guiones?guion=NO");
    expect(texto()).toBeUndefined();
    expect(caja.querySelector('[aria-current="step"]')?.textContent).toContain(t("gui3.paso1"));
  });
});
