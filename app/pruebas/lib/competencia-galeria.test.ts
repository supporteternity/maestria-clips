// @vitest-environment jsdom
// Diseño 2026-12-18 §1.5 (T9): galería «Lo más viral» y su tarjeta 9:16.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CGaleria, type VideoGaleria } from "@/componentes/CGaleria";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

let raiz: Root;
let caja: HTMLDivElement;
beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  raiz.unmount();
  caja.remove();
});

const video = (id: string, veces: number | null, extra: Partial<VideoGaleria> = {}): VideoGaleria => ({
  id,
  cuenta_competencia_id: "c1",
  red: "instagram",
  usuario: "rival",
  vistas: 120000,
  veces_sobre_media: veces,
  duracion_s: 32,
  fotograma_url: `/api/videos-competencia/${id}/fotograma`,
  fotograma_origen: "video",
  estilo_id: null,
  ...extra,
});

function pintar(videos: VideoGaleria[] | null, alAbrir = vi.fn()) {
  flushSync(() => raiz.render(createElement(ProveedorIdioma, null, createElement(CGaleria, { videos, alAbrir }))));
  return alAbrir;
}
const tarjetas = () => [...caja.querySelectorAll<HTMLButtonElement>("[data-reel]")];
const ids = () => tarjetas().map((b) => b.dataset.reel);
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(texto));
const pulsar = (b: HTMLElement | undefined) => flushSync(() => b!.click());

