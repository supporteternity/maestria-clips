// @vitest-environment jsdom
// T10 (diseño 2026-12-18 §1.6–1.7): ficha del reel de Competencia con «Gancho para mí», «Guion completo» y «Clonar
// edición». La caja de gasto solo sale si la vista previa trae coste > 0; sin Mi marca, «Ir a Mi marca»; ya clonado,
// enlace a su estilo sin gastar; tope de Claude, «Vuelve mañana»; Esc cierra y devuelve el foco. Todo con fetch simulado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CFichaReel } from "@/componentes/CFichaReel";
import type { VideoCompetencia } from "@/lib/competencia";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const err = (codigo: string, mensaje: string, status: number) => json({ error: { codigo, mensaje } }, status);

const VIDEO: VideoCompetencia = {
  id: "V1", cuenta_competencia_id: "C1", url: "https://www.instagram.com/reel/abc/", vistas: 120000, veces_sobre_media: 4,
  duracion_s: 32, transcripcion: null, gancho_tipo: null, creado_en: "2026-12-18T00:00:00Z", id_externo: "abc",
  texto: "Tres errores que cometes al grabar", publicado_en: "2026-12-10T00:00:00Z", likes: 10, comentarios: 2,
  fotograma_origen: "video", fotograma_url: "/api/videos-competencia/V1/fotograma", red: "instagram", usuario: "rival", estilo_id: null,
};

const VP0 = { coste_creditos: 0, llamadas_claude: 1, que_pasara: "x", que_pasara_en: "x", avisos: [], avisos_en: [], requiere_confirmacion_extra: false };
const VP1 = { ...VP0, coste_creditos: 1, token_confirmacion: "TOK", caduca_en: "2026-12-18T01:00:00Z" };

