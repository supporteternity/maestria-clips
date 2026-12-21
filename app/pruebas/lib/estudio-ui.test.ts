// @vitest-environment jsdom
// F8 (Versiones v2): el estudio (?clip=<id>&estudio=1): vídeo Antes/Después, línea de tiempo con los cortes, control de
// calidad, chat con Claude, sugerencias (las gratis por /cambios), historial y errores. En jsdom con fetch falso: sin red,
// sin app y sin Claude. Contrato: diseño 2026-12-13 §7–§9 (y el que nos pasó el carril A).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Vars = Record<string, string | number>;
const ES = (k: Parameters<typeof traducir>[1], v?: Vars) => traducir("es", k, v);
const EN = (k: Parameters<typeof traducir>[1], v?: Vars) => traducir("en", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const NO = (url: string) => json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);

const AHORA = new Date().toISOString();
const ed = (o: Record<string, unknown>) => ({ padre_id: null, origen: "estilo", pedido: null, estado: "hecha", clip_id: null, estilo: null, trabajo_id: null, creado_en: "2026-12-13T10:00:00Z", ...o });

function datosEstudio() {
  return {
    clip_origen_id: "c0",
    ediciones: [
      ed({ id: "E1", numero: 1, clip_id: "c1", estilo: { id: "S1", nombre: "Maestria" } }),
      ed({ id: "E2", numero: 2, padre_id: "E1", origen: "chat", pedido: "Cambia la palabra del cierre a GRATIS", clip_id: "c2", creado_en: "2026-12-13T11:00:00Z", cambios: [{ op: "poner", clave: "cta.keyword", valor: "GRATIS" }, { op: "quitar_tramo", desde_s: 11.8, hasta_s: 12.4 }] }),
    ] as Record<string, unknown>[],
    chat: [
      { id: "M1", rol: "persona", texto: "Cambia la palabra del cierre a GRATIS", resultado: null, edicion_base_id: "E1", edicion_nueva_id: null, no_se_puede: [], creado_en: "2026-12-01T10:59:00Z" },
      { id: "M2", rol: "claude", texto: "Hecho. He cambiado la palabra del cierre.", resultado: "cambio", edicion_base_id: "E1", edicion_nueva_id: "E2", no_se_puede: [], creado_en: "2026-12-01T11:00:00Z" },
      { id: "M3", rol: "persona", texto: "Pon los subtítulos en amarillo", resultado: null, edicion_base_id: "E2", edicion_nueva_id: null, no_se_puede: [], creado_en: AHORA },
      { id: "M4", rol: "claude", texto: "Eso todavía no lo sé hacer.", resultado: "no_se_puede", edicion_base_id: "E2", edicion_nueva_id: null, no_se_puede: [{ que: "Subtítulos en amarillo", por_que: "Solo el color de la marca", alternativa: "Resaltar más palabras en verde" }], creado_en: AHORA },
    ] as Record<string, unknown>[],
  };
}
const DETALLE = {
  id: "E2", numero: 2, clip_origen_id: "c0", clip_id: "c2", estado: "hecha",
  editable: { "cta.keyword": "GRATIS", "cta.label": "Comenta", velocidad: 1.1, "captions.max_words": 3 },
  cortes: [
    { id: "c1", desde_clip: 12, hasta_clip: 12.6, desde_reel: 11.8, hasta_reel: 11.8 },
    { id: "c2", desde_clip: 0, hasta_clip: 1.5, desde_reel: null, hasta_reel: null },
  ],
  recorte: { inicio_s: 25, fin_s: 80, min_inicio_s: 15, max_fin_s: 82 },
  duracion_reel_s: 49,
  palabras: [{ i: 0, t: 0.2, fin: 0.5, w: "Ya" }],
  calidad: {
    semaforo: "ambar",
    medidas: [
      { id: "silencios", valor: 0.3, estado: "verde", texto_es: "Sin silencios de más de 0,35 s", texto_en: "No silences over 0.35 s", arreglo_es: "" },
      { id: "gancho", valor: 0, estado: "rojo", texto_es: "Sin texto de gancho en los primeros 3 s", texto_en: "No hook text in the first 3 s", arreglo_es: "Pon un texto de gancho en los 3 primeros segundos" },
      { id: "duracion", valor: 49, estado: "ambar", texto_es: "Duración 49 s (mejor menos de 45)", texto_en: "Length 49 s (better under 45)", arreglo_es: "Déjalo por debajo de 45 s" },
    ],
  },
  video: "/api/clips/c2/video", poster: null,
};
const CLIPS = [
  { id: "c0", bruto_id: "B1", inicio_s: 25, fin_s: 80, puntuacion: 0.77, creado_en: "2026-12-13T09:00:00Z", estado: "sin_versiones" },
  { id: "c1", bruto_id: "B1", inicio_s: 25, fin_s: 80, puntuacion: null, creado_en: "2026-12-13T10:00:00Z", estado: "sin_versiones" },
  { id: "c2", bruto_id: "B1", inicio_s: 25, fin_s: 80, puntuacion: null, creado_en: "2026-12-13T11:00:00Z", estado: "sin_versiones" },
];

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string, vueltas = 200) {
  for (let i = 0; i < vueltas; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const botonQueEmpieza = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
const porEtiqueta = (etq: string) => caja.querySelector<HTMLElement>(`[aria-label="${etq}"]`);
function escribir(campo: HTMLTextAreaElement | HTMLInputElement, valor: string) {
  const proto = campo instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(campo, valor);
  campo.dispatchEvent(new Event("input", { bubbles: true }));
}

interface Llamada { url: string; metodo: string; cuerpo: unknown }
let llamadas: Llamada[] = [];
let estudio = datosEstudio();
let clips = [...CLIPS];
let trabajo: Record<string, unknown> = {};

function api(extra: (url: string, metodo: string, cuerpo: unknown) => Response | null = () => null) {
  return vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? "GET";
    const cuerpo = init?.body ? JSON.parse(String(init.body)) : undefined;
    llamadas.push({ url, metodo, cuerpo });
    const r = extra(url, metodo, cuerpo);
    if (r) return r;
    if (url === "/api/clips") return json({ clips });
    if (url === "/api/estilos") return json({ estilos: [] });
    if (/^\/api\/clips\/[^/]+\/ediciones$/.test(url)) return json(estudio);
    if (url.startsWith("/api/ediciones/") && metodo === "GET") return json({ ...DETALLE, id: url.split("/")[3] });
    if (url.startsWith("/api/trabajos/")) return json(trabajo);
    if (url.endsWith("/versiones")) return json({ versiones: [] });
    if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
    return NO(url);
  });
}

