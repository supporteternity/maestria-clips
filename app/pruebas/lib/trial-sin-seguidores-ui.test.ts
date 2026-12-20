// @vitest-environment jsdom
// R3-11 mejora 1 (pantalla): ante 422 trial_sin_seguidores, Publicar ofrece «Publicar como Reel normal», que pasa el tipo a
// normal y pide otra vista previa (nunca publica sin confirmar). Ante otros fallos el botón no sale.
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

const TRIAL_422 = () => json({ error: { codigo: "trial_sin_seguidores", mensaje: "La cuenta tiene 120 seguidores; un Trial Reel pide 200. Publícalo como Reel normal." } }, 422);
const VISTA = { token_confirmacion: "tok", que_pasara: "Se publicará un Reel.", coste_creditos: 0, avisos: [], caduca_en: "2099-01-01T00:00:00Z" };

function api(vistaPrevia: (l: Llamada) => Response) {
  return (l: Llamada) => {
    if (l.url === "/api/cuentas") return json({ cuentas: [{ id: "A1", usuario: "marca", estado: "activa", zernio_cuenta_id: "z1" }] });
    if (l.url === "/api/publicaciones" && l.metodo === "GET") return json({ publicaciones: [] });
    if (l.url === "/api/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 10, puntuacion: 0.9 }] });
    if (l.url === "/api/clips/C1/versiones") return json({ versiones: [{ id: "V1", formato: "base", limpio: true }] });
    if (l.url === "/api/publicaciones/vista-previa") return vistaPrevia(l);
    return json({ error: { codigo: "no_encontrado", mensaje: l.url } }, 404);
  };
}

async function prepararFormulario() {
  await esperar(() => caja.querySelector("select") && caja.querySelectorAll("option[value=V1]").length > 0, "el formulario con la versión");
  await act(async () => elegir(caja.querySelector("select")!, "A1"));
}

describe("Publicar · Trial Reel sin 200 seguidores (R3-11, mejora 1)", () => {
  it("ante 422 trial_sin_seguidores sale «Publicar como Reel normal»; al pulsarlo pide otra vista previa con tipo normal y no publica", async () => {
    await pintar(createElement(CPublicar), api((l) => ((l.cuerpo as { tipo?: string }).tipo === "trial" ? TRIAL_422() : json(VISTA))));
    await prepararFormulario();
    await pulsar(boton(ES("c.pub_publicar_ahora")));
    await esperar(() => boton(ES("r311.publicar_como_normal")), "el botón «Publicar como Reel normal»");
    expect(caja.querySelector("[role=alert]")?.textContent).toContain("120 seguidores");
    await pulsar(boton(ES("r311.publicar_como_normal")));
    await esperar(() => boton(ES("c.pub_confirmar")), "la vista previa del Reel normal");
    const vistas = posts("/api/publicaciones/vista-previa");
    expect(vistas.map((v) => (v.cuerpo as { tipo: string }).tipo)).toEqual(["trial", "normal"]);
    expect(posts("/api/publicaciones")).toHaveLength(0);
    expect(boton(ES("r311.publicar_como_normal"))).toBeNull();
    expect(boton(ES("c.pub_tipo_post_normal"))?.getAttribute("aria-pressed")).toBe("true"); // control segmentado (mejoras 19-dic)
  });

  it("otro fallo de la vista previa no ofrece el botón", async () => {
    await pintar(createElement(CPublicar), api(() => json({ error: { codigo: "datos_invalidos", mensaje: "Elige una versión." } }, 400)));
    await prepararFormulario();
    await pulsar(boton(ES("c.pub_publicar_ahora")));
    await esperar(() => caja.querySelector("[role=alert]")?.textContent?.includes("Elige una versión."), "el fallo");
    expect(boton(ES("r311.publicar_como_normal"))).toBeNull();
  });
});