type Ruta = (cuerpo: Record<string, unknown>) => Response | Promise<Response>;
let llamadas: { url: string; cuerpo: Record<string, unknown> }[];
function falso(rutas: Record<string, Ruta>) {
  llamadas = [];
  return vi.fn(async (url: string, init?: RequestInit) => {
    const cuerpo = init?.body ? JSON.parse(String(init.body)) : {};
    llamadas.push({ url, cuerpo });
    const r = rutas[url];
    return r ? r(cuerpo) : json({});
  });
}
const a = (ruta: string) => llamadas.filter((l) => l.url === ruta);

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
const boton = (texto: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
// «Copiar» a secas: «Copiar su estilo de edición» también empieza así.
const copiarGancho = () => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Copiar") ?? null;
const enlace = (texto: string) => [...document.querySelectorAll("a")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
const texto = () => document.body.textContent ?? "";
const pulsar = async (b: HTMLElement | null) => {
  expect(b).not.toBeNull();
  await act(async () => b!.click());
};

let cerrada: number;
async function pintar(f: ReturnType<typeof vi.fn>, video: VideoCompetencia = VIDEO) {
  vi.stubGlobal("fetch", f);
  cerrada = 0;
  await act(async () => {
    raiz.render(createElement(ProveedorIdioma, null, createElement(CFichaReel, { video, alCerrar: () => cerrada++ })));
  });
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn(); // jsdom no lo trae
  localStorage.removeItem("mclips_idioma");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const CONT = "/api/videos-competencia/V1/contenido";
const CLON = "/api/videos-competencia/V1/clonar";

describe("CFichaReel", () => {
  it("enseña el reproductor de Instagram, la etiqueta, las cifras, el enlace a Instagram y los tres botones", async () => {
    await pintar(falso({}));
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    const marco = document.querySelector("iframe")!;
    expect(marco.getAttribute("src")).toBe("https://www.instagram.com/reel/abc/embed");
    expect(marco.getAttribute("loading")).toBe("lazy");
    expect(marco.getAttribute("title")).toBe("Reel de @rival");
    // Prueba real 20-dic: Instagram pide al menos 326 px; con 260 cortaba el nombre de la cuenta.
    expect(marco.parentElement!.className).toContain("max-w-[340px]");
    expect(marco.parentElement!.className).not.toContain("max-w-[260px]");
    expect(texto()).toContain("mediana de vistas de la cuenta");
    expect(texto()).toContain("Viral");
    expect(texto()).toContain("4× su media");
    expect(texto()).toContain("0:32");
    expect(enlace("Ver en Instagram")?.getAttribute("href")).toBe(VIDEO.url);
    expect(boton("Solo el gancho")).not.toBeNull();
    expect(boton("Hacer mi guion con este vídeo")).not.toBeNull();
    expect(boton("Copiar su estilo de edición")).not.toBeNull();
  });

  it("sin código en la URL, la foto del gancho en vez del reproductor", async () => {
    await pintar(falso({}), { ...VIDEO, url: "https://www.instagram.com/rival/" });
    expect(document.querySelector("iframe")).toBeNull();
    const img = document.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/api/videos-competencia/V1/fotograma");
    // Añadido del dueño (20-dic): si la foto falla, color con la primera frase, nunca un hueco.
    await act(async () => { img.dispatchEvent(new Event("error")); });
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("[data-sin-foto]")!.textContent).toContain("Tres errores que cometes al grabar");
  });

  it("«Copiado» solo si el portapapeles lo acepta; si falla, aviso", async () => {
    await pintar(falso({
      [`${CONT}/vista-previa`]: () => json(VP0),
      [CONT]: () => json({ gancho: "Gancho de prueba", tipo: "error" }),
    }));
    await pulsar(boton("Solo el gancho"));
    await esperar(() => texto().includes("Gancho de prueba"), "gancho");
    const writeText = vi.fn().mockRejectedValue(new Error("sin permiso"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await pulsar(copiarGancho());
    await esperar(() => texto().includes("No se pudo copiar"), "aviso de copia");
    expect(boton("Copiado")).toBeNull();
    writeText.mockResolvedValue(undefined);
    await pulsar(copiarGancho());
    await esperar(() => boton("Copiado"), "copiado");
    expect(texto()).not.toContain("No se pudo copiar");
  });

  it("T14: en 375 px los botones parten su texto y la descripción no se encoge a 0 en la columna de altura fija", async () => {
    await pintar(falso({}));
    for (const b of document.querySelectorAll("[data-accion-ficha]")) expect(b.className).toContain("whitespace-normal");
    const p = [...document.querySelectorAll("p")].find((x) => x.textContent === VIDEO.texto)!;
    expect(p.className).toContain("flex-none");
  });

  it("con coste 0 no sale caja de gasto: pide el gancho directo y lo enseña con su tipo", async () => {
    await pintar(falso({
      [`${CONT}/vista-previa`]: () => json(VP0),
      [CONT]: () => json({ gancho: "El error que te frena al grabar", tipo: "error" }),
    }));
    await pulsar(boton("Solo el gancho"));
    await esperar(() => texto().includes("El error que te frena al grabar"), "gancho");
    expect(document.querySelector("[data-confirmar-gasto]")).toBeNull();
    expect(a(`${CONT}/vista-previa`)[0].cuerpo).toEqual({ accion: "gancho" });
    expect(a(CONT)[0].cuerpo).toEqual({ accion: "gancho" });
    expect(boton("Copiar")).not.toBeNull();
    expect(boton("Otro gancho")).not.toBeNull(); // T14: «Otro» a secas se confundía con el tipo «Otro»
    expect(boton("Hacer guion con este gancho")).not.toBeNull();
  });

  it("con coste 1 sale la caja «1 crédito»; Cancelar no gasta y Sí manda el token", async () => {
    await pintar(falso({
      [`${CONT}/vista-previa`]: () => json(VP1),
      [CONT]: () => json({ gancho: "Nadie te cuenta esto de grabar", tipo: "promesa" }),
    }));
    await pulsar(boton("Solo el gancho"));
    await esperar(() => document.querySelector("[data-confirmar-gasto]"), "caja de gasto");
    expect(texto()).toContain("1 crédito");
    await pulsar(boton("Cancelar"));
    expect(document.querySelector("[data-confirmar-gasto]")).toBeNull();
    expect(a(CONT)).toHaveLength(0);
    await pulsar(boton("Solo el gancho"));
    await esperar(() => document.querySelector("[data-confirmar-gasto]"), "caja otra vez");
    await pulsar(boton("Sí"));
    await esperar(() => texto().includes("Nadie te cuenta esto"), "gancho");
    expect(a(CONT)[0].cuerpo).toEqual({ accion: "gancho", confirmar: true, token_confirmacion: "TOK" });
  });

  it("«Hacer guion con este gancho» manda el gancho y, al acabar, abre /guiones?guion=<id> (y deja el enlace)", async () => {
    push.mockClear();
    await pintar(falso({
      [`${CONT}/vista-previa`]: () => json(VP0),
      [CONT]: (c) => (c.accion === "gancho" ? json({ gancho: "Deja de grabar así", tipo: "error" }) : json({ trabajo_id: "T1" }, 202)),
      "/api/trabajos/T1": () => json({ id: "T1", tipo: "competencia_guion", estado: "hecho", progreso: 1, resultado: { guion_id: "G7", estructura_id: "S1" } }),
    }));
    await pulsar(boton("Solo el gancho"));
    await esperar(() => boton("Hacer guion con este gancho"), "gancho");
    await pulsar(boton("Hacer guion con este gancho"));
    await esperar(() => enlace("Abrir en Guiones"), "abrir en guiones");
    expect(a(CONT)[1].cuerpo).toEqual({ accion: "guion", gancho: "Deja de grabar así" });
    expect(enlace("Abrir en Guiones")?.getAttribute("href")).toBe("/guiones?guion=G7");
    expect(push).toHaveBeenCalledWith("/guiones?guion=G7");
  });

  // Front fácil (plan 2026-12-20 §2b): tres opciones grandes con el nombre de lo que sale, en este orden.
  it("tres opciones grandes: guion, estilo y gancho, cada una con su explicación", async () => {
    await pintar(falso({}));
    expect(texto()).toContain("¿Qué quieres hacer con este vídeo?");
    const ops = [...document.querySelectorAll<HTMLButtonElement>("[data-accion-ficha]")];
    expect(ops.map((b) => b.dataset.accionFicha)).toEqual(["guion", "clonar", "gancho"]);
    for (const b of ops) expect(b.className).toContain("opcion");
    expect(ops[0].textContent).toContain("Lo transcribimos y te escribimos tu versión");
    expect(ops[1].textContent).toContain("Letra, animaciones y sonidos");
    expect(ops[2].textContent).toContain("Una primera frase");
  });

  it("«Hacer mi guion con este vídeo» lleva solo a /guiones?guion=<id> cuando termina", async () => {
    push.mockClear();
    await pintar(falso({
      [`${CONT}/vista-previa`]: () => json(VP0),
      [CONT]: () => json({ trabajo_id: "T1" }, 202),
      "/api/trabajos/T1": () => json({ id: "T1", tipo: "competencia_guion", estado: "hecho", progreso: 1, resultado: { guion_id: "G8" } }),
    }));
    await pulsar(boton("Hacer mi guion con este vídeo"));
    await esperar(() => push.mock.calls.length > 0, "ir a Guiones");
    expect(push).toHaveBeenCalledWith("/guiones?guion=G8");
    expect(a(CONT)[0].cuerpo).toEqual({ accion: "guion" });
  });

  it("429 tope_claude enseña «Vuelve mañana» y no sigue", async () => {
    await pintar(falso({ [`${CONT}/vista-previa`]: () => err("tope_claude", "Hoy ya has usado las 20 ideas con IA. Vuelve mañana.", 429) }));
    await pulsar(boton("Hacer mi guion con este vídeo"));
    await esperar(() => document.querySelector("[role=alert]"), "aviso");
    expect(texto()).toContain("Vuelve mañana");
    expect(a(CONT)).toHaveLength(0);
  });

  it("clonar sin Mi marca enseña «Ir a Mi marca» y no gasta", async () => {
    await pintar(falso({ [`${CLON}/vista-previa`]: () => err("sin_branding", "Sin branding", 409) }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => enlace("Ir a Mi marca"), "ir a mi marca");
    expect(texto()).toContain("Primero pon tus colores y tu letra en Mi marca");
    expect(enlace("Ir a Mi marca")?.getAttribute("href")).toBe("/marca");
    expect(a(CLON)).toHaveLength(0);
  });

  it("T14: el aviso (sin Mi marca) se trae a la vista: en 375 px quedaba debajo del borde", async () => {
    const ir = vi.fn();
    Element.prototype.scrollIntoView = ir;
    await pintar(falso({ [`${CLON}/vista-previa`]: () => err("sin_branding", "Sin branding", 409) }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => enlace("Ir a Mi marca"), "ir a mi marca");
    expect(ir.mock.contexts).toContain(document.querySelector("[role=alert]"));
  });

  it("sin clave de ScrapeCreators: aviso con el enlace a Ajustes y no gasta", async () => {
    await pintar(falso({ [`${CLON}/vista-previa`]: () => err("sin_clave", "Falta la clave de ScrapeCreators.", 400) }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => enlace("Conectar en Ajustes"), "enlace a ajustes");
    expect(enlace("Conectar en Ajustes")?.getAttribute("href")).toBe("/ajustes");
    expect(a(CLON)).toHaveLength(0);
  });

  it("sin clave (400 sin_clave): los botones que gastan quedan desactivados y explicados por el aviso (§1.9)", async () => {
    await pintar(falso({ [`${CLON}/vista-previa`]: () => err("sin_clave", "Falta la clave de ScrapeCreators.", 400) }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => enlace("Conectar en Ajustes"), "enlace a ajustes");
    const aviso = document.querySelector("[role=alert]")!;
    for (const b of document.querySelectorAll<HTMLButtonElement>("[data-accion-ficha]")) {
      expect(b.disabled).toBe(true);
      expect(b.getAttribute("aria-describedby")).toBe(aviso.id);
    }
  });

  it("ya_clonado enseña «Ya lo clonaste» con el enlace a su estilo, sin gastar", async () => {
    await pintar(falso({ [`${CLON}/vista-previa`]: () => json({ ya_clonado: { estilo_id: "E9" } }) }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => texto().includes("Ya lo clonaste"), "ya clonado");
    expect(enlace("Ver el estilo")?.getAttribute("href")).toBe("/estilos?estilo=E9");
    expect(document.querySelector("[data-confirmar-gasto]")).toBeNull();
    expect(a(CLON)).toHaveLength(0);
  });

  it("un reel ya clonado enseña «Ya lo clonaste» desde el principio", async () => {
    await pintar(falso({}), { ...VIDEO, estilo_id: "E3" });
    expect(texto()).toContain("Ya lo clonaste");
    expect(enlace("Ver el estilo")?.getAttribute("href")).toBe("/estilos?estilo=E3");
    expect(boton("Copiar su estilo de edición")).toBeNull();
  });

  it("sin permiso de crear estilos (403) el botón de clonar no sale y se dice a quién pedirlo", async () => {
    await pintar(falso({ [`${CLON}/vista-previa`]: () => err("sin_permiso", "No", 403) }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => texto().includes("Pide a quien administra la marca"), "pide admin");
    expect(boton("Copiar su estilo de edición")).toBeNull();
  });

  it("clonar: confirma 1 crédito, sigue el trabajo y, validado, enseña la prueba y «Usarlo en mis vídeos»", async () => {
    await pintar(falso({
      [`${CLON}/vista-previa`]: () => json({ ...VP1, nombre: "Edición de @rival", carpeta: "Viral" }),
      [CLON]: () => json({ trabajo_id: "T2", estilo_id: "E5" }, 202),
      "/api/trabajos/T2": () => json({ id: "T2", tipo: "estilo_enlace", estado: "hecho", progreso: 1, resultado: { estilo_id: "E5" } }),
      "/api/estilos": () => json({ estilos: [{ id: "E5", nombre: "Edición de @rival", motor: "reelkit", estado: "validado", validado_en: "x", creado_en: "x", tiene_muestra: true, origen: { url: VIDEO.url, copiado: [], aproximado: [], no_copiado: [] } }] }),
    }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => document.querySelector("[data-confirmar-gasto]"), "caja");
    expect(texto()).toContain("1 crédito");
    expect(texto()).toContain("Edición de @rival");
    await pulsar(boton("Sí"));
    await esperar(() => enlace("Usarlo en mis vídeos"), "usar");
    expect(a(CLON)[0].cuerpo).toEqual({ confirmar: true, token_confirmacion: "TOK" });
    expect(enlace("Usarlo en mis vídeos")?.getAttribute("href")).toBe("/estilos?estilo=E5");
    expect(document.querySelector("video")?.getAttribute("src")).toBe("/api/estilos/E5/video");
    expect(document.querySelector("[data-origen]")).not.toBeNull();
  });

  it("clonar sin vídeo propio: queda en borrador con el enlace a su estilo", async () => {
    await pintar(falso({
      [`${CLON}/vista-previa`]: () => json({ ...VP1, nombre: "Edición de @rival", carpeta: "Viral" }),
      [CLON]: () => json({ trabajo_id: "T2", estilo_id: "E5" }, 202),
      "/api/trabajos/T2": () => json({ id: "T2", tipo: "estilo_enlace", estado: "hecho", progreso: 1, resultado: { estilo_id: "E5" } }),
      "/api/estilos": () => json({ estilos: [{ id: "E5", nombre: "x", motor: "reelkit", estado: "borrador", validado_en: null, creado_en: "x", tiene_muestra: false }] }),
    }));
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => document.querySelector("[data-confirmar-gasto]"), "caja");
    await pulsar(boton("Sí"));
    await esperar(() => texto().includes("Listo en borrador"), "borrador");
    expect(enlace("Ver el estilo")?.getAttribute("href")).toBe("/estilos?estilo=E5");
  });

  it("T14: tras «Sí» el foco sigue en la ficha y el resultado se anuncia y se trae a la vista", async () => {
    const ir = vi.fn();
    Element.prototype.scrollIntoView = ir;
    await pintar(falso({
      [`${CLON}/vista-previa`]: () => json({ ...VP1, nombre: "Edición de @rival", carpeta: "Viral" }),
      [CLON]: () => json({ trabajo_id: "T2", estilo_id: "E5" }, 202),
      "/api/trabajos/T2": () => json({ id: "T2", tipo: "estilo_enlace", estado: "hecho", progreso: 1, resultado: { estilo_id: "E5" } }),
      "/api/estilos": () => json({ estilos: [{ id: "E5", nombre: "x", motor: "reelkit", estado: "borrador", validado_en: null, creado_en: "x", tiene_muestra: false }] }),
    }));
    const ficha = document.querySelector("[role=dialog]")!;
    await pulsar(boton("Copiar su estilo de edición"));
    await esperar(() => document.querySelector("[data-confirmar-gasto]"), "caja");
    await pulsar(boton("Sí"));
    expect(ficha.contains(document.activeElement)).toBe(true);
    await esperar(() => texto().includes("Listo en borrador"), "borrador");
    const zona = [...document.querySelectorAll("[aria-live=polite]")].find((x) => x.textContent?.includes("Listo en borrador"));
    expect(zona).toBeTruthy();
    expect(ir.mock.contexts.some((c) => c === zona)).toBe(true);
  });

  it("Esc cierra la ficha y el foco vuelve a la tarjeta", async () => {
    vi.stubGlobal("fetch", falso({}));
    function Envoltorio() {
      const [abierta, setAbierta] = useState(false);
      return createElement(
        "div",
        null,
        createElement("button", { id: "tarjeta", onClick: () => setAbierta(true) }, "tarjeta"),
        abierta ? createElement(CFichaReel, { video: VIDEO, alCerrar: () => setAbierta(false) }) : null,
      );
    }
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(Envoltorio))));
    const tarjeta = document.getElementById("tarjeta") as HTMLButtonElement;
    tarjeta.focus();
    await act(async () => tarjeta.click());
    expect(document.querySelector("[role=dialog]")).not.toBeNull();
    expect(document.activeElement).not.toBe(tarjeta);
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(tarjeta);
  });

  it("Esc con la caja de gasto abierta solo cierra la caja", async () => {
    await pintar(falso({ [`${CONT}/vista-previa`]: () => json(VP1) }));
    await pulsar(boton("Solo el gancho"));
    await esperar(() => document.querySelector("[data-confirmar-gasto]"), "caja");
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector("[data-confirmar-gasto]")).toBeNull();
    expect(cerrada).toBe(0);
    expect(document.activeElement).toBe(boton("Solo el gancho")); // el foco vuelve al botón que la abrió
  });
});