async function pintar(url: string, f: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", f);
  window.history.replaceState(null, "", url);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones))));
}
const hilo = () => caja.querySelector<HTMLElement>('[role="log"]');
const listo = () => esperar(() => hilo() && caja.textContent?.includes("Eso todavía no lo sé hacer."), "el estudio con su hilo");
const enviados = (fin: string, metodo = "POST") => llamadas.filter((l) => l.url.endsWith(fin) && l.metodo === metodo);

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  llamadas = [];
  estudio = datosEstudio();
  clips = [...CLIPS];
  trabajo = { id: "T9", tipo: "reelkit", estado: "en_curso", progreso: 0.45, paso: "renderizando el reel", resultado: null };
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("Estudio: vídeo Antes / Después", () => {
  it("Después = la edición elegida; Antes = su padre", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    const video = () => caja.querySelector<HTMLVideoElement>(".v2-reproductor video")!;
    expect(video().getAttribute("src")).toBe("/api/clips/c2/video");
    const despues = boton(ES("v2.est.despues", { n: 2 }))!;
    expect(despues.getAttribute("aria-pressed")).toBe("true");
    await act(async () => boton(ES("v2.est.antes", { n: 1 }))!.click());
    expect(video().getAttribute("src")).toBe("/api/clips/c1/video");
    expect(caja.querySelector(".v2-reproductor")!.textContent).toContain(ES("v2.est.etq_antes"));
  });

  it("la primera edición compara con el clip original", async () => {
    await pintar("/versiones?clip=c1&estudio=1", api());
    await listo();
    await act(async () => boton(ES("v2.est.antes_original"))!.click());
    expect(caja.querySelector(".v2-reproductor video")!.getAttribute("src")).toBe("/api/clips/c0/video");
  });

  it("sin la ruta de ediciones (404): aviso amable y volver al clip", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url) => (url.endsWith("/ediciones") ? NO(url) : null)));
    await esperar(() => caja.textContent?.includes(ES("v2.est.sin_api")), "el aviso");
    await act(async () => boton(ES("v2.volver_clip"))!.click());
    expect(window.location.search).toBe("?clip=c2");
  });

  it("un clip sin ediciones: primero hay que editarlo con un estilo", async () => {
    estudio = { clip_origen_id: "c0", ediciones: [], chat: [] };
    await pintar("/versiones?clip=c0&estudio=1", api());
    await esperar(() => caja.textContent?.includes(ES("v2.est.sin_edicion")), "el aviso");
  });
});