describe("CGaleria", () => {
  it("ordena por veces sobre la media, de más a menos", () => {
    pintar([video("a", 2), video("b", 5), video("c", 1.6)]);
    expect(ids()).toEqual(["b", "a", "c"]);
  });

  it("por defecto oculta los ≤ 1 y sin dato; «Ver todos (N)» los enseña y vuelve", () => {
    pintar([video("a", 2), video("b", 1), video("c", null), video("d", 0.4)]);
    expect(ids()).toEqual(["a"]);
    const todos = boton("Ver todos (4)")!;
    expect(todos.getAttribute("aria-pressed")).toBe("false");
    pulsar(todos);
    expect(ids()).toEqual(["a", "b", "d", "c"]);
    const solo = boton("Ver solo los que superan la media")!;
    expect(solo.getAttribute("aria-pressed")).toBe("true");
    pulsar(solo);
    expect(ids()).toEqual(["a"]);
  });

  it("etiquetas Viral, Bueno y Normal en español", () => {
    pintar([video("a", 4), video("b", 1.5), video("c", 0.5)]);
    pulsar(boton("Ver todos"));
    const t = tarjetas().map((b) => b.textContent);
    expect(t[0]).toContain("Viral");
    expect(t[1]).toContain("Bueno");
    expect(t[2]).toContain("Normal");
    expect(caja.querySelector(".chip.morado")?.textContent).toBe("Viral");
    expect(caja.querySelector(".chip.ok")?.textContent).toBe("Bueno");
  });

  it("etiquetas en inglés: Viral, Good, Normal", async () => {
    localStorage.setItem("mclips_idioma", "en");
    pintar([video("a", 4), video("b", 2), video("c", 1)]);
    // El idioma guardado entra en un efecto y repinta cuando React quiera: con el Mac cargado, un tic no basta.
    await vi.waitFor(() => expect(boton("See all (3)")).toBeDefined());
    pulsar(boton("See all (3)"));
    const t = tarjetas().map((b) => b.textContent);
    expect(t[0]).toContain("Viral");
    expect(t[1]).toContain("Good");
    expect(t[2]).toContain("Normal");
  });

  it("la tarjeta dice veces en corto y vistas en corto; la duración queda para la ficha", () => {
    pintar([video("a", 4)]);
    const t = tarjetas()[0].textContent?.replace(/\s/g, " "); // Intl separa «120 mil» con espacio duro
    expect(t).toContain("4× su media");
    expect(t).toContain("120 mil vistas");
    expect(t).not.toContain("0:32");
  });

  it("foto con loading lazy y alt con el usuario", () => {
    pintar([video("a", 4)]);
    const img = caja.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/api/videos-competencia/a/fotograma");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("alt")).toBe("Gancho del reel de @rival");
  });

  it("sin fotograma_url pinta la reserva con la marca de red y el usuario", () => {
    pintar([video("a", 4, { fotograma_url: null, fotograma_origen: null, red: "tiktok", usuario: "tito" })]);
    expect(caja.querySelector("img")).toBeNull();
    const t = tarjetas()[0];
    expect(t.querySelector(".red.tt")).not.toBeNull();
    expect(t.textContent).toContain("@tito");
  });

  it("origen imagen enseña «Portada» y un estilo clonado «Edición clonada»", () => {
    pintar([video("a", 4, { fotograma_origen: "imagen" }), video("b", 3, { estilo_id: "e1" })]);
    const [a, b] = tarjetas();
    expect(a.textContent).toContain("Portada");
    expect(a.textContent).not.toContain("Edición clonada");
    expect(b.textContent).toContain("Edición clonada");
    expect(b.textContent).not.toContain("Portada");
  });

  it("tocar la tarjeta llama a alAbrir con su id", () => {
    const alAbrir = pintar([video("a", 4)]);
    pulsar(tarjetas()[0]);
    expect(alAbrir).toHaveBeenCalledWith("a");
  });

  it("filtra por cuenta con chips (aria-pressed); «Todas» por defecto", () => {
    pintar([video("a", 4), video("b", 3, { cuenta_competencia_id: "c2", usuario: "otra", red: "tiktok" })]);
    const todas = boton("Todas")!;
    expect(todas.getAttribute("aria-pressed")).toBe("true");
    const otra = boton("@otra")!;
    expect(otra.querySelector(".red.tt")).not.toBeNull();
    pulsar(otra);
    expect(ids()).toEqual(["b"]);
    expect(boton("@otra")!.getAttribute("aria-pressed")).toBe("true");
    expect(boton("Todas")!.getAttribute("aria-pressed")).toBe("false");
    pulsar(boton("Todas"));
    expect(ids()).toEqual(["a", "b"]);
  });

  it("cargando: esqueleto con role=status; vacío: «Busca sus virales para verlos aquí»", () => {
    pintar(null);
    expect(caja.querySelector('[role="status"]')).not.toBeNull();
    expect(tarjetas()).toHaveLength(0);
    pintar([]);
    expect(caja.textContent).toContain("Busca sus virales para verlos aquí");
  });

  it("vacío con botón: lleva al botón de buscar de la primera cuenta (sin pulsarlo: buscar gasta créditos)", () => {
    const cuentas = document.createElement("div");
    cuentas.innerHTML = '<button type="button" class="vigilada anadir">+ Añadir cuenta</button><button type="button" data-buscar="c0" disabled>x</button><button type="button" data-buscar="c1">y</button>';
    const buscar = cuentas.querySelector<HTMLButtonElement>('[data-buscar="c1"]')!;
    const pulsado = vi.fn();
    buscar.addEventListener("click", pulsado);
    document.body.prepend(cuentas);
    try {
      pintar([]);
      const b = caja.querySelector(".vacio button") as HTMLButtonElement;
      expect(b.textContent).toBe("Buscar sus virales");
      pulsar(b);
      expect(document.activeElement).toBe(buscar);
      expect(pulsado).not.toHaveBeenCalled();
      // Sin cuentas que buscar, al botón de añadir una.
      buscar.remove();
      pulsar(b);
      expect(document.activeElement).toBe(cuentas.querySelector(".vigilada.anadir"));
    } finally {
      cuentas.remove();
    }
  });

  it("la rejilla va por @container con 2 columnas de base", () => {
    pintar([video("a", 4)]);
    expect(caja.querySelector(".\\@container")).not.toBeNull();
    expect(caja.querySelector(".grid-cols-2")).not.toBeNull();
  });

  // Front fácil (plan 2026-12-20 §2b): rejilla densa, 2 → 4 → 6 → 8 por fila según el ancho de su caja.
  it("rejilla densa: 2, 4, 6 y hasta 8 vídeos por fila", () => {
    pintar([video("a", 4)]);
    const rejilla = caja.querySelector(".grid-cols-2")!.className.split(" ");
    for (const c of ["@md:grid-cols-4", "@2xl:grid-cols-6", "@4xl:grid-cols-8"]) expect(rejilla).toContain(c);
  });

  it("cada vídeo enseña la foto de su gancho", () => {
    pintar([video("a", 4), video("b", 3)]);
    for (const t of tarjetas()) expect(t.querySelector("img")?.getAttribute("src")).toMatch(/\/fotograma$/);
  });
});

describe("CGaleria · B4 puntuación de outlier", () => {
  const f = (d: number) => `2026-01-${String(d).padStart(2, "0")}T12:00:00Z`;
  it("enseña «N/100» al lado de las veces, frente a los anteriores de la misma cuenta; sin base, nada", () => {
    const base = [1, 2, 3, 4, 5].map((d) => video(`b${d}`, 2, { vistas: 100, publicado_en: f(d) }));
    pintar([...base, video("x", 2, { vistas: 200, publicado_en: f(10) }), video("otra", 2, { cuenta_competencia_id: "c2", publicado_en: f(10) })]);
    const de = (id: string) => tarjetas().find((b) => b.dataset.reel === id)!;
    expect(de("x").textContent).toContain("75/100");
    expect(de("x").querySelector("[data-outlier]")?.getAttribute("title")).toMatch(/mediana/);
    expect(de("otra").querySelector("[data-outlier]")).toBeNull();
    expect(de("b1").querySelector("[data-outlier]")).toBeNull();
  });
});
