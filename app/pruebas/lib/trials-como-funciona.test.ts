// @vitest-environment jsdom
// Auditoría front fácil (2c): «Cómo funciona» se abría debajo de la lista, fuera de la vista en móvil. Ahora es una
// ventana (la VentanaF2 de la app), como `ventana(...)` de la maqueta v3; y «Ganadores» vacío lleva a «Subidos».
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir, type ClaveTexto } from "@/i18n/textos";

vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});
const DATOS = { activos: [], ganadores: [], pendientes: [], por_subir: [], puede_pasar_feed: true, umbral_pegando: 10_000 };
vi.mock("@/componentes/useCarga", () => ({
  useCarga: () => ({ carga: { cargando: false, datos: DATOS }, recargar: () => undefined, refrescar: () => undefined }),
}));
const { default: PaginaTrials } = await import("@/app/trials/page");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;
afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja.remove();
});

async function montar() {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(PaginaTrials)));
}
const boton = (texto: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement;

describe("Trial Reels: «Cómo funciona» a la vista", () => {
  it("abre una ventana con las reglas y se cierra con su botón", async () => {
    await montar();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => boton("Cómo funciona").click());
    const ventana = document.querySelector('[role="dialog"]')!;
    expect(ventana).not.toBeNull();
    expect(ventana.closest(".capa")).not.toBeNull();
    expect(ventana.querySelector("h2")!.textContent).toContain(traducir("es", "v2.f4b.reglas_titulo"));
    for (const t of ["Mismo vídeo", "4 días", "Top 20 %"]) expect(ventana.textContent).toContain(t);
    await act(async () => (ventana.querySelector(`button[aria-label="${traducir("es", "v2.f2.cerrar")}"]`) as HTMLButtonElement).click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("«Ganadores» vacío: «Ver los subidos» cambia a esa pestaña", async () => {
    await montar();
    await act(async () => boton("Ganadores · 0").click());
    await act(async () => boton("Ver los subidos").click());
    expect(boton("Subidos · 0").getAttribute("aria-pressed")).toBe("true");
  });
});
