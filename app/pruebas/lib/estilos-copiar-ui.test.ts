// @vitest-environment jsdom
// Front fácil, Fase 5 (maqueta v3, V.estilos): «Copia el estilo de un reel viral» en 3 pasos. 1) enlace → caja de gasto
// (CConfirmarGasto, 1 crédito) → trabajo; 2) fases visibles con el paso real del trabajo y la prueba en tu vídeo más
// reciente (muestra + validar, sola); 3) comparar: original y tu vídeo, interruptor y lo que se copió. Todo con fetch falso:
// nunca se gasta un crédito.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilos } from "@/componentes/EEstilos";
import { enlaceUsar } from "@/componentes/EDetalleEstilo";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

const ORIGEN = {
  url: "https://www.instagram.com/reel/ABC/",
  copiado: [{ que: "Subtítulos de 2 palabras", tiempo_s: 1 }],
  aproximado: [{ que: "Letra", como: "Montserrat", tiempo_s: null }],
  no_copiado: [{ que: "Planos", por_que: "son de otro creador", tiempo_s: null }],
};
const PREVIA = { que_pasara: "Se pedirá el Reel…", coste_creditos: 1, avisos: [], token_confirmacion: "conf_1", requiere_confirmacion_extra: false };

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; metodo: string; cuerpo: unknown }[];
let analisis: object[];
let estadoEstilo: string;

function falso({ conVideos = true, primeraFalla = false } = {}) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? "GET";
    pedidos.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === "/api/estilos/carpetas") return json({ central: false, carpetas: [], rotos: [], puede: {} });
    if (url === "/api/estilos") {
      const copiado = pedidos.some((p) => p.url === "/api/estilos/enlace" && p.metodo === "POST");
      return json({ estilos: copiado ? [{ id: "NUEVO", nombre: "Hormozi", motor: "reelkit", estado: estadoEstilo, validado_en: null, creado_en: "x", origen: ORIGEN, tiene_muestra: primeraFalla || estadoEstilo === "validado" }] : [] });
    }
    if (url === "/api/estilos/enlace/vista-previa") return json(PREVIA);
    if (url === "/api/estilos/enlace") return json({ trabajo_id: "T1", estilo_id: "NUEVO" }, 202);
    // Navegador 21-dic: la prueba la encola el servidor al acabar (resultado.datos.validacion_trabajo_id); la pantalla la sigue.
    const datos = { estilo_id: "NUEVO", nombre: "Hormozi", ...(conVideos ? { validacion_trabajo_id: primeraFalla ? "T0" : "T2" } : {}) };
    if (url === "/api/trabajos/T1") return json(analisis.shift() ?? { id: "T1", tipo: "estilo_enlace", estado: "hecho", progreso: 1, paso: "terminado", resultado: { datos } });
    if (url === "/api/clips") return json({ clips: conVideos ? [{ id: "C1", bruto_id: "B1", inicio_s: 0, fin_s: 10 }] : [] });
    if (url === "/api/brutos") return json({ brutos: conVideos ? [{ id: "B1", nombre: "Mi bruto", transcripcion_ruta: "x" }] : [] });
    if (url === "/api/estilos/NUEVO/muestra") return json({ estilo: { id: "NUEVO" } });
    if (url === "/api/estilos/NUEVO/validar") return json({ trabajo_id: "T2" }, 202);
    if (url === "/api/trabajos/T0") return json({ id: "T0", tipo: "reelkit", estado: "fallido", progreso: 1, paso: "terminado", resultado: { error: { codigo: "x", mensaje: "falló el render" } } });
    if (url === "/api/trabajos/T2") {
      // Con primeraFalla, la prueba nueva sigue en marcha la primera vez: el aviso se tiene que ir ya al pulsar.
      if (primeraFalla && pedidos.filter((p) => p.url === url).length === 1) return json({ id: "T2", tipo: "reelkit", estado: "en_curso", progreso: 0.5, paso: "render" });
      estadoEstilo = "validado";
      return json({ id: "T2", tipo: "reelkit", estado: "hecho", progreso: 1, paso: "terminado", resultado: {} });
    }
    if (url === "/api/estilos/NUEVO/ajustes") return json({ ajustes: { tam_subtitulos: 86, graficos: false, graficos_cada_s: 6, tipos: [], destacar: null, broll: false, broll_cada_s: 5, modo: metodo === "PUT" ? JSON.parse(String(init!.body)).modo : "identico" } });
    return json({});
  });
}

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 400; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
async function escribir(el: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const pasoActual = () => caja.querySelector(".est3-recorrido [aria-current=step]")?.textContent ?? "";

async function hastaConfirmar() {
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos))));
  await esperar(() => caja.querySelector("#enlace-url"), "el formulario");
  expect(pasoActual()).toContain(ES("est3.paso1"));
  await escribir(caja.querySelector("#enlace-url")!, "https://www.instagram.com/reel/ABC/");
  await escribir(caja.querySelector("#enlace-nombre")!, "Hormozi");
  await act(async () => caja.querySelector<HTMLButtonElement>("[data-enlace-coste]")!.click());
  await esperar(() => caja.querySelector("[data-confirmar-gasto]"), "la caja de gasto");
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  pedidos = [];
  estadoEstilo = "borrador";
  analisis = [
    { id: "T1", tipo: "estilo_enlace", estado: "en_curso", progreso: 0.3, paso: "transcribiendo", resultado: null },
  ];
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("«Usarlo en un vídeo» al volver de Editar", () => {
  it("con ?clip= en la dirección (vino de «Copiar el estilo» del paso 2) lleva el clip; sin él, solo el estilo", () => {
    window.history.replaceState(null, "", "/estilos?clip=c%207");
    expect(enlaceUsar("S1")).toBe("/versiones?estilo=S1&clip=c%207");
    window.history.replaceState(null, "", "/estilos");
    expect(enlaceUsar("S1")).toBe("/versiones?estilo=S1");
  });
});

