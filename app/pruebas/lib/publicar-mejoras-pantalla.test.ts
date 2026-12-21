// @vitest-environment jsdom
// Mejoras de la plataforma (diseño 2026-12-19 §Publicar), en la pantalla: ?cuenta= y ?tipo= preseleccionan, tipo por
// defecto con el último de la cuenta, control segmentado, «Publicar ahora» / «Programar», caption con contador y aviso
// de hashtags, y recientes con «Programada para», enlace, vistas y «Ver más».
// Front fácil (Fase 6): la cuenta en fichas (data-cuenta, aria-pressed) y Trial/Normal en tarjetas (aria-pressed).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

const url = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(url.query), usePathname: () => "/publicar", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CPublicar } = await import("@/componentes/CPublicar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ES = (c: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", c, v);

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

const VISTA = { token_confirmacion: "tok", que_pasara: "Se publicará un Reel.", coste_creditos: 0, avisos: [], caduca_en: "2099-01-01T00:00:00Z" };

async function pintar(query: string, o: { publicaciones?: unknown[]; ultimos_tipos?: Record<string, string>; seguidores?: Record<string, number | null> } = {}) {
  url.query = query;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const l = { url: String(entrada), metodo: init?.method ?? "GET", cuerpo: init?.body ? JSON.parse(String(init.body)) : null };
      llamadas.push(l);
      if (l.url === "/api/cuentas") return json({ cuentas: [{ id: "A1", usuario: "uno", estado: "activa", zernio_cuenta_id: "z1" }, { id: "A2", usuario: "dos", estado: "activa", zernio_cuenta_id: "z2" }] });
      if (l.url === "/api/publicaciones" && l.metodo === "GET") return json({ publicaciones: o.publicaciones ?? [], ultimos_tipos: o.ultimos_tipos ?? {} });
      const seg = l.url.match(/^\/api\/cuentas\/([^/]+)\/seguidores$/);
      if (seg && o.seguidores && seg[1] in o.seguidores) return json({ seguidores: o.seguidores[seg[1]] });
      if (l.url === "/api/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 10, puntuacion: 0.9 }] });
      if (l.url === "/api/clips/C1/versiones") return json({ versiones: [{ id: "V1", formato: "base", limpio: true }] });
      if (l.url === "/api/publicaciones/vista-previa") return json(VISTA);
      return json({ error: { codigo: "no_encontrado", mensaje: l.url } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CPublicar))));
  await esperar(() => caja.querySelector("[data-version=V1]") && caja.querySelector("[data-cuenta=A2]"), "el formulario");
}

const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const pulsar = async (b: HTMLElement | null) => {
  expect(b).not.toBeNull();
  await act(async () => b!.click());
};
function poner(el: HTMLInputElement | HTMLTextAreaElement, valor: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, valor);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
const cuenta = (id: string) => caja.querySelector<HTMLButtonElement>(`[data-cuenta=${id}]`);
/** La tarjeta del tipo: su título en negrita es el nombre del tipo. */
const tarjetaTipo = (clave: "c.pub_tipo_trial_corto" | "c.pub_tipo_post_normal") => [...caja.querySelectorAll<HTMLButtonElement>("button.pub3-opcion")].find((b) => b.querySelector("b")?.textContent === ES(clave)) ?? null;
const pulsado = (clave: "c.pub_tipo_trial_corto" | "c.pub_tipo_post_normal") => tarjetaTipo(clave)?.getAttribute("aria-pressed");
const vistas = () => llamadas.filter((l) => l.metodo === "POST" && l.url === "/api/publicaciones/vista-previa").map((l) => l.cuerpo as Record<string, string>);

