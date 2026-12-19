// @vitest-environment jsdom
// T16 (diseño 2026-12-18 §7.5): «Transcribir» un reel de la competencia en Vídeos pide su texto a ScrapeCreators por
// POST /api/videos-competencia/:id/contenido { accion: "texto" } (1 crédito con confirmación), sin bajar el reel como
// bruto. Sigue protegiendo el hallazgo 2 del ensayo R3-11: al terminar, la fila pasa a «Transcrito» sin recargar.
// La pantalla Vídeos de verdad, en jsdom, con fetch simulado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVideos } from "@/componentes/BVideos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_REEL = "https://www.instagram.com/reel/ABC/";
const VISTA = "/api/videos-competencia/V1/contenido/vista-previa";
const CONTENIDO = "/api/videos-competencia/V1/contenido";
const PREVIA = { coste_creditos: 1, llamadas_claude: 0, que_pasara: "Se pedirá su transcripción (1 crédito).", que_pasara_en: "1 credit.", avisos: [], avisos_en: [], token_confirmacion: "TOK", caduca_en: "2099-01-01T00:00:00Z", requiere_confirmacion_extra: false };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

interface Escenario { transcripcion?: string | null; brutos?: unknown[]; previa?: unknown; contenido?: () => Response | Promise<Response> }
let llamadas: { url: string; metodo: string; cuerpo: unknown }[] = [];
let transcrito = false;
function montarFetch(e: Escenario = {}) {
  llamadas = [];
  transcrito = false;
  vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? "GET";
    llamadas.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === "/api/brutos" && metodo === "GET") return json({ brutos: e.brutos ?? [] });
    if (url === "/api/videos-competencia") return json({ videos: [{ id: "V1", url: URL_REEL, vistas: 1000, duracion_s: 46, transcripcion: transcrito ? "Hola a todos" : (e.transcripcion ?? null) }] });
    if (url === VISTA) return json(e.previa ?? PREVIA);
    if (url === CONTENIDO) {
      if (e.contenido) return e.contenido();
      transcrito = true;
      return json({ de: "transcripcion" });
    }
    if (url.startsWith("/api/estructuras") || url.startsWith("/api/guiones")) return json({ estructuras: [], guiones: [] });
    return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
  }));
}

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 150; i++) {
    if (condicion()) return;
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
  }
  throw new Error(`No llegó: ${que}`);
}
const filaReel = () => [...caja.querySelectorAll("li")].find((li) => li.querySelector(`a[href="${URL_REEL}"]`)) ?? null;
const boton = (texto: string, dentro: ParentNode = filaReel()!) => [...dentro.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const dialogo = () => filaReel()?.querySelector('[role="dialog"]') ?? null;
const t = (clave: string) => traducir("es", clave as never);
const nuncaBaja = () => expect(llamadas.filter((l) => (l.url === "/api/brutos" && l.metodo === "POST") || l.url.startsWith("/api/transcripciones"))).toEqual([]);

async function montar(e: Escenario = {}) {
  montarFetch(e);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVideos))));
  await esperar(() => filaReel(), "la fila del reel");
}
async function pulsarTranscribir() {
  await esperar(() => boton(t("b.vid.transcribir")), "el botón Transcribir");
  await act(async () => boton(t("b.vid.transcribir"))!.click());
}

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Vídeos · transcribir un reel de la competencia (T16)", () => {
  it("pide la vista previa con accion texto y enseña «1 crédito»; «Cancelar» no llama a contenido", async () => {
    await montar();
    await pulsarTranscribir();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    expect(llamadas.find((l) => l.url === VISTA)).toMatchObject({ metodo: "POST", cuerpo: { accion: "texto" } });
    expect(dialogo()!.textContent).toContain(t("b.comp2.credito_uno"));
    await act(async () => boton(t("b.comp2.cancelar"), dialogo()!)!.click());
    await esperar(() => !dialogo(), "que se cierre la caja");
    expect(llamadas.some((l) => l.url === CONTENIDO)).toBe(false);
    expect(boton(t("b.vid.transcribir"))!.disabled).toBe(false);
    nuncaBaja();
  });

  it("al confirmar manda el token y la fila pasa a «Transcrito» sin recargar; nunca baja el reel", async () => {
    await montar();
    await pulsarTranscribir();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    await act(async () => boton(t("b.comp2.v_si"), dialogo()!)!.click());
    await esperar(() => filaReel()?.textContent?.includes(t("b.vid.transcrito")), "el chip «Transcrito»");
    expect(llamadas.find((l) => l.url === CONTENIDO)).toMatchObject({ metodo: "POST", cuerpo: { accion: "texto", confirmar: true, token_confirmacion: "TOK" } });
    expect(filaReel()!.textContent).not.toContain(t("b.vid.sin_transcribir"));
    expect(boton(t("b.vid.transcribir")), "con texto, el botón no sale").toBeNull();
    nuncaBaja();
  });

  it("tras «Sí», con «Transcribir» desactivado, el foco va al estado de la fila (no se pierde)", async () => {
    await montar({ contenido: () => new Promise<Response>(() => {}) });
    await pulsarTranscribir();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    await act(async () => boton(t("b.comp2.v_si"), dialogo()!)!.click());
    await esperar(() => !dialogo(), "que se cierre la caja");
    expect(boton(t("cont5.transcribiendo"))!.disabled).toBe(true);
    const estado = filaReel()!.querySelector('[role="status"]');
    expect(estado).not.toBeNull();
    expect(document.activeElement).toBe(estado);
  });

  it("de: pie enseña el aviso con enlace a Competencia y «Extraer estructura» sigue desactivado", async () => {
    await montar({ previa: { ...PREVIA, coste_creditos: 0, token_confirmacion: undefined }, contenido: () => json({ de: "pie" }) });
    await pulsarTranscribir();
    await esperar(() => filaReel()?.textContent?.includes(t("b.comp2.v_pie").slice(0, 30)), "el aviso del pie");
    expect(dialogo(), "sin gasto no hay caja").toBeNull();
    expect(llamadas.find((l) => l.url === CONTENIDO)!.cuerpo).toEqual({ accion: "texto" });
    expect(filaReel()!.querySelector('a[href="/competencia"]')).not.toBeNull();
    expect(boton(t("b.vid.extraer"))!.disabled).toBe(true);
    nuncaBaja();
  });

  it("sin_conexion enseña Reintentar (regla 22) y el fallo se queda en su fila", async () => {
    await montar({ contenido: () => json({ error: { codigo: "sin_conexion", mensaje: "Sin conexión a internet." } }, 503) });
    await pulsarTranscribir();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    await act(async () => boton(t("b.comp2.v_si"), dialogo()!)!.click());
    await esperar(() => filaReel()?.querySelector('[role="alert"]'), "el fallo en la fila");
    expect(boton(t("app.reintentar"))).not.toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(filaReel()!.querySelector('[role="alert"]'), "sigue a la vista").not.toBeNull();
    nuncaBaja();
  });

  it("con transcripción no hay botón «Transcribir»", async () => {
    await montar({ transcripcion: "Ya tiene texto" });
    await esperar(() => filaReel()?.textContent?.includes(t("b.vid.transcrito")), "el chip «Transcrito»");
    expect(boton(t("b.vid.transcribir"))).toBeNull();
    expect(boton(t("cont5.retranscribir"))).toBeNull();
  });

  it("un bruto ya bajado con la URL del reel sigue en la lista de brutos", async () => {
    await montar({ brutos: [{ id: "B1", origen: "url", url: URL_REEL, nombre: null, creado_en: "2026-12-01T10:00:00Z", ruta: "brutos/B1/original.mp4", duracion_s: 46, transcripcion_ruta: "brutos/B1/transcripcion.json" }] });
    await esperar(() => [...caja.querySelectorAll("li")].some((li) => li !== filaReel() && li.textContent?.includes(URL_REEL)), "el bruto en su lista");
    expect(llamadas.some((l) => l.metodo === "DELETE")).toBe(false);
  });
});