describe("Estudio: chat", () => {
  it("historial accesible (role=log, aria-live), con la lista de cambios, «Edición N lista» y «No se puede todavía» con su alternativa", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    const h = hilo()!;
    expect(h.getAttribute("aria-live")).toBe("polite");
    expect(h.textContent).toContain("Cambia la palabra del cierre a GRATIS");
    expect(h.textContent).toContain(ES("v2.est.edicion_lista", { n: 2 }));
    expect(h.textContent).toContain(ES("v2.cambio.cta.keyword"));
    expect(h.textContent).toContain("GRATIS");
    expect(h.textContent).toContain("11,8 s → 12,4 s");
    expect(h.textContent).toContain(ES("v2.est.no_se_puede"));
    expect(h.textContent).toContain("Resaltar más palabras en verde");
    // Barra de la terminal: edición que se ve y contador del día (los 1 mensajes de hoy de la persona, de 40).
    expect(caja.querySelector(".terminal .barra-t")!.textContent).toContain(ES("chat3.edicion_hoy", { n: 2, h: 1, m: 40 }));
    // Lo tuyo con «›» (clase tu), los cambios como líneas «✓ …» y la introducción con lo que de verdad se puede tocar.
    expect(h.querySelector(".tu")!.textContent).toContain("Cambia la palabra del cierre a GRATIS");
    expect([...h.querySelectorAll(".hecho")].map((x) => x.textContent)).toContain(`✓ ${ES("v2.cambio.cta.keyword")}: GRATIS`);
    // Criterio 4 (front fácil): la introducción en dos líneas cortas.
    const intro = h.querySelector(".claude")!;
    expect(intro.textContent).toBe(ES("edi3.chat_intro1") + ES("edi3.chat_intro2"));
    expect(intro.querySelectorAll("br").length).toBe(1);
    expect(caja.textContent).toContain(ES("v2.est.suscripcion"));
  });

  it("«Deshacer» vuelve a la edición padre (nada se borra)", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    await act(async () => porEtiqueta(ES("v2.est.deshacer_aria", { n: 2, padre: 1 }))!.click());
    expect(window.location.search).toBe("?clip=c1&estudio=1");
    expect(caja.textContent).toContain(ES("v2.est.vuelves", { n: 1, m: 2 }));
  });

  it("caja de texto 1–500 con contador; Enviar manda el texto, sale «renderizando» encima del vídeo, y al terminar pasa sola a la nueva", { timeout: 20000 }, async () => {
    const f = api((url, metodo) => {
      if (url === "/api/ediciones/E2/chat" && metodo === "POST") {
        estudio.ediciones.push(ed({ id: "E3", numero: 3, padre_id: "E2", origen: "chat", pedido: "Quita el silencio", estado: "en_cola", trabajo_id: "T9", creado_en: AHORA }));
        estudio.chat.push(
          { id: "M5", rol: "persona", texto: "Quita el silencio", resultado: null, edicion_base_id: "E2", edicion_nueva_id: null, no_se_puede: [], creado_en: AHORA },
          { id: "M6", rol: "claude", texto: "Listo, he quitado 0,6 s.", resultado: "cambio", edicion_base_id: "E2", edicion_nueva_id: "E3", no_se_puede: [], creado_en: AHORA },
        );
        return json({ mensaje_id: "M6", respuesta: "Listo, he quitado 0,6 s.", edicion_id: "E3", trabajo_id: "T9", no_se_puede: [] });
      }
      return null;
    });
    await pintar("/versiones?clip=c2&estudio=1", f);
    await listo();
    const campo = caja.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${ES("v2.est.caja_aria")}"]`)!;
    const enviar = boton(ES("v2.est.enviar"))!;
    expect(enviar.disabled).toBe(true);
    await act(async () => escribir(campo, "x".repeat(501)));
    expect(enviar.disabled).toBe(true);
    expect(caja.textContent).toContain(ES("v2.est.contador", { n: 501 }));
    await act(async () => escribir(campo, "Quita el silencio"));
    expect(enviar.disabled).toBe(false);
    await act(async () => enviar.click());
    expect(enviados("/api/ediciones/E2/chat")[0].cuerpo).toEqual({ texto: "Quita el silencio" });
    await esperar(() => caja.textContent?.includes("Listo, he quitado 0,6 s."), "la respuesta");
    // El foco va al mensaje nuevo de Claude.
    await esperar(() => document.activeElement?.textContent?.includes("Listo, he quitado 0,6 s."), "el foco en la respuesta");
    // Renderizando la 3 encima del vídeo; se sigue viendo la 2 y no se puede mandar otro.
    await esperar(() => caja.querySelector(".v2-estado-render")?.textContent?.includes(ES("v2.est.renderizando", { n: 3 })), "la capa de render");
    expect(caja.querySelector(".v2-reproductor video")!.getAttribute("src")).toBe("/api/clips/c2/video");
    expect(boton(ES("v2.est.enviar"))!.disabled).toBe(true);
    // Termina: la edición 3 da el clip c3, que pasa a ser el elegido.
    clips = [...CLIPS, { id: "c3", bruto_id: "B1", inicio_s: 25, fin_s: 80, puntuacion: null, creado_en: AHORA, estado: "sin_versiones" }];
    estudio.ediciones[2] = { ...estudio.ediciones[2], estado: "hecha", clip_id: "c3" };
    trabajo = { id: "T9", tipo: "reelkit", estado: "hecho", progreso: 1, paso: null, resultado: { datos: { clip_id: "c3" } } };
    await esperar(() => window.location.search === "?clip=c3&estudio=1", "el salto a la edición nueva", 400);
    await esperar(() => caja.querySelector(".v2-reproductor video")?.getAttribute("src") === "/api/clips/c3/video" && !caja.querySelector(".v2-estado-render"), "el vídeo nuevo");
  });

  it("en vivo: pide text/event-stream y enseña las fases según llegan (leyendo, texto de Claude, aplicando, renderizando N %)", { timeout: 20000 }, async () => {
    const codificador = new TextEncoder();
    let empujar!: (e: Record<string, unknown>) => void;
    let cerrar!: () => void;
    const f = api((url, metodo) => {
      if (url !== "/api/ediciones/E2/chat" || metodo !== "POST") return null;
      const flujo = new ReadableStream<Uint8Array>({
        start(c) {
          empujar = (e) => c.enqueue(codificador.encode(`data: ${JSON.stringify(e)}\n\n`));
          cerrar = () => c.close();
        },
      });
      return new Response(flujo, { headers: { "content-type": "text/event-stream" } });
    });
    await pintar("/versiones?clip=c2&estudio=1", f);
    await listo();
    await act(async () => escribir(caja.querySelector("textarea")!, "Subtítulos de 2 en 2"));
    // Enter envía (Mayús + Enter no).
    await act(async () => caja.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })));
    expect(enviados("/chat")).toHaveLength(0);
    await act(async () => caja.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(enviados("/chat")).toHaveLength(1);
    const ultimaVa = () => [...hilo()!.querySelectorAll(".va")].pop()?.textContent;
    await act(async () => empujar({ fase: "leyendo" }));
    await esperar(() => ultimaVa() === ES("chat3.leyendo"), "leyendo");
    expect([...hilo()!.querySelectorAll(".tu")].pop()!.textContent).toContain("Subtítulos de 2 en 2");
    await act(async () => empujar({ fase: "texto", texto: "Vale: subo los subtítulos" }));
    await esperar(() => hilo()!.textContent?.includes("Vale: subo los subtítulos"), "el texto de Claude");
    await act(async () => empujar({ fase: "aplicando" }));
    await esperar(() => ultimaVa() === ES("chat3.aplicando"), "aplicando");
    expect(hilo()!.textContent).toContain("Vale: subo los subtítulos");
    estudio.ediciones.push(ed({ id: "E3", numero: 3, padre_id: "E2", origen: "chat", estado: "en_cola", trabajo_id: "T9", creado_en: AHORA }));
    await act(async () => empujar({ fase: "fin", status: 200, cuerpo: { mensaje_id: "M6", respuesta: "Vale", edicion_id: "E3", trabajo_id: "T9", no_se_puede: [] } }));
    await act(async () => empujar({ fase: "render", numero: 3, progreso: 0.35 }));
    await esperar(() => ultimaVa() === ES("chat3.renderizando", { n: 3, p: 35 }), "renderizando 35 %");
    await act(async () => {
      empujar({ fase: "lista", numero: 3 });
      cerrar();
    });
    await esperar(() => ultimaVa() !== ES("chat3.renderizando", { n: 3, p: 35 }), "fin del render en vivo");
    expect(new Headers((f.mock.calls.find((c) => String(c[0]).endsWith("/chat"))![1] as RequestInit).headers).get("accept")).toBe("text/event-stream");
  });

  it("al recargar con una edición en marcha, enseña «renderizando» con su trabajo", async () => {
    estudio.ediciones.push(ed({ id: "E3", numero: 3, padre_id: "E2", origen: "chat", estado: "en_curso", trabajo_id: "T9", creado_en: AHORA }));
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    await esperar(() => caja.querySelector(".v2-estado-render")?.textContent?.includes(ES("v2.est.renderizando", { n: 3 })), "la capa");
    expect(caja.querySelector(".v2-estado-render")!.textContent).toContain(ES("v2.est.mientras", { n: 2 }));
  });

  const ERRORES: [string, number, Record<string, unknown>, (t: string) => void][] = [
    ["tope_chat", 429, { tope: 40, reinicia_en: new Date(2026, 11, 14, 0, 0).toISOString() }, (t) => expect(t).toContain(ES("v2.err.tope_chat", { tope: 40, hora: "00:00" }))],
    ["chat_en_curso", 409, {}, (t) => expect(t).toContain(ES("v2.err.chat_en_curso"))],
    ["claude_no_conectado", 409, {}, (t) => expect(t).toContain(ES("v2.err.claude_no_conectado"))],
    ["cambio_invalido", 422, { motivos: [{ indice: 0, motivo: "Estas palabras no salen en el Reel: «hola»." }] }, (t) => {
      expect(t).toContain(ES("v2.err.cambio_invalido"));
      expect(t).toContain("Estas palabras no salen en el Reel");
    }],
    ["respuesta_invalida", 502, {}, (t) => expect(t).toContain(ES("v2.err.respuesta_invalida"))],
    ["sin_conexion", 503, {}, (t) => expect(t).toContain(ES("v2.err.sin_conexion"))],
    ["datos_invalidos", 400, {}, (t) => expect(t).toContain("Mensaje de la API")],
  ];
  for (const [codigo, estado, extra, comprobar] of ERRORES)
    it(`error ${estado} ${codigo}: mensaje claro, el texto se queda en la caja`, async () => {
      await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/chat") && metodo === "POST" ? json({ error: { codigo, mensaje: "Mensaje de la API", ...extra } }, estado) : null)));
      await listo();
      const campo = caja.querySelector<HTMLTextAreaElement>("textarea")!;
      await act(async () => escribir(campo, "Hazlo más corto"));
      await act(async () => boton(ES("v2.est.enviar"))!.click());
      await esperar(() => caja.querySelector('[role="alert"]'), "el error");
      comprobar(caja.querySelector('[role="alert"]')!.textContent ?? "");
      expect(campo.value).toBe("Hazlo más corto");
      if (codigo === "tope_chat") expect(caja.textContent).toContain(ES("chat3.edicion_hoy", { n: 2, h: 1, m: 40 }));
    });

  it("409 edicion_en_curso con trabajo: avisa y sigue ese render", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/chat") && metodo === "POST" ? json({ error: { codigo: "edicion_en_curso", mensaje: "x", trabajo_id: "T9" } }, 409) : null)));
    await listo();
    await act(async () => escribir(caja.querySelector("textarea")!, "Otro cambio"));
    await act(async () => boton(ES("v2.est.enviar"))!.click());
    await esperar(() => caja.querySelector(".v2-estado-render"), "la capa de render");
    expect(caja.querySelector('[role="alert"]')!.textContent).toContain(ES("v2.err.edicion_en_curso"));
  });
});