describe("Publicar · mejoras 19-dic", () => {
  it("?cuenta= y ?tipo= preseleccionan; «Publicar ahora» pide la vista previa con ellos y sin hora", async () => {
    await pintar("clip=C1&version=V1&cuenta=A2&tipo=normal");
    expect(cuenta("A2")!.getAttribute("aria-pressed")).toBe("true");
    expect(cuenta("A1")!.getAttribute("aria-pressed")).toBe("false");
    expect(pulsado("c.pub_tipo_post_normal")).toBe("true");
    expect(pulsado("c.pub_tipo_trial_corto")).toBe("false");
    await pulsar(boton(ES("c.pub_publicar_ahora")));
    await esperar(() => boton(ES("c.pub_confirmar")), "la vista previa");
    expect(vistas()).toEqual([expect.objectContaining({ cuenta_social_id: "A2", tipo: "normal" })]);
    expect(vistas()[0].programada_para).toBeUndefined();
  });

  it("sin ?tipo=, el último tipo de la cuenta; sin último, Trial Reel; tocarlo manda", async () => {
    await pintar("clip=C1&version=V1&cuenta=A1", { ultimos_tipos: { A1: "normal" } });
    await esperar(() => pulsado("c.pub_tipo_post_normal") === "true", "el último tipo de A1");
    await pulsar(cuenta("A2"));
    expect(pulsado("c.pub_tipo_trial_corto")).toBe("true");
    await pulsar(tarjetaTipo("c.pub_tipo_post_normal"));
    expect(pulsado("c.pub_tipo_post_normal")).toBe("true");
  });

  it("sin ?tipo= ni último tipo: con menos de 200 seguidores en Zernio, Post normal; con 200 o sin dato, Trial Reel", async () => {
    await pintar("clip=C1&version=V1&cuenta=A1", { seguidores: { A1: 87, A2: 1500 } });
    await esperar(() => pulsado("c.pub_tipo_post_normal") === "true", "Post normal por pocos seguidores");
    await pulsar(cuenta("A2"));
    await esperar(() => pulsado("c.pub_tipo_trial_corto") === "true", "Trial con 1500 seguidores");
    expect(llamadas.filter((l) => l.url.endsWith("/seguidores")).map((l) => l.url)).toEqual(["/api/cuentas/A1/seguidores", "/api/cuentas/A2/seguidores"]);
  });

  it("con último tipo de la cuenta no pregunta los seguidores", async () => {
    await pintar("clip=C1&version=V1&cuenta=A1", { ultimos_tipos: { A1: "trial" }, seguidores: { A1: 87 } });
    await esperar(() => pulsado("c.pub_tipo_trial_corto") === "true", "el último tipo");
    expect(llamadas.some((l) => l.url.endsWith("/seguidores"))).toBe(false);
  });

  it("«Programar» enseña la fecha y, con ella puesta, pide la vista previa programada", async () => {
    await pintar("clip=C1&version=V1&cuenta=A1");
    expect(caja.querySelector("input[type=datetime-local]")).toBeNull();
    await pulsar(boton(ES("c.pub_programar_boton")));
    const fecha = caja.querySelector("input[type=datetime-local]") as HTMLInputElement;
    expect(fecha).not.toBeNull();
    expect(boton(ES("c.pub_programar_boton"))!.disabled).toBe(true);
    await act(async () => poner(fecha, "2099-05-01T10:00"));
    await pulsar(boton(ES("c.pub_programar_boton")));
    await esperar(() => vistas().length === 1, "la vista previa programada");
    expect(vistas()[0].programada_para).toBe(new Date("2099-05-01T10:00").toISOString());
  });

  it("caption con contador y aviso de más de 30 hashtags", async () => {
    await pintar("clip=C1&version=V1");
    expect(caja.textContent).toContain(ES("c.pub_texto"));
    expect(caja.textContent).toContain("0/2200");
    const texto = caja.querySelector("textarea")!;
    await act(async () => poner(texto, Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" ")));
    expect(caja.textContent).toContain(ES("c.pub_hashtags_muchos", { n: 31 }));
    await act(async () => poner(texto, "#uno"));
    expect(caja.textContent).not.toContain(ES("c.pub_hashtags_muchos", { n: 1 }));
    expect(caja.textContent).toContain("4/2200");
  });

  it("recientes: programada con su hora, enlace al post, vistas y «Ver más» de 20 en 20", async () => {
    const fila = (i: number, extra: object = {}) => ({ id: `P${String(i).padStart(2, "0")}`, estado: "publicada", tipo: "normal", version_id: "V1", cuenta_social_id: "A1", publicada_en: "2026-12-01T10:00:00Z", creado_en: "2026-12-01T10:00:00Z", error: null, reintentable: false, url: null, vistas: null, ...extra });
    const publicaciones = [
      fila(0, { estado: "pendiente", publicada_en: "2099-01-02T09:30:00Z" }),
      fila(1, { url: "https://www.instagram.com/reel/ABC/", vistas: 1234 }),
      ...Array.from({ length: 23 }, (_, i) => fila(i + 2)),
    ];
    await pintar("clip=C1&version=V1", { publicaciones });
    await esperar(() => caja.querySelector("ul.pub3-recientes li"), "los recientes");
    const lista = caja.querySelector("ul.pub3-recientes")!;
    expect(lista.querySelectorAll("li")).toHaveLength(20);
    expect(lista.textContent).toContain(ES("c.pub_programada_para", { fecha: "" }).trim());
    expect(lista.querySelector("a[href='https://www.instagram.com/reel/ABC/']")).not.toBeNull();
    expect(lista.textContent).toContain(ES("c.pub_vistas", { n: (1234).toLocaleString("es-ES") }));
    await pulsar(boton(ES("c.pub_ver_mas")));
    expect(caja.querySelector("ul.pub3-recientes")!.querySelectorAll("li")).toHaveLength(25);
    expect(boton(ES("c.pub_ver_mas"))).toBeNull();
  });
});

