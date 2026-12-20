// @vitest-environment jsdom
// H8 (auditoría, FR-045 · regla 22): «Sin conexión… pulsa Reintentar» tiene que traer el botón Reintentar, como en el resto de
// pantallas (useFalloRed + BotonReintentar). Publicar, «Otro gancho/Acortar/Reforzar CTA» y «Escribir descripciones».
// Reintentar repite la acción una sola vez y solo al pulsarlo; en Publicar, nunca publica: pide otra vista previa.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("clip=C1&version=V1");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/publicar", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CPublicar } = await import("@/componentes/CPublicar");
const { PRehacerGuion } = await import("@/componentes/PRehacerGuion");
const { PDescripciones } = await import("@/componentes/PDescripciones");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const SIN_RED = () => json({ error: { codigo: "sin_conexion", mensaje: "Sin conexión a internet. Revisa la conexión y pulsa Reintentar." } }, 503);
const ES = (c: Parameters<typeof traducir>[1]) => traducir("es", c);

let raiz: Root | null = null;
let caja: HTMLDivElement;
type Llamada = { url: string; metodo: string; cuerpo: unknown };
let llamadas: Llamada[] = [];

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
  llamadas = [];
});

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}\n${caja.innerHTML}`);
}

async function pintar(elemento: ReturnType<typeof createElement>, responder: (l: Llamada) => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const l = { url: String(entrada), metodo: init?.method ?? "GET", cuerpo: init?.body ? JSON.parse(String(init.body)) : null };
      llamadas.push(l);
      return responder(l);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, elemento)));
}

const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const pulsar = async (b: HTMLElement | null) => {
  expect(b).not.toBeNull();
  await act(async () => b!.click());
};
function elegir(sel: HTMLSelectElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(sel, valor);
  sel.dispatchEvent(new Event("change", { bubbles: true }));
}
const posts = (ruta: string) => llamadas.filter((l) => l.metodo === "POST" && l.url === ruta);

describe("Publicar sin conexión (H8)", () => {
  const VISTA = { token_confirmacion: "tok", que_pasara: "Se publicará un Trial Reel.", coste_creditos: 0, avisos: [], caduca_en: "2099-01-01T00:00:00Z" };

  function api(vistaPrevia: () => Response, publicar: () => Response) {
    return (l: Llamada) => {
      if (l.url === "/api/cuentas") return json({ cuentas: [{ id: "A1", usuario: "marca", estado: "activa", zernio_cuenta_id: "z1" }] });
      if (l.url === "/api/publicaciones" && l.metodo === "GET") return json({ publicaciones: [] });
      if (l.url === "/api/publicaciones" && l.metodo === "POST") return publicar();
      if (l.url === "/api/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 10, puntuacion: 0.9 }] });
      if (l.url === "/api/clips/C1/versiones") return json({ versiones: [{ id: "V1", formato: "base", limpio: true }] });
      if (l.url === "/api/publicaciones/vista-previa") return vistaPrevia();
      return json({ error: { codigo: "no_encontrado", mensaje: l.url } }, 404);
    };
  }

  async function prepararFormulario() {
    await esperar(() => caja.querySelector("select") && caja.querySelectorAll("option[value=V1]").length > 0, "el formulario con la versión");
    await act(async () => elegir(caja.querySelector("select")!, "A1"));
  }

  it("si la vista previa falla sin red, sale Reintentar y al pulsarlo se pide otra vez (una sola)", async () => {
    let n = 0;
    await pintar(createElement(CPublicar), api(() => (++n === 1 ? SIN_RED() : json(VISTA)), () => json({})));
    await prepararFormulario();
    await pulsar(boton(ES("c.pub_publicar_ahora")));
    await esperar(() => boton(ES("app.reintentar")), "Reintentar");
    expect(caja.querySelector("[role=alert]")?.textContent).toContain(ES("app.sin_conexion"));
    expect(posts("/api/publicaciones/vista-previa")).toHaveLength(1);
    await pulsar(boton(ES("app.reintentar")));
    await esperar(() => boton(ES("c.pub_confirmar")), "la vista previa");
    expect(posts("/api/publicaciones/vista-previa")).toHaveLength(2);
    expect(boton(ES("app.reintentar"))).toBeNull();
    expect(posts("/api/publicaciones")).toHaveLength(0);
  });

  it("si confirmar falla sin red, Reintentar pide otra vista previa y nunca publica solo", async () => {
    await pintar(createElement(CPublicar), api(() => json(VISTA), SIN_RED));
    await prepararFormulario();
    await pulsar(boton(ES("c.pub_publicar_ahora")));
    await esperar(() => boton(ES("c.pub_confirmar")), "la vista previa");
    await pulsar(boton(ES("c.pub_confirmar")));
    await esperar(() => boton(ES("app.reintentar")), "Reintentar");
    expect(posts("/api/publicaciones")).toHaveLength(1);
    await pulsar(boton(ES("app.reintentar")));
    await esperar(() => boton(ES("c.pub_confirmar")), "otra vista previa");
    expect(posts("/api/publicaciones/vista-previa")).toHaveLength(2);
    expect(posts("/api/publicaciones")).toHaveLength(1);
  });

  it("un fallo que no es de red no ofrece Reintentar", async () => {
    await pintar(createElement(CPublicar), api(() => json({ error: { codigo: "datos_invalidos", mensaje: "Elige una versión." } }, 400), () => json({})));
    await prepararFormulario();
    await pulsar(boton(ES("c.pub_publicar_ahora")));
    await esperar(() => caja.querySelector("[role=alert]")?.textContent?.includes("Elige una versión."), "el fallo");
    expect(boton(ES("app.reintentar"))).toBeNull();
  });
});

describe("Publicar · reintento de una fallida sin conexión (revisión de H8)", () => {
  it("si confirmar el reintento falla mientras la lista de recientes se recarga, Reintentar repite el reintento (reintentar_id), no una vista nueva del formulario", async () => {
    const VISTA = { token_confirmacion: "tok", que_pasara: "Se reintentará.", coste_creditos: 0, avisos: [], caduca_en: "2099-01-01T00:00:00Z" };
    const P1 = { id: "P1", estado: "fallida", tipo: "trial", version_id: "V1", cuenta_social_id: "A1", publicada_en: null, creado_en: "2026-12-11T10:00:00Z", error: "Falló.", reintentable: true };
    let lecturas = 0;
    let vistas = 0;
    Element.prototype.scrollIntoView = () => undefined; // jsdom no lo trae
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    await pintar(createElement(CPublicar), (l) => {
      if (l.url === "/api/cuentas") return json({ cuentas: [{ id: "A1", usuario: "marca", estado: "activa", zernio_cuenta_id: "z1" }] });
      // La primera lectura trae la fallida; las siguientes no terminan nunca (la lista queda «cargando»).
      if (l.url === "/api/publicaciones" && l.metodo === "GET") return ++lecturas === 1 ? json({ publicaciones: [P1] }) : (new Promise<Response>(() => undefined) as unknown as Response);
      if (l.url === "/api/publicaciones" && l.metodo === "POST") return SIN_RED();
      if (l.url === "/api/publicaciones/vista-previa") return ++vistas === 1 ? SIN_RED() : json(VISTA);
      if (l.url === "/api/clips") return json({ clips: [] });
      return json({ error: { codigo: "no_encontrado", mensaje: l.url } }, 404);
    });
    const deLaFila = () => caja.querySelector<HTMLButtonElement>("table button");
    const delAviso = () => caja.querySelector<HTMLButtonElement>("[role=alert] button");
    await esperar(() => deLaFila(), "la fila con Reintentar");
    await pulsar(deLaFila());
    await esperar(() => delAviso(), "Reintentar del aviso (vista del reintento sin red)");
    await pulsar(delAviso());
    await esperar(() => boton(ES("c.pub_confirmar")), "la vista del reintento");
    await pulsar(boton(ES("c.pub_confirmar")));
    await esperar(() => delAviso(), "Reintentar del aviso (confirmar sin red)");
    await pulsar(delAviso());
    await esperar(() => posts("/api/publicaciones/vista-previa").length === 3, "otra vista previa");
    expect(posts("/api/publicaciones/vista-previa").map((l) => l.cuerpo)).toEqual([{ reintentar_id: "P1" }, { reintentar_id: "P1" }, { reintentar_id: "P1" }]);
    expect(posts("/api/publicaciones")).toHaveLength(1);
  });
});

describe("Rehacer guion sin conexión (H8)", () => {
  it("sale Reintentar y repite la misma acción una vez", async () => {
    let n = 0;
    const alRehacer = vi.fn();
    await pintar(createElement(PRehacerGuion, { guion: { id: "G1", texto: "x", version: 1 }, alRehacer }), (l) =>
      l.url === "/api/guiones/G1/rehacer" ? (++n === 1 ? SIN_RED() : json({ guion: { id: "G2", texto: "y", version: 2 } })) : json({}, 404),
    );
    await pulsar(boton(ES("p.reh_acortar")));
    await esperar(() => boton(ES("app.reintentar")), "Reintentar");
    expect(caja.querySelector("[role=alert]")?.textContent).toContain(ES("app.sin_conexion"));
    await pulsar(boton(ES("app.reintentar")));
    await esperar(() => alRehacer.mock.calls.length === 1, "el guion nuevo");
    expect(posts("/api/guiones/G1/rehacer").map((l) => l.cuerpo)).toEqual([{ accion: "acortar" }, { accion: "acortar" }]);
  });
});

describe("Escribir descripciones sin conexión (H8)", () => {
  it("sale Reintentar y vuelve a pedirlas una vez", async () => {
    let n = 0;
    await pintar(createElement(PDescripciones, { clipId: "C1" }), (l) => {
      if (l.url === "/api/clips/C1/versiones") return json({ versiones: [] });
      if (l.url === "/api/clips/C1/descripciones") return ++n === 1 ? SIN_RED() : json({ versiones: [{ id: "V1", formato: "base", gancho: "G", descripcion: "D" }], hashtags: [] });
      return json({}, 404);
    });
    await pulsar(boton(ES("p.desc_boton")));
    await esperar(() => boton(ES("app.reintentar")), "Reintentar");
    await pulsar(boton(ES("app.reintentar")));
    await esperar(() => caja.textContent?.includes(ES("p.desc_gancho")), "las descripciones");
    expect(posts("/api/clips/C1/descripciones")).toHaveLength(2);
    expect(boton(ES("app.reintentar"))).toBeNull();
  });
});