describe("Estudio: sugerencias", () => {
  it("«Un poco más rápido» va por /cambios sin Claude (velocidad + 0,07)", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/cambios") && metodo === "POST" ? json({ edicion_id: "E3", trabajo_id: "T9" }, 202) : null)));
    await listo();
    await esperar(() => !botonQueEmpieza(ES("v2.est.sug.rapido"))?.disabled, "el botón");
    await act(async () => botonQueEmpieza(ES("v2.est.sug.rapido"))!.click());
    expect(enviados("/api/ediciones/E2/cambios")[0].cuerpo).toEqual({ cambios: [{ op: "poner", clave: "velocidad", valor: 1.17 }] });
    expect(enviados("/chat")).toHaveLength(0);
    await esperar(() => caja.querySelector(".v2-estado-render"), "la capa de render");
  });

  it("«Cambia la palabra del cierre» pide la palabra y manda poner cta.keyword", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/cambios") && metodo === "POST" ? json({ sin_cambios: true }) : null)));
    await listo();
    await act(async () => botonQueEmpieza(ES("v2.est.sug.palabra"))!.click());
    const campo = caja.querySelector<HTMLInputElement>("#v2-est-palabra")!;
    expect(document.activeElement).toBe(campo);
    expect(campo.value).toBe("GRATIS");
    await act(async () => escribir(campo, "  LISTA "));
    await act(async () => boton(ES("v2.est.palabra_poner"))!.click());
    expect(enviados("/cambios")[0].cuerpo).toEqual({ cambios: [{ op: "poner", clave: "cta.keyword", valor: "LISTA" }] });
    await esperar(() => caja.textContent?.includes(ES("v2.est.sin_cambios")), "el aviso de sin cambios");
  });

  it("las que necesitan criterio mandan su texto al chat", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/chat") && metodo === "POST" ? json({ mensaje_id: "M9", respuesta: "Hecho", no_se_puede: [] }) : null)));
    await listo();
    await act(async () => botonQueEmpieza(ES("v2.est.sug.gancho"))!.click());
    expect(enviados("/chat")[0].cuerpo).toEqual({ texto: ES("v2.est.sug.gancho") });
    for (const k of ["v2.est.sug.silencios", "v2.est.sug.resaltar"] as const) expect(botonQueEmpieza(ES(k))).not.toBeNull();
    // Sin min_fin_s en el recorte no se sabe si cabe: «Déjalo en 40 s» no se ofrece.
    expect(botonQueEmpieza(ES("v2.est.sug.40"))).toBeNull();
    expect(enviados("/chat")).toHaveLength(1);
  });
});