describe("Publicar · front fácil (tres pasos con la foto del gancho)", () => {
  it("paso 1: rejilla de clips con su foto y su vídeo, filtro «Listos para publicar»; al elegir uno salen sus versiones", async () => {
    url.query = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const u = String(entrada);
        llamadas.push({ url: u, metodo: "GET", cuerpo: null });
        if (u === "/api/cuentas") return json({ cuentas: [{ id: "A1", usuario: "uno", estado: "activa", zernio_cuenta_id: "z1" }] });
        if (u === "/api/publicaciones") return json({ publicaciones: [], ultimos_tipos: {} });
        if (u === "/api/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 32, puntuacion: 0.9, estado: "con_versiones" }, { id: "C2", inicio_s: 40, fin_s: 70, puntuacion: 0.8, estado: "publicado" }] });
        if (u === "/api/clips/C1/versiones") return json({ versiones: [{ id: "V1", formato: "base", limpio: true }, { id: "V9", formato: "base", limpio: false }] });
        return json({ error: { codigo: "no_encontrado", mensaje: u } }, 404);
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CPublicar))));
    await esperar(() => caja.querySelector("[data-clip=C1]"), "la rejilla");
    expect(caja.querySelector("select")).toBeNull();
    // Paso en curso: el 1 (aún no hay vídeo).
    expect(caja.querySelector("nav [aria-current=step]")?.textContent).toContain(ES("pub3.paso_clip"));
    // «Listos para publicar»: solo C1; C2 ya está publicado.
    expect(caja.querySelector("[data-clip=C2]")).toBeNull();
    const tarjeta = caja.querySelector("[data-clip=C1] button")!;
    expect(tarjeta.querySelector("img")?.getAttribute("src")).toBe("/api/clips/C1/poster");
    expect(tarjeta.querySelector(".pub3-frase")?.textContent).toMatch(/^Clip 1 · 0:00–0:32/);
    expect(tarjeta.querySelector(".pub3-insignia")?.textContent).toBe("0:32");
    await pulsar(boton(ES("pub3.filtro_todos", { n: 2 })));
    expect(caja.querySelector("[data-clip=C2]")).not.toBeNull();
    await pulsar(tarjeta as HTMLElement);
    expect(tarjeta.getAttribute("aria-pressed")).toBe("true");
    await esperar(() => caja.querySelector("[data-version=V1]"), "las versiones del clip");
    expect((caja.querySelector("[data-version=V9]") as HTMLButtonElement).disabled).toBe(true); // sin limpiar
    await pulsar(caja.querySelector<HTMLElement>("[data-version=V1]"));
    // Front fácil P: un paso cada vez; «Siguiente» y, con la única cuenta activa ya elegida, «Revisar y publicar» llevan al 3.
    await pulsar(boton(ES("pub3.siguiente")));
    await pulsar(boton(ES("pub3.revisar")));
    expect(caja.querySelector("nav [aria-current=step]")?.textContent).toContain(ES("pub3.paso_publicar"));
    const resumen = caja.querySelector(".pub3-resumen")!;
    expect(resumen.querySelector("img")?.getAttribute("src")).toBe("/api/versiones/V1/poster");
    expect(resumen.textContent).toContain("@uno");
    expect(resumen.textContent).toContain(ES("pub3.ahora"));
  });
});
