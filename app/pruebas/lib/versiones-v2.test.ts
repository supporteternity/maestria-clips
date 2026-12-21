// @vitest-environment jsdom
// F4 (Versiones v2): la galería de clips y la vista de un clip con sus 5 versiones, en jsdom y con fetch falso (sin red,
// sin app y sin Claude). Contrato de GET /api/galeria y de GET /api/clips/:id/ediciones: diseño 2026-12-13 §9.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { PDescripciones } from "@/componentes/PDescripciones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const NO = (url: string) => json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);

const c = (o: Record<string, unknown>) => ({
  bruto_id: "B1", inicio_s: 0, fin_s: 30, duracion_s: 30, estado: "sin_editar", estilo: null, primera_frase: null, gancho_pt: null,
  ediciones: 0, edicion_id: null, clip_origen_id: null, poster: null, video: null, ...o,
});
const GALERIA = {
  brutos: [
    {
      id: "B1", nombre: "Grabación oficina", duracion_s: 82, creado_en: "2026-12-13T10:00:00Z",
      clips: [
        c({ id: "c1", inicio_s: 25, fin_s: 80, duracion_s: 49, estado: "versiones", estilo: { id: "S1", nombre: "Maestria" }, primera_frase: "Ya no tienes que pagar 100 dólares", gancho_pt: 77, ediciones: 3, poster: "/api/clips/c1/poster", video: "/api/clips/c1/video" }),
        c({ id: "c2", primera_frase: "Si quieres el enlace, comenta API", gancho_pt: 64, poster: "/api/clips/c2/poster", video: "/api/clips/c2/video" }),
      ],
    },
    {
      id: "B2", nombre: "Directo martes", duracion_s: 1120, creado_en: "2026-12-11T10:00:00Z",
      clips: [c({ id: "c3", bruto_id: "B2", estado: "publicado", primera_frase: "El error que cometen todos", gancho_pt: 82, ediciones: 1, video: "/api/clips/c3/video" })],
    },
  ],
};
const CLIPS_API = [
  { id: "c1", bruto_id: "B1", inicio_s: 25, fin_s: 80, puntuacion: null, creado_en: "2026-12-13T12:00:00Z", estado: "con_versiones" },
  { id: "c2", bruto_id: "B1", inicio_s: 0, fin_s: 30, puntuacion: 0.64, creado_en: "2026-12-13T10:00:00Z", estado: "sin_versiones" },
  { id: "c3", bruto_id: "B2", inicio_s: 10, fin_s: 40, puntuacion: 0.82, creado_en: "2026-12-11T10:00:00Z", estado: "publicado" },
];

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
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const tarjetas = () => [...caja.querySelectorAll<HTMLButtonElement>("button.v2-clip")];

async function pintar(url: string, fetchFalso: ReturnType<typeof vi.fn>, nodo: React.ReactElement = createElement(BVersiones)) {
  vi.stubGlobal("fetch", fetchFalso);
  window.history.replaceState(null, "", url);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, nodo)));
}

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

function apiGaleria(extra: (url: string, metodo: string) => Response | null = () => null) {
  return vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? "GET";
    const r = extra(url, metodo);
    if (r) return r;
    if (url === "/api/galeria") return json(GALERIA);
    if (url === "/api/clips") return json({ clips: CLIPS_API });
    if (url === "/api/estilos") return json({ estilos: [] });
    if (url.endsWith("/versiones")) return json({ versiones: [] });
    if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
    return NO(url);
  });
}