describe("Copiar el estilo de un reel en 3 pasos", () => {
  it("cancelar en la caja de gasto no lanza nada", async () => {
    vi.stubGlobal("fetch", falso());
    await hastaConfirmar();
    expect(caja.querySelector("[data-confirmar-gasto]")!.textContent).toContain(ES("est3.confirmar_titulo"));
    await act(async () => boton(ES("b.comp2.cancelar"))!.click());
    expect(caja.querySelector("[data-confirmar-gasto]")).toBeNull();
    expect(pedidos.some((p) => p.url === "/api/estilos/enlace")).toBe(false);
  });

  it("confirmar → fases del trabajo → prueba sola en tu vídeo → comparar, interruptor y guardar", async () => {
    vi.stubGlobal("fetch", falso());
    await hastaConfirmar();
    await act(async () => boton(ES("est3.confirmar_si"))!.click());
    expect(pedidos.find((p) => p.url === "/api/estilos/enlace")!.cuerpo).toEqual({ confirmar: true, token_confirmacion: "conf_1" });

    // 2. «Analizamos»: la fase en curso sale del paso del trabajo (transcribiendo → cortes y zooms, Fase 7).
    await esperar(() => caja.querySelector("[data-analizando] .paso.va")?.textContent?.includes(ES("est3.fase_cortes")), "fase de cortes");
    expect(pasoActual()).toContain(ES("est3.paso2"));
    expect(caja.querySelectorAll("[data-analizando] .paso.hecho")).toHaveLength(1);

    // Al acabar: la prueba ya la encoló el servidor; la pantalla sigue ese trabajo sin poner muestra ni validar otra vez.
    await esperar(() => caja.querySelector("[data-comparar=NUEVO]"), "el paso 3");
    expect(pedidos.some((p) => p.url === "/api/trabajos/T2")).toBe(true);
    expect(pedidos.some((p) => p.url === "/api/estilos/NUEVO/muestra")).toBe(false);
    expect(pedidos.some((p) => p.url === "/api/estilos/NUEVO/validar")).toBe(false);
    expect(pasoActual()).toContain(ES("est3.paso3"));

    // 3. Comparar: los dos vídeos, lo que se copió y el interruptor.
    await esperar(() => caja.querySelector("[data-tu-video=video]"), "tu vídeo");
    expect(caja.querySelector<HTMLVideoElement>("[data-original] video")!.getAttribute("src")).toBe("/api/estilos/NUEVO/original");
    expect(caja.querySelector<HTMLVideoElement>("[data-tu-video] video")!.getAttribute("src")).toBe("/api/estilos/NUEVO/video");
    const chips = [...caja.querySelectorAll("[data-copiado] .chip")].map((c) => c.textContent);
    expect(chips).toEqual([ES("est3.igual"), ES("est3.parecido"), ES("est3.no")]);
    await esperar(() => caja.querySelector("[data-modo-estilo=identico]"), "el interruptor");
    const marca = [...caja.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === ES("est3.modo_marca"))!;
    await act(async () => marca.click());
    await esperar(() => caja.querySelector("[data-modo-estilo=marca]"), "modo marca");
    expect(pedidos.find((p) => p.url === "/api/estilos/NUEVO/ajustes" && p.metodo === "PUT")!.cuerpo).toEqual({ modo: "marca" });
    expect(boton(ES("est3.probar_otra"))).not.toBeNull();
    expect(caja.querySelector("[data-usar=NUEVO]")!.getAttribute("href")).toBe("/versiones?estilo=NUEVO");

    await act(async () => caja.querySelector<HTMLButtonElement>("[data-guardar-estilo]")!.click());
    expect(caja.textContent).toContain(ES("est3.guardado", { nombre: "Hormozi" }));
    expect(pasoActual()).toContain(ES("est3.paso1"));
    expect(caja.querySelector("[data-estilo-tarjeta=NUEVO]")!.getAttribute("aria-current")).toBe("true");
  });

  it("sin vídeos tuyos transcritos: pasa a comparar y lo dice, sin poner muestra", async () => {
    analisis = [];
    vi.stubGlobal("fetch", falso({ conVideos: false }));
    await hastaConfirmar();
    await act(async () => boton(ES("est3.confirmar_si"))!.click());
    await esperar(() => caja.querySelector("[data-comparar=NUEVO]"), "el paso 3");
    expect(caja.textContent).toContain(ES("est3.sin_videos"));
    expect(pedidos.some((p) => p.url === "/api/estilos/NUEVO/muestra" || p.url === "/api/estilos/NUEVO/validar")).toBe(false);
    expect(caja.querySelector("[data-tu-video=nada]")).not.toBeNull();
  });

  it("si la muestra automática falló en el servidor, lo dice con su motivo", async () => {
    analisis = [{ id: "T1", tipo: "estilo_enlace", estado: "hecho", progreso: 1, paso: "terminado", resultado: { datos: { estilo_id: "NUEVO", nombre: "Hormozi", muestra_fallo: { mensaje: "No encuentro el archivo de ese vídeo.", mensaje_en: "x" } } } }];
    vi.stubGlobal("fetch", falso());
    await hastaConfirmar();
    await act(async () => boton(ES("est3.confirmar_si"))!.click());
    await esperar(() => caja.querySelector("[data-comparar=NUEVO]"), "el paso 3");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain(ES("est3.prueba_fallida", { error: "No encuentro el archivo de ese vídeo." }));
    expect(pedidos.some((p) => p.url === "/api/estilos/NUEVO/validar")).toBe(false);
  });

  it("EC-2: tras «Probar otra vez» que sale bien, el aviso rojo de la prueba fallida se va", async () => {
    vi.stubGlobal("fetch", falso({ primeraFalla: true }));
    await hastaConfirmar();
    await act(async () => boton(ES("est3.confirmar_si"))!.click());
    await esperar(() => caja.querySelector("[data-comparar=NUEVO]"), "el paso 3");
    await esperar(() => caja.querySelector("[role=alert]")?.textContent?.includes("falló el render"), "el aviso de la prueba fallida");
    await esperar(() => caja.querySelector("[data-modo-estilo=identico]"), "el interruptor");
    const marca = [...caja.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((b) => b.textContent === ES("est3.modo_marca"))!;
    await act(async () => marca.click());
    await esperar(() => boton(ES("est3.probar_otra")), "probar otra vez");
    await act(async () => boton(ES("est3.probar_otra"))!.click());
    // Antes de que acabe T2 (el estilo aún no está validado): esto solo lo quita alProbar.
    expect(estadoEstilo).not.toBe("validado");
    expect([...caja.querySelectorAll("[role=alert]")].some((a) => a.textContent?.includes("falló el render"))).toBe(false);
    await esperar(() => caja.querySelector("[data-tu-video=video]"), "la prueba nueva");
    expect(caja.textContent).not.toContain("falló el render");
  });
});
