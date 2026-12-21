// @vitest-environment jsdom
// Front fácil · Fase 3: en Guiones, «Sacar el guion» es UN botón que encadena transcribir (T16, diseño 2026-12-18
// §7.5: el texto lo trae ScrapeCreators con POST /api/videos-competencia/:id/contenido { accion: "texto" }, 1 crédito
// con confirmación, sin bajar el reel) → extraer estructura → escribir guion. Antes eran tres botones en la fila del
// reel en Vídeos (FilaCompetencia); se conservan sus garantías: «Cancelar» no gasta, el token va al confirmar, el foco no
// se pierde tras «Sí», el reel largo (pie) avisa, sin red sale «Reintentar», y nunca se baja el reel como bruto.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { GGuiones } from "@/componentes/GGuiones";
import { traducir } from "@/i18n/textos";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => "/guiones" }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_REEL = "https://www.instagram.com/reel/ABC/";
const VISTA = "/api/videos-competencia/V1/contenido/vista-previa";
const CONTENIDO = "/api/videos-competencia/V1/contenido";
const PREVIA = { coste_creditos: 1, llamadas_claude: 0, que_pasara: "Se pedirá su transcripción (1 crédito).", que_pasara_en: "1 credit.", avisos: [], avisos_en: [], token_confirmacion: "TOK", caduca_en: "2099-01-01T00:00:00Z", requiere_confirmacion_extra: false };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const VIDEO = { id: "V1", cuenta_competencia_id: "C1", url: URL_REEL, red: "instagram", usuario: "rival", vistas: 1000, veces_sobre_media: 3, duracion_s: 46, fotograma_url: "/api/videos-competencia/V1/fotograma", fotograma_origen: "video", estilo_id: null };

interface Escenario { transcripcion?: string | null; previa?: unknown; contenido?: () => Response | Promise<Response>; guion?: () => Response }
let llamadas: { url: string; metodo: string; cuerpo: unknown }[] = [];
function montarFetch(e: Escenario = {}) {
  llamadas = [];
  let transcrito = false;
  vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? "GET";
    llamadas.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (url === "/api/brutos") return json({ brutos: [] });
    if (url === "/api/videos-competencia") return json({ videos: [{ ...VIDEO, transcripcion: transcrito ? "Hola a todos" : (e.transcripcion ?? null) }] });
    if (url === VISTA) return json(e.previa ?? PREVIA);
    if (url === CONTENIDO) {
      if (e.contenido) return e.contenido();
      transcrito = true;
      return json({ de: "transcripcion" });
    }
    if (url === "/api/estructuras" && metodo === "POST") return json({ estructura: { id: "E1", nombre: "Lista", pasos: [], tema_sugerido: "Vender más" } }, 201);
    if (url === "/api/guiones" && metodo === "POST") return e.guion ? e.guion() : json({ guion: { id: "G1", texto: "Tu guion nuevo", version: 1, tema: "Vender más" } }, 201);
    if (url === "/api/estructuras") return json({ estructuras: [] });
    if (url === "/api/guiones") return json({ guiones: [] });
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
const t = (clave: string) => traducir("es", clave as never);
const boton = (texto: string, dentro: ParentNode = caja) => [...dentro.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const dialogo = () => caja.querySelector('[role="dialog"]');
const nuncaBaja = () => expect(llamadas.filter((l) => (l.url === "/api/brutos" && l.metodo === "POST") || l.url.startsWith("/api/transcripciones"))).toEqual([]);

async function montar(e: Escenario = {}) {
  localStorage.setItem("mclips_idioma", "es");
  history.replaceState(null, "", "/guiones");
  montarFetch(e);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(GGuiones))));
  await esperar(() => caja.querySelector('[data-reel="V1"]'), "la foto del reel en la rejilla");
  await act(async () => (caja.querySelector('[data-reel="V1"]') as HTMLButtonElement).click());
  await esperar(() => boton(t("gui3.sacar")), "el botón «Sacar el guion»");
}
const sacar = () => act(async () => boton(t("gui3.sacar"))!.click());

afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Guiones · «Sacar el guion» (un botón)", () => {
  it("elegir el vídeo lleva al paso 2 con su foto; pide la vista previa con accion texto y «Cancelar» no gasta", async () => {
    await montar();
    expect(caja.querySelector('[aria-current="step"]')?.textContent).toContain(t("gui3.paso2"));
    expect(caja.querySelector(`img[src="${VIDEO.fotograma_url}"]`)).not.toBeNull();
    expect(caja.textContent).toContain(t("gui3.sacar_coste"));
    await sacar();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    expect(llamadas.find((l) => l.url === VISTA)).toMatchObject({ metodo: "POST", cuerpo: { accion: "texto" } });
    expect(dialogo()!.textContent).toContain(t("b.comp2.credito_uno"));
    await act(async () => boton(t("b.comp2.cancelar"), dialogo()!)!.click());
    await esperar(() => !dialogo() && !boton(t("gui3.sacar"))!.disabled, "que se cierre la caja");
    expect(llamadas.some((l) => l.url === CONTENIDO || l.url === "/api/estructuras" && l.metodo === "POST")).toBe(false);
    nuncaBaja();
  });

  it("al confirmar manda el token, extrae, escribe con el tema sugerido y abre el guion en el paso 3; nunca baja el reel", async () => {
    await montar();
    await sacar();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    await act(async () => boton(t("b.comp2.v_si"), dialogo()!)!.click());
    await esperar(() => (caja.querySelector("#gui3-texto") as HTMLTextAreaElement | null)?.value === "Tu guion nuevo", "el guion en el paso 3");
    expect(llamadas.find((l) => l.url === CONTENIDO)).toMatchObject({ metodo: "POST", cuerpo: { accion: "texto", confirmar: true, token_confirmacion: "TOK" } });
    expect(llamadas.find((l) => l.url === "/api/estructuras" && l.metodo === "POST")!.cuerpo).toEqual({ video_competencia_id: "V1" });
    expect(llamadas.find((l) => l.url === "/api/guiones" && l.metodo === "POST")!.cuerpo).toEqual({ estructura_id: "E1", tema: "Vender más" });
    expect(caja.querySelector('[aria-current="step"]')?.textContent).toContain(t("gui3.paso3"));
    nuncaBaja();
  });

  it("tras «Sí», con el botón desactivado, el foco va a las fases (no se pierde) y se ven las tres", async () => {
    await montar({ contenido: () => new Promise<Response>(() => {}) });
    await sacar();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    await act(async () => boton(t("b.comp2.v_si"), dialogo()!)!.click());
    await esperar(() => !dialogo(), "que se cierre la caja");
    expect(boton(t("gui3.sacando"))!.disabled).toBe(true);
    const fases = caja.querySelector('ol[role="status"]');
    expect(fases?.textContent).toContain(t("gui3.fase_transcribir"));
    expect(fases?.textContent).toContain(t("gui3.fase_guion"));
    expect(fases?.querySelector(".paso.va")?.textContent).toContain(t("gui3.fase_transcribir"));
    expect(document.activeElement).toBe(fases);
  });

  it("de: pie enseña el aviso con enlace a Competencia y no extrae", async () => {
    await montar({ previa: { ...PREVIA, coste_creditos: 0, token_confirmacion: undefined }, contenido: () => json({ de: "pie" }) });
    await sacar();
    await esperar(() => caja.textContent?.includes(t("b.comp2.v_pie").slice(0, 30)), "el aviso del pie");
    expect(dialogo(), "sin gasto no hay caja").toBeNull();
    expect(llamadas.find((l) => l.url === CONTENIDO)!.cuerpo).toEqual({ accion: "texto" });
    expect(caja.querySelector('[role="status"] a[href="/competencia"]')).not.toBeNull();
    expect(llamadas.some((l) => l.url === "/api/estructuras" && l.metodo === "POST")).toBe(false);
    nuncaBaja();
  });

  it("sin_conexion enseña Reintentar (regla 22) y el fallo se queda a la vista", async () => {
    await montar({ contenido: () => json({ error: { codigo: "sin_conexion", mensaje: "Sin conexión a internet." } }, 503) });
    await sacar();
    await esperar(() => dialogo(), "la caja de confirmar el gasto");
    await act(async () => boton(t("b.comp2.v_si"), dialogo()!)!.click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el fallo");
    expect(boton(t("app.reintentar"))).not.toBeNull();
    await act(async () => { await new Promise((r) => setTimeout(r, 100)); });
    expect(caja.querySelector('[role="alert"]'), "sigue a la vista").not.toBeNull();
    nuncaBaja();
  });

  it("ya transcrito: no pide gasto, dice que es gratis y usa el tema escrito", async () => {
    await montar({ transcripcion: "Ya tiene texto" });
    expect(caja.textContent).toContain(t("gui3.sacar_gratis"));
    const tema = caja.querySelector("#gui3-tema") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tema, "Mi tema");
      tema.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await sacar();
    await esperar(() => caja.querySelector("#gui3-texto"), "el guion");
    expect(llamadas.some((l) => l.url === VISTA || l.url === CONTENIDO)).toBe(false);
    expect(llamadas.find((l) => l.url === "/api/guiones" && l.metodo === "POST")!.cuerpo).toEqual({ estructura_id: "E1", tema: "Mi tema" });
  });

  it("Claude sin conectar al escribir: aviso con enlace a Ajustes", async () => {
    await montar({ transcripcion: "Ya tiene texto", guion: () => json({ error: { codigo: "claude_no_conectado", mensaje: "x" } }, 409) });
    await sacar();
    await esperar(() => caja.querySelector('[role="alert"] a[href="/ajustes"]'), "el enlace a Ajustes");
  });
});