describe("Galería (sin ?clip)", () => {
  it("agrupa por bruto con su nombre, y cada tarjeta es un botón con su frase, estado, duración, gancho y pila", async () => {
    await pintar("/versiones", apiGaleria());
    await esperar(() => tarjetas().length === 3, "las 3 tarjetas");
    expect(caja.textContent).toContain("Grabación oficina");
    expect(caja.textContent).toContain("Directo martes");
    const t1 = tarjetas().find((b) => b.getAttribute("aria-label")?.includes("Ya no tienes que pagar"))!;
    expect(t1.getAttribute("aria-label")).toBe(ES("v2.abrir_clip", { texto: "«Ya no tienes que pagar 100 dólares»" }));
    expect(t1.textContent).toContain(ES("v2.estado.versiones"));
    expect(t1.textContent).toContain("0:49");
    expect(t1.textContent).toContain(ES("v2.gancho", { n: 77 }));
    expect(t1.textContent).toContain(ES("v2.n_ediciones", { n: 3 }));
    expect(t1.textContent).toContain("Maestria");
    expect(t1.parentElement?.classList.contains("v2-pila")).toBe(true); // más de una edición
    const t3 = tarjetas().find((b) => b.textContent?.includes("El error que cometen todos"))!;
    expect(t3.parentElement?.classList.contains("v2-pila")).toBe(false);
    // Póster y vídeo sin cargar hasta que se pide.
    const v = t1.querySelector("video")!;
    expect(v.getAttribute("preload")).toBe("none");
    expect(v.muted).toBe(true);
    expect(v.getAttribute("aria-hidden")).toBe("true");
    expect(t1.querySelector("img")?.getAttribute("src")).toBe("/api/clips/c1/poster");
  });

  it("filtros (botones con aria-pressed), orden y búsqueda por lo que se dice", async () => {
    await pintar("/versiones", apiGaleria());
    await esperar(() => tarjetas().length === 3, "las tarjetas");
    await act(async () => boton(ES("v2.filtro.publicados"))!.click());
    expect(boton(ES("v2.filtro.publicados"))!.getAttribute("aria-pressed")).toBe("true");
    expect(tarjetas().map((b) => b.textContent?.includes("El error que cometen todos"))).toEqual([true]);
    expect(caja.textContent).not.toContain("Grabación oficina");
    await act(async () => boton(ES("v2.filtro.todos"))!.click());
    const buscar = caja.querySelector<HTMLInputElement>(`input[aria-label="${ES("v2.buscar_aria")}"]`)!;
    await act(async () => {
      const fijar = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      fijar.call(buscar, "dolares");
      buscar.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(tarjetas().length).toBe(1);
    await act(async () => {
      const fijar = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      fijar.call(buscar, "nada de esto");
      buscar.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(caja.textContent).toContain(ES("v2.sin_resultados"));
  });

  it("vídeo al pasar el ratón, solo uno a la vez", async () => {
    await pintar("/versiones", apiGaleria());
    await esperar(() => tarjetas().length === 3, "las tarjetas");
    const [a, b] = tarjetas();
    const marco = (x: HTMLElement) => x.querySelector(".v2-marco")!;
    await act(async () => a.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })));
    expect(marco(a).classList.contains("vivo")).toBe(true);
    await act(async () => {
      a.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: b }));
      b.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", relatedTarget: a }));
    });
    expect(marco(b).classList.contains("vivo")).toBe(true);
    expect(caja.querySelectorAll(".v2-marco.vivo").length).toBe(1);
  });

  it("en táctil el primer toque reproduce y el segundo abre el clip", async () => {
    await pintar("/versiones", apiGaleria());
    await esperar(() => tarjetas().length === 3, "las tarjetas");
    const a = tarjetas()[0];
    await act(async () => {
      a.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
      a.click();
    });
    expect(a.querySelector(".v2-marco")!.classList.contains("vivo")).toBe(true);
    expect(window.location.search).toBe("");
    await act(async () => {
      a.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
      a.click();
    });
    expect(window.location.search).toBe("?clip=c1");
  });

  it("pulsar (ratón o teclado) abre la vista del clip con ?clip=", async () => {
    await pintar("/versiones", apiGaleria());
    await esperar(() => tarjetas().length === 3, "las tarjetas");
    await act(async () => tarjetas()[0].click());
    expect(window.location.search).toBe("?clip=c1");
    await esperar(() => boton(ES("v2.cambiar_claude")), "la vista del clip");
  });

  it("sin /api/galeria (404) cae a /api/clips: el clip sin puntuación y sin original no sale «Editado» (M1)", async () => {
    const SEMILLA = { id: "S9", bruto_id: "B1", inicio_s: 0, fin_s: 12, puntuacion: null, creado_en: "2026-12-13T09:00:00Z", estado: "sin_versiones" };
    await pintar(
      "/versiones",
      apiGaleria((url) => (url === "/api/galeria" ? NO(url) : url === "/api/clips" ? json({ clips: [SEMILLA] }) : url === "/api/brutos" ? json({ brutos: [{ id: "B1", nombre: "semilla.mp4", duracion_s: 12, creado_en: "2026-12-13T08:00:00Z" }] }) : null)),
    );
    await esperar(() => tarjetas().length === 1, "la tarjeta de la semilla");
    expect(tarjetas()[0].textContent).toContain(ES("v2.estado.sin_editar"));
    expect(tarjetas()[0].textContent).not.toContain(ES("v2.estado.editado"));
    expect(caja.textContent).toContain("semilla.mp4");
    // Front fácil: la foto del gancho siempre (la ruta de póster del clip) y, debajo, su texto por si la foto falla.
    expect(tarjetas()[0].querySelector("img")?.getAttribute("src")).toBe("/api/clips/S9/poster");
    expect(tarjetas()[0].querySelector(".gui3-sin-foto")?.textContent).toBe(ES("v2.clip_sin_frase", { n: 1, tramo: "0:00–0:12" }));
  });
});