describe("Estudio: revisión v2", () => {
  it("«Déjalo en 40 s» es GRATIS: manda por /cambios un recorte por el final (49 s → ~40 s a 1,1×)", async () => {
    const det = { ...DETALLE, recorte: { ...DETALLE.recorte, min_fin_s: 70 } };
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/cambios") && metodo === "POST" ? json({ edicion_id: "E3", trabajo_id: "T9" }, 202) : url.startsWith("/api/ediciones/") && metodo === "GET" ? json(det) : null)));
    await listo();
    await esperar(() => botonQueEmpieza(ES("v2.est.sug.40")), "el botón de 40 s");
    const b = botonQueEmpieza(ES("v2.est.sug.40"))!;
    expect(b.textContent).toContain(ES("v2.est.gratis"));
    await act(async () => b.click());
    expect(enviados("/cambios")[0].cuerpo).toEqual({ cambios: [{ op: "recorte", inicio_s: 25, fin_s: 70.1 }] });
    expect(enviados("/chat")).toHaveLength(0);
  });

  it("el contador «Hoy N de M» sale de hoy { usados, tope } de la API (por marca), no del chat de este clip", async () => {
    estudio = { ...datosEstudio(), hoy: { usados: 17, tope: 30 } } as ReturnType<typeof datosEstudio>;
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    expect(caja.textContent).toContain(ES("chat3.edicion_hoy", { n: 2, h: 17, m: 30 }));
  });

  it("Claude sin cambios ni «no se puede» (pide aclarar): sin el chip «No se puede todavía»", async () => {
    estudio = datosEstudio();
    estudio.chat[3] = { ...estudio.chat[3], texto: "¿Qué trozo exactamente?", resultado: "no_se_puede", no_se_puede: [] }; // mensaje viejo: resultado no_se_puede con la lista vacía
    estudio.chat.push({ id: "M5", rol: "claude", texto: "Eso todavía no lo sé hacer.", resultado: "cambio", edicion_base_id: "E2", edicion_nueva_id: null, no_se_puede: [], creado_en: AHORA });
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    expect(caja.textContent).toContain("¿Qué trozo exactamente?");
    expect(hilo()!.textContent).not.toContain(ES("v2.est.no_se_puede"));
  });

  it("en inglés: los motivos del 422 salen de motivo_en y los mensajes «invalido» del servidor, de textos", async () => {
    localStorage.setItem("mclips_idioma", "en");
    estudio = datosEstudio();
    estudio.chat.push({ id: "M5", rol: "claude", texto: "Claude ha propuesto un cambio que no se puede hacer. No se ha tocado nada.", resultado: "invalido", edicion_base_id: "E2", edicion_nueva_id: null, no_se_puede: [], creado_en: AHORA });
    const fallo = json({ error: { codigo: "cambio_invalido", mensaje: "x", mensaje_en: "x", motivos: [{ indice: 0, motivo: "Estas palabras no salen", motivo_en: "These words are not in the Reel" }] } }, 422);
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/chat") && metodo === "POST" ? fallo : null)));
    await listo();
    expect(hilo()!.textContent).toContain(EN("v2.est.claude_invalido"));
    expect(hilo()!.textContent).not.toContain("No se ha tocado nada");
    await act(async () => botonQueEmpieza(EN("v2.est.sug.gancho"))!.click());
    await esperar(() => caja.querySelector('[role="alert"]'), "el error");
    expect(caja.querySelector('[role="alert"]')!.textContent).toContain("These words are not in the Reel");
    expect(caja.querySelector('[role="alert"]')!.textContent).not.toContain("Estas palabras");
  });
});

