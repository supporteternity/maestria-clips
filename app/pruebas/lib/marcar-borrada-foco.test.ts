// @vitest-environment jsdom
// Publicar › «Marcar como borrada»: el foco del teclado no se pierde (spec 2026-12-14-marcar-borrada-foco-design.md).
// Antes, al pulsarlo, el botón desaparecía y el foco caía en <body>. Ahora: al abrir la confirmación, a «Cancelar» (la
// opción segura); al cancelar (botón o Escape), de vuelta a «Marcar como borrada» de esa fila; tras confirmar, al estado
// nuevo de la fila («Borrada en Instagram») o, si falla, de vuelta al botón con el aviso a la vista. Front fácil: en la
// tarjeta de la rejilla de recientes (ya no hay tabla y lista).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/publicar", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CPublicar } = await import("@/componentes/CPublicar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ES = (c: Parameters<typeof traducir>[1]) => traducir("es", c);

const BASE = { version_id: "V1", carrusel_id: null, cuenta_social_id: "A1", retirada_en: null, error: null, error_en: null, reintentable: false };
const P1 = { ...BASE, id: "P1", estado: "publicada", tipo: "normal", publicada_en: "2026-11-17T09:52:00Z", creado_en: "2026-11-17T09:50:00Z" };
const P2 = { ...BASE, id: "P2", estado: "publicada", tipo: "normal", publicada_en: "2026-12-01T10:00:00Z", creado_en: "2026-12-01T10:00:00Z" };

let raiz: Root | null = null;
let caja: HTMLDivElement;
const llamadas: { url: string; metodo: string }[] = [];

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
  llamadas.length = 0;
});

/** Pinta Publicar con P1 y P2 publicadas. `borrada`: cómo responde el POST de marcar (ok o fallo 500). */
async function pintar(borrada: "ok" | "fallo" = "ok") {
  let marcada = false;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? "GET";
      llamadas.push({ url, metodo });
      if (url === "/api/cuentas") return json({ cuentas: [{ id: "A1", usuario: "estudiodemo", estado: "activa", zernio_cuenta_id: "z1" }] });
      if (url === "/api/publicaciones") return json({ publicaciones: [marcada ? { ...P1, retirada_en: "2026-12-14T10:00:00Z" } : P1, P2] });
      if (url === "/api/clips") return json({ clips: [] });
      if (url === "/api/publicaciones/P1/borrada" && metodo === "POST") {
        if (borrada === "fallo") return json({ error: { codigo: "interno", mensaje: "No se pudo marcar." } }, 500);
        marcada = true;
        return json({ publicacion: { ...P1, retirada_en: "2026-12-14T10:00:00Z" } });
      }
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CPublicar))));
  await esperar(() => !!caja.querySelector("ul.pub3-recientes > li"), "no llegaron los recientes");
}

async function esperar(cond: () => boolean, porque: string) {
  for (let i = 0; i < 100 && !cond(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  expect(cond(), porque).toBe(true);
}

type Vista = "tarjeta";
/** La tarjeta de P1 (la primera) en la rejilla de recientes. */
const fila = (_vista: Vista) => caja.querySelector("ul.pub3-recientes > li")! as HTMLElement;
const boton = (raizSel: Element, texto: string) => [...raizSel.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) as HTMLButtonElement | undefined;
const marcar = (vista: Vista) => boton(fila(vista), ES("c.pub_marcar_borrada"));
const activo = () => document.activeElement as HTMLElement | null;

/** Como con el teclado: el foco está en «Marcar como borrada» y se pulsa. */
async function abrir(vista: Vista) {
  const b = marcar(vista)!;
  b.focus();
  await act(async () => b.click());
}

describe.each<Vista>(["tarjeta"])("«Marcar como borrada» · foco del teclado (%s)", (vista) => {
  it("al abrir la confirmación, el foco va a «Cancelar» de esa fila (nunca a «Sí, marcar» ni a body)", async () => {
    await pintar();
    await abrir(vista);
    const grupo = fila(vista).querySelector("[role=group]")!;
    expect(grupo).not.toBeNull();
    expect(activo()).toBe(boton(grupo, ES("c.pub_marcar_borrada_no")));
    expect(llamadas.filter((l) => l.metodo !== "GET")).toEqual([]);
  });

  it("al pulsar «Cancelar», el foco vuelve a «Marcar como borrada» de esa misma fila", async () => {
    await pintar();
    await abrir(vista);
    await act(async () => boton(fila(vista), ES("c.pub_marcar_borrada_no"))!.click());
    expect(fila(vista).querySelector("[role=group]")).toBeNull();
    expect(activo()).toBe(marcar(vista));
    expect(activo()?.getAttribute("aria-label")).toMatch(/^Marcar como borrada \(@estudiodemo, 17\//);
  });

  it("con Escape dentro de la confirmación se cancela igual y el foco vuelve al botón", async () => {
    await pintar();
    await abrir(vista);
    await act(async () => {
      activo()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(fila(vista).querySelector("[role=group]")).toBeNull();
    expect(activo()).toBe(marcar(vista));
    expect(llamadas.filter((l) => l.metodo !== "GET")).toEqual([]);
  });

  it("tras confirmar, el foco va al estado nuevo de la fila («Borrada en Instagram»), sin pasar por el esqueleto", async () => {
    await pintar("ok");
    await abrir(vista);
    await act(async () => boton(fila(vista), ES("c.pub_marcar_borrada_si"))!.click());
    await esperar(() => activo() !== document.body && activo()?.textContent === ES("c.pub_estado_retirada"), "el foco no llegó al estado nuevo");
    expect(fila(vista).contains(activo())).toBe(true);
    expect(llamadas.filter((l) => l.metodo === "POST").map((l) => l.url)).toEqual(["/api/publicaciones/P1/borrada"]);
  });

  it("si falla, el aviso sale y el foco vuelve a «Marcar como borrada» de esa fila (para reintentar)", async () => {
    await pintar("fallo");
    await abrir(vista);
    await act(async () => boton(fila(vista), ES("c.pub_marcar_borrada_si"))!.click());
    await esperar(() => !!caja.querySelector("[role=alert]") && !!marcar(vista), "no salió el aviso");
    await esperar(() => activo() === marcar(vista), "el foco no volvió al botón");
  });
});