describe("Vista de un clip (?clip=)", () => {
  const VERSIONES = [
    { id: "V1", formato: "base", limpio: true, gancho: "Ya no pagues por claves", descripcion: "Texto 1\n\n#ia" },
    { id: "V2", formato: "franjas_titulo", limpio: true, gancho: null, descripcion: null },
  ];
  const conVersiones = () => apiGaleria((url) => (url === "/api/clips/c1/versiones" ? json({ versiones: VERSIONES }) : null));

  it("M2: el chip del formato va debajo del vídeo, nunca dentro del fotograma; el gancho va rotulado", async () => {
    await pintar("/versiones?clip=c1", conVersiones());
    await esperar(() => caja.querySelectorAll("ol video").length === 2, "las versiones");
    const fichas = [...caja.querySelectorAll("ol.v2-versiones5 > li")];
    for (const f of fichas) {
      const marco = f.querySelector(".v2-marco")!;
      expect(marco.textContent).not.toContain(ES("b.ver.formato_base"));
      expect(marco.textContent).not.toContain(ES("b.ver.formato_franjas_titulo"));
    }
    expect(fichas[0].textContent).toContain(ES("b.ver.formato_base"));
    expect(fichas[0].textContent).toContain(ES("v2.gancho_ig"));
    expect(fichas[0].textContent).toContain("Ya no pagues por claves");
    expect(fichas[1].textContent).toContain(ES("v2.sin_gancho"));
    // Publicar con el enlace de hoy y la descripción en una ventana.
    expect(fichas[0].querySelector("a")?.getAttribute("href")).toBe("/publicar?version=V1&clip=c1");
    await act(async () => (fichas[0].querySelector(`button[aria-label="${ES("v2.ver_desc", { n: 1 })}"]`) as HTMLButtonElement).click());
    const dialogo = document.querySelector('[role="dialog"]')!;
    expect(dialogo.textContent).toContain("Texto 1");
    await act(async () => dialogo.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("«Reproducir las 5 a la vez» pone vivas todas las versiones", async () => {
    await pintar("/versiones?clip=c1", conVersiones());
    await esperar(() => caja.querySelectorAll("ol video").length === 2, "las versiones");
    const interruptor = [...caja.querySelectorAll("label")].find((l) => l.textContent?.includes(ES("v2.todas")))!.querySelector("input")!;
    await act(async () => interruptor.click());
    expect(caja.querySelectorAll("ol .v2-marco.vivo").length).toBe(2);
  });

  it("vídeo grande del clip, chips de estado y estilo, gancho rotulado y el bruto nombrado (M1)", async () => {
    await pintar("/versiones?clip=c1", conVersiones());
    await esperar(() => caja.querySelector(".v2-reproductor video"), "el vídeo grande");
    expect(caja.querySelector(".v2-reproductor video")!.getAttribute("src")).toBe("/api/clips/c1/video");
    expect(caja.textContent).toContain(ES("v2.estado.versiones"));
    expect(caja.textContent).toContain(ES("v2.gancho_chip", { n: 77 }));
    expect(caja.querySelector("nav.v2-migas")?.textContent).toContain("Grabación oficina");
    expect(caja.textContent).not.toMatch(/· editado/);
  });

  it("M5: el orden sigue el flujo: editar → ver → crear versiones", async () => {
    await pintar("/versiones?clip=c1", conVersiones());
    // c1 es un clip editado: «Editar con un estilo» sale al pulsar «Editar con otro estilo» (auditoría 43 §6).
    await esperar(() => boton(ES("v2.editar_otro")), "Editar con otro estilo");
    await act(async () => boton(ES("v2.editar_otro"))!.click());
    await esperar(() => caja.querySelector("#edi-titulo") && caja.querySelector("#ver-form-titulo"), "los dos formularios");
    const editar = caja.querySelector("#edi-titulo")!;
    const crear = caja.querySelector("#ver-form-titulo")!;
    const fichas = caja.querySelector("ol.v2-versiones5")!;
    expect(editar.compareDocumentPosition(crear) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(crear.compareDocumentPosition(fichas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("historial de ediciones si existe la ruta; pulsar una lleva a su clip", async () => {
    const ED = {
      clip_origen_id: "c0",
      ediciones: [
        { id: "E1", numero: 1, padre_id: null, origen: "estilo", pedido: null, estado: "hecha", clip_id: "c0e1", estilo: { id: "S1", nombre: "Maestria" }, creado_en: "2026-12-13T10:00:00Z" },
        { id: "E2", numero: 2, padre_id: "E1", origen: "chat", pedido: "Quita el silencio", estado: "hecha", clip_id: "c1", estilo: null, creado_en: "2026-12-13T11:00:00Z" },
      ],
    };
    await pintar("/versiones?clip=c1", apiGaleria((url) => (url === "/api/clips/c1/ediciones" ? json(ED) : null)));
    await esperar(() => caja.textContent?.includes(ES("v2.historial")), "el historial");
    const enHistorial = [...caja.querySelectorAll(".v2-historial button")];
    expect(enHistorial.length).toBe(2);
    expect(enHistorial[0].textContent).toContain("Quita el silencio");
    expect(enHistorial[0].getAttribute("aria-current")).toBe("true");
    await act(async () => (enHistorial[1] as HTMLButtonElement).click());
    expect(window.location.search).toBe("?clip=c0e1");
  });

  it("sin la ruta de ediciones (404) no hay historial", async () => {
    await pintar("/versiones?clip=c1", apiGaleria());
    await esperar(() => boton(ES("v2.cambiar_claude")), "la vista del clip");
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(caja.textContent).not.toContain(ES("v2.historial"));
  });

  it("«Cambiar con Claude» lleva a &estudio=1 (F8); sin la ruta de ediciones, el estudio avisa con amabilidad", async () => {
    await pintar("/versiones?clip=c1", apiGaleria());
    await esperar(() => boton(ES("v2.cambiar_claude")), "el botón");
    await act(async () => boton(ES("v2.cambiar_claude"))!.click());
    expect(window.location.search).toBe("?clip=c1&estudio=1");
    await esperar(() => caja.textContent?.includes(ES("v2.est.sin_api")), "el aviso del estudio");
    await act(async () => boton(ES("v2.volver_clip"))!.click());
    expect(window.location.search).toBe("?clip=c1");
  });

  it("volver a la galería desde las migas", async () => {
    await pintar("/versiones?clip=c1", apiGaleria());
    await esperar(() => boton(ES("v2.volver")), "las migas");
    await act(async () => boton(ES("v2.volver"))!.click());
    expect(window.location.search).toBe("");
    await esperar(() => tarjetas().length === 3, "la galería");
  });
});

describe("M6: cambiar de clip durante una edición", () => {
  const ESTILO = { id: "S1", nombre: "Estilo", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [] };
  let terminado = false;
  const api = () =>
    apiGaleria((url, metodo) => {
      if (url === "/api/estilos") return json({ estilos: [ESTILO] });
      if (url === "/api/clips/c1/editar" && metodo === "POST") return json({ trabajo_id: "T1" }, 202);
      if (url === "/api/trabajos/T1")
        return json(terminado ? { id: "T1", tipo: "reelkit", estado: "hecho", progreso: 1, paso: null, resultado: { datos: { clip_id: "c9" } } } : { id: "T1", tipo: "reelkit", estado: "en_curso", progreso: 0.3, paso: null, resultado: null });
      return null;
    });

  it("mientras se edita, no se puede salir del clip; si la persona se va igualmente (atrás del navegador), al terminar no salta", { timeout: 20000 }, async () => {
    terminado = false;
    await pintar("/versiones?clip=c1", api());
    // c1 es un clip editado: «Editar con un estilo» sale al pulsar «Editar con otro estilo» (auditoría 43 §6).
    await esperar(() => boton(ES("v2.editar_otro")), "Editar con otro estilo");
    await act(async () => boton(ES("v2.editar_otro"))!.click());
    const EDITAR = ES("edi3.editar_con", { estilo: "Estilo" });
    await esperar(() => boton(EDITAR) && !boton(EDITAR)!.disabled, "el botón de editar");
    await act(async () => boton(EDITAR)!.click());
    await esperar(() => caja.textContent?.includes(ES("e.edi_trabajo")), "el seguimiento");
    expect(boton(ES("v2.volver"))!.disabled).toBe(true);
    expect(caja.textContent).toContain(ES("v2.bloqueado"));
    // El navegador no se puede bloquear: «atrás» lleva a otro clip.
    await act(async () => {
      window.history.pushState(null, "", "/versiones?clip=c3");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    terminado = true;
    await act(async () => new Promise((r) => setTimeout(r, 2500)));
    expect(window.location.search).toBe("?clip=c3");
  });
});

describe("M7: PDescripciones vuelve a leer al terminar las versiones", () => {
  it("con `recarga` nueva relee y deja de enseñar las de versiones ya borradas", async () => {
    let vuelta = 0;
    const f = vi.fn(async (entrada: RequestInfo | URL) => {
      const url = String(entrada);
      if (url === "/api/clips/C1/versiones")
        return json({ versiones: vuelta === 0 ? [{ id: "V1", formato: "base", gancho: "Gancho viejo", descripcion: "Vieja" }] : [{ id: "V7", formato: "base", gancho: null, descripcion: null }] });
      return NO(url);
    });
    await pintar("/versiones", f, createElement(PDescripciones, { clipId: "C1", recarga: 0 }));
    await esperar(() => caja.textContent?.includes("Gancho viejo"), "las guardadas");
    vuelta = 1;
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(PDescripciones, { clipId: "C1", recarga: 1 }))));
    await esperar(() => !caja.textContent?.includes("Gancho viejo"), "que desaparezcan");
    expect(f.mock.calls.filter(([u]) => String(u) === "/api/clips/C1/versiones").length).toBe(2);
  });
});