describe("Estudio: línea de tiempo y calidad", () => {
  it("pulsar un corte → confirmar → recuperar_tramo por /cambios", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/cambios") && metodo === "POST" ? json({ edicion_id: "E3", trabajo_id: "T9" }, 202) : null)));
    await listo();
    await esperar(() => caja.querySelectorAll(".v2-corte").length === 2, "los cortes");
    const c1 = porEtiqueta(ES("v2.est.corte_aria", { desde: "11,8", hasta: "11,8" }))!;
    expect(c1.style.left).toBe("24.082%"); // 11,8 / 49 s del Reel
    expect(porEtiqueta(ES("v2.est.corte_borde_inicio", { desde: "0", hasta: "1,5" }))).not.toBeNull();
    await act(async () => c1.click());
    const dialogo = caja.querySelector('[role="alertdialog"]')!;
    // En el reloj del Reel el trozo mide 0 (11,8 a 11,8): la pregunta usa el del clip, como la etiqueta.
    expect(dialogo.textContent).toContain(ES("v2.est.recuperar_pregunta", { desde: "12", hasta: "12,6" }));
    await act(async () => boton(ES("v2.est.recuperar"))!.click());
    expect(enviados("/cambios")[0].cuerpo).toEqual({ cambios: [{ op: "recuperar_tramo", id: "c1" }] });
  });

  it("Escape cancela la confirmación sin mandar nada", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    await esperar(() => caja.querySelectorAll(".v2-corte").length === 2, "los cortes");
    await act(async () => (caja.querySelector(".v2-corte") as HTMLButtonElement).click());
    await act(async () => caja.querySelector('[role="alertdialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(caja.querySelector('[role="alertdialog"]')).toBeNull();
    expect(enviados("/cambios")).toHaveLength(0);
  });

  it("semáforo con sus medidas y «Pedir a Claude que lo arregle» con los arreglos de lo que no está en verde", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api((url, metodo) => (url.endsWith("/chat") && metodo === "POST" ? json({ mensaje_id: "M9", respuesta: "Hecho", no_se_puede: [] }) : null)));
    await listo();
    await esperar(() => caja.textContent?.includes("Sin texto de gancho en los primeros 3 s"), "las medidas");
    expect(caja.textContent).toContain(ES("v2.est.verdes", { n: 1, m: 3 }));
    await act(async () => boton(ES("v2.est.arreglar"))!.click());
    const texto = (enviados("/chat")[0].cuerpo as { texto: string }).texto;
    expect(texto).toContain("Pon un texto de gancho en los 3 primeros segundos");
    expect(texto).toContain("Déjalo por debajo de 45 s");
  });

  it("en inglés, las medidas salen en inglés", async () => {
    localStorage.setItem("mclips_idioma", "en");
    await pintar("/versiones?clip=c2&estudio=1", api());
    await esperar(() => caja.textContent?.includes("No hook text in the first 3 s"), "las medidas en inglés");
    expect(caja.textContent).not.toContain("Sin texto de gancho");
    expect(caja.textContent).toContain(EN("v2.est.suscripcion"));
  });
});

describe("Estudio: historial", () => {
  it("saltar entre ediciones y «Crear versiones de la ed. N» lleva a la vista del clip de esa edición", async () => {
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    const lista = [...caja.querySelectorAll<HTMLButtonElement>(".v2-historial button")];
    expect(lista.map((b) => b.querySelector(".v2-n")?.textContent)).toEqual(["2", "1"]);
    expect(lista[0].getAttribute("aria-current")).toBe("true");
    await act(async () => lista[1].click());
    expect(window.location.search).toBe("?clip=c1&estudio=1");
    await esperar(() => boton(ES("v2.est.crear_versiones", { n: 1 })), "el botón de la ed. 1");
    await act(async () => boton(ES("v2.est.crear_versiones", { n: 1 }))!.click());
    expect(window.location.search).toBe("?clip=c1");
  });
});

describe("Estudio: historial (revisión del recorrido)", () => {
  it("una edición de cambio directo no dice «Con el estilo…» aunque herede el estilo; solo origen «estilo» lo dice", async () => {
    estudio = datosEstudio();
    estudio.ediciones.push(ed({ id: "E3", numero: 3, padre_id: "E2", origen: "cambio_directo", clip_id: "c3", estilo: { id: "S1", nombre: "Maestria" }, creado_en: "2026-12-13T12:00:00Z" }));
    await pintar("/versiones?clip=c2&estudio=1", api());
    await listo();
    const historial = caja.querySelector(".v2-historial")!;
    const filas = [...historial.querySelectorAll("li")].map((li) => li.textContent ?? "");
    expect(filas.find((f) => f.startsWith("3"))).toContain(ES("v2.est.directo"));
    expect(filas.find((f) => f.startsWith("3"))).not.toContain(ES("v2.historial_estilo", { estilo: "Maestria" }));
    expect(filas.find((f) => f.startsWith("1"))).toContain(ES("v2.historial_estilo", { estilo: "Maestria" }));
  });
});
