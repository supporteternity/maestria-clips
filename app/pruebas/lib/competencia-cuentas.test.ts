// @vitest-environment jsdom
// T8 · Cuentas vigiladas (diseño 2026-12-18 §1.2–1.4 y §1.9): alta con red y enlace, buscar con confirmación de gasto,
// seguimiento del trabajo, fallos con Reintentar, sin clave y «Dejar de vigilar». Todo con fetch falso.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { CCuentas } from "@/componentes/CCuentas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const HACE_2_DIAS = new Date(Date.now() - 2 * 86_400_000).toISOString();
const CUENTA = { id: "K1", red: "instagram", usuario: "rival", media_vistas: 1000, ultima_busqueda_en: HACE_2_DIAS, virales: 5 };
const PREVIA = {
  que_pasara: "Se leerán hasta 3 páginas…",
  que_pasara_en: "Up to 3 pages…",
  coste_creditos: 3,
  fotos_max: 36,
  coste_max: 39,
  coste_estimado: 3,
  paginas_max: 3,
  avisos: [] as string[],
  avisos_en: [] as string[],
  token_confirmacion: "TOK",
  caduca_en: "2099-01-01T00:00:00Z",
  requiere_confirmacion_extra: false,
};
const HECHO = { cuenta: CUENTA, nuevos: 30, actualizados: 4, paginas: 3, creditos: 5, fotos_pagadas: 2, portadas: 0, fotos_paradas_por_tope: 0, superan_media: 10, virales: 6, fotogramas: 34, incompleta: false };

interface Escena {
  cuentas?: unknown[];
  previa?: Partial<typeof PREVIA>;
  buscar?: () => Response;
  vistaPrevia?: () => Response;
  trabajo?: unknown;
}
let llamadas: { url: string; metodo: string; cuerpo: unknown }[];
function preparar(e: Escena = {}) {
  llamadas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? "GET";
      llamadas.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/competencia" && metodo === "GET") return json({ competencia: e.cuentas ?? [CUENTA] });
      if (url === "/api/competencia" && metodo === "POST") return json({ id: "K2" }, 201);
      if (url === "/api/competencia/K1" && metodo === "DELETE") return json({ ok: true });
      if (url === "/api/competencia/K1/buscar/vista-previa") return e.vistaPrevia ? e.vistaPrevia() : json({ ...PREVIA, ...e.previa });
      if (url === "/api/competencia/K1/buscar") return e.buscar ? e.buscar() : json({ trabajo_id: "T1" }, 202);
      if (url === "/api/trabajos/T1") return json(e.trabajo ?? { id: "T1", tipo: "competencia_buscar", estado: "hecho", progreso: 1, resultado: HECHO });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
}

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement | undefined;
const pulsar = (texto: string) => {
  const b = boton(texto);
  if (!b) throw new Error(`Sin botón «${texto}»`);
  b.click();
};
function escribir(entrada: HTMLInputElement, valor: string) {
  const fijar = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  fijar.call(entrada, valor);
  entrada.dispatchEvent(new Event("input", { bubbles: true }));
}
const llamo = (url: string, metodo = "POST") => llamadas.find((l) => l.url === url && l.metodo === metodo);

async function pintar(alCambiar = vi.fn()) {
  raiz.render(createElement(ProveedorIdioma, null, createElement(CCuentas, { alCambiar })));
  await esperar(() => caja.textContent?.includes("+ Añadir cuenta"), "las cuentas");
  return alCambiar;
}
async function abrirConfirmacion() {
  await pintar();
  pulsar("Buscar virales");
  await esperar(() => caja.querySelector('[role="dialog"]'), "la confirmación");
}

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("CCuentas · tarjetas", () => {
  // Nota 165: a 1440 px la tira cortaba la 4.ª cuenta sin pista de que se desliza. Desde sm salta de renglón; en el
  // móvil sigue deslizando (la tarjeta siguiente asoma por el borde).
  it("la tira de cuentas salta de renglón desde sm y solo desliza en el móvil", async () => {
    preparar();
    await pintar();
    const tira = caja.querySelector("li.tarjeta")!.parentElement!.className.split(" ");
    expect(tira).toContain("overflow-x-auto");
    expect(tira).toContain("sm:flex-wrap");
    expect(tira).toContain("sm:overflow-visible");
  });

  it("enseña @usuario, red, «Buscado hace 2 días» y «5 virales»", async () => {
    preparar();
    await pintar();
    expect(caja.textContent).toContain("@rival");
    expect(caja.querySelector(".red.ig")).not.toBeNull();
    expect(caja.textContent).toContain("Buscado hace 2 días");
    expect(caja.textContent).toContain("5 virales");
  });

  it("sin buscar aún y TikTok con su marca", async () => {
    preparar({ cuentas: [{ ...CUENTA, red: "tiktok", ultima_busqueda_en: null, virales: 0 }] });
    await pintar();
    expect(caja.textContent).toContain("Sin buscar aún");
    expect(caja.querySelector(".red.tt")).not.toBeNull();
  });

  it("T14: con virales pero sin fecha de búsqueda no dice «Sin buscar aún»; recién buscada dice «ahora», no «hace 0 minutos»", async () => {
    preparar({ cuentas: [{ ...CUENTA, ultima_busqueda_en: null, virales: 3 }, { ...CUENTA, id: "K9", usuario: "otra", ultima_busqueda_en: new Date().toISOString() }] });
    await pintar();
    expect(caja.textContent).toContain("3 virales");
    expect(caja.textContent).not.toContain("Sin buscar aún");
    expect(caja.textContent).toContain("Buscado ahora");
    expect(caja.textContent).not.toContain("0 minutos");
  });

  it("T14: mientras busca no dice «Sin buscar aún»", async () => {
    preparar({ cuentas: [{ ...CUENTA, ultima_busqueda_en: null, virales: 0 }], trabajo: { id: "T1", tipo: "competencia_buscar", estado: "en_curso", progreso: 0.6, paso: "ordenando por viralidad" } });
    await pintar();
    expect(caja.textContent).toContain("Sin buscar aún");
    pulsar("Buscar virales");
    await esperar(() => caja.querySelector('[role="dialog"]'), "la confirmación");
    pulsar("Sí");
    await esperar(() => llamo("/api/competencia/K1/buscar"), "buscar");
    await esperar(() => !caja.textContent?.includes("Sin buscar aún"), "el estado sin «Sin buscar aún»");
  });

  it("vacío: frase y la caja de añadir ya abierta", async () => {
    preparar({ cuentas: [] });
    raiz.render(createElement(ProveedorIdioma, null, createElement(CCuentas, {})));
    await esperar(() => caja.textContent?.includes("Añade la primera"), "el vacío");
    expect(caja.textContent).toContain("Añade la primera cuenta que quieras vigilar");
    expect(caja.querySelector("input")).not.toBeNull();
  });
});

describe("CCuentas · añadir", () => {
  // Front fácil (plan 2026-12-20 §2b): «Añadir cuenta» es lo primero de la fila, antes de las cuentas vigiladas.
  it("«Añadir cuenta» es el primer elemento de la fila; abierto, el formulario ocupa ese mismo sitio", async () => {
    preparar({ cuentas: [CUENTA, { ...CUENTA, id: "K9", usuario: "otra" }] });
    await pintar();
    const fila = caja.querySelector("li.tarjeta")!.parentElement!;
    expect(fila.firstElementChild!.textContent).toContain("+ Añadir cuenta");
    expect(fila.firstElementChild!.querySelector(".vigilada.anadir")).not.toBeNull();
    pulsar("+ Añadir cuenta");
    await esperar(() => fila.firstElementChild!.querySelector("form"), "el formulario primero");
  });

  // Recorrido 20-dic: en w-72 «Instagram» y «TikTok» no cabían y el de TikTok se salía del relleno de la tarjeta.
  it("el formulario mide w-80 sin pasar del ancho de la pantalla (cabe en 375 px)", async () => {
    preparar();
    await pintar();
    pulsar("+ Añadir cuenta");
    await esperar(() => caja.querySelector("form"), "el formulario");
    const form = caja.querySelector("form")!;
    expect(form.className).toMatch(/\bw-80\b/);
    expect(form.className).toContain("max-w-full");
  });

  it("tarjetas bajas: una sola fila con la red, el @usuario y «Buscar virales» como botón pequeño", async () => {
    preparar();
    await pintar();
    const tarjeta = caja.querySelector("li.tarjeta")!;
    expect(tarjeta.className).toContain("vigilada");
    const buscar = boton("Buscar virales")!;
    expect(buscar.className).toContain("btn-peq");
    expect(buscar.parentElement).toBe(tarjeta.querySelector(".red")!.parentElement);
  });

  it("elegir TikTok manda red «tiktok»", async () => {
    preparar();
    const alCambiar = await pintar();
    pulsar("+ Añadir cuenta");
    await esperar(() => boton("TikTok"), "los botones de red");
    expect(boton("Instagram")?.getAttribute("aria-pressed")).toBe("true");
    pulsar("TikTok");
    await esperar(() => boton("TikTok")?.getAttribute("aria-pressed") === "true", "TikTok elegido");
    escribir(caja.querySelector("input")!, "@Rival.Dos");
    await esperar(() => !boton("Añadir")?.disabled, "Añadir activo");
    pulsar("Añadir");
    await esperar(() => llamo("/api/competencia"), "el POST");
    expect(llamo("/api/competencia")?.cuerpo).toEqual({ red: "tiktok", usuario: "rival.dos" });
    await esperar(() => alCambiar.mock.calls.length > 0, "aviso al padre");
  });

  it("pegar el enlace del perfil enseña y manda solo el usuario", async () => {
    preparar();
    await pintar();
    pulsar("+ Añadir cuenta");
    await esperar(() => caja.querySelector("input"), "la caja");
    escribir(caja.querySelector("input")!, "https://www.instagram.com/rival_uno/?hl=es");
    await esperar(() => caja.textContent?.includes("@rival_uno"), "el usuario sacado del enlace");
    pulsar("Añadir");
    await esperar(() => llamo("/api/competencia"), "el POST");
    expect(llamo("/api/competencia")?.cuerpo).toEqual({ red: "instagram", usuario: "rival_uno" });
  });

  it("un usuario que no vale da el error en una línea y no deja añadir", async () => {
    preparar();
    await pintar();
    pulsar("+ Añadir cuenta");
    await esperar(() => caja.querySelector("input"), "la caja");
    escribir(caja.querySelector("input")!, "instagram.com/p/ABC/");
    await esperar(() => caja.textContent?.includes("Escribe un @usuario o pega el enlace de su perfil."), "el error");
    expect(boton("Añadir")?.disabled).toBe(true);
  });
});

describe("CCuentas · buscar virales", () => {
  it("pide la vista previa y enseña «De 3 a 39 créditos» con «Lo normal: 3»; sin confirmar no busca", async () => {
    preparar();
    await abrirConfirmacion();
    expect(llamo("/api/competencia/K1/buscar/vista-previa")).toBeDefined();
    const dialogo = caja.querySelector('[role="dialog"]')!;
    expect(dialogo.textContent).toContain("Buscar los virales de @rival");
    expect(dialogo.textContent).toContain("De 3 a 39 créditos");
    expect(dialogo.textContent).toContain("Lo normal: 3");
    pulsar("Cancelar");
    await esperar(() => !caja.querySelector('[role="dialog"]'), "cerrar");
    expect(llamo("/api/competencia/K1/buscar")).toBeUndefined();
    expect(document.activeElement).toBe(boton("Buscar virales")); // el foco vuelve al botón que la abrió
  });

  it("con coste_estimado 8 dice «La última vez fueron 8»", async () => {
    preparar({ previa: { coste_estimado: 8 } });
    await abrirConfirmacion();
    expect(caja.textContent).toContain("La última vez fueron 8");
    expect(caja.textContent).not.toContain("Lo normal");
  });

  it("con el tope sale el segundo botón y manda confirmar_tope", async () => {
    preparar({ previa: { requiere_confirmacion_extra: true, avisos: ["Pasarías tu tope"] } });
    await abrirConfirmacion();
    expect(caja.textContent).toContain("Pasarías tu tope");
    pulsar("Sí, aunque pase mi tope");
    await esperar(() => llamo("/api/competencia/K1/buscar"), "el POST de buscar");
    expect(llamo("/api/competencia/K1/buscar")?.cuerpo).toEqual({ confirmar: true, token_confirmacion: "TOK", confirmar_tope: true });
  });

  it("al terminar dice lo encontrado y lo gastado de verdad, y avisa al padre", async () => {
    preparar();
    const alCambiar = vi.fn();
    raiz.render(createElement(ProveedorIdioma, null, createElement(CCuentas, { alCambiar })));
    await esperar(() => boton("Buscar virales"), "las cuentas");
    pulsar("Buscar virales");
    await esperar(() => boton("Sí, buscar"), "la confirmación");
    pulsar("Sí, buscar");
    await esperar(() => caja.textContent?.includes("gastados 5 créditos"), "el aviso final");
    expect(caja.textContent).toContain("Encontrados 34 vídeos, 6 virales · gastados 5 créditos");
    expect(llamo("/api/competencia/K1/buscar")?.cuerpo).toEqual({ confirmar: true, token_confirmacion: "TOK" });
    expect(alCambiar).toHaveBeenCalled();
  });

  it("búsqueda a medias: «Se guardaron N vídeos; el resto no llegó» y Reintentar", async () => {
    preparar({ trabajo: { id: "T1", tipo: "competencia_buscar", estado: "hecho", progreso: 1, resultado: { ...HECHO, nuevos: 10, actualizados: 2, incompleta: true } } });
    await abrirConfirmacion();
    pulsar("Sí, buscar");
    await esperar(() => caja.textContent?.includes("Se guardaron 12 vídeos; el resto no llegó"), "el aviso a medias");
    expect(boton("Reintentar")).toBeDefined();
  });

  it("trabajo fallido con sin_conexion: aviso y Reintentar, que vuelve a la vista previa", async () => {
    preparar({ trabajo: { id: "T1", tipo: "competencia_buscar", estado: "fallido", progreso: 0, resultado: { error: "Sin conexión con ScrapeCreators.", codigo: "sin_conexion" } } });
    await abrirConfirmacion();
    pulsar("Sí, buscar");
    await esperar(() => caja.querySelector('[role="alert"]'), "el aviso");
    expect(caja.querySelector('[role="alert"]')?.textContent).toContain("Sin conexión con ScrapeCreators.");
    const previas = () => llamadas.filter((l) => l.url.endsWith("/buscar/vista-previa")).length;
    expect(previas()).toBe(1);
    pulsar("Reintentar");
    await esperar(() => previas() === 2, "otra vista previa");
  });

  it("trabajo fallido con sin_creditos dice que recargue", async () => {
    preparar({ trabajo: { id: "T1", tipo: "competencia_buscar", estado: "fallido", progreso: 0, resultado: { error: "x", codigo: "sin_creditos" } } });
    await abrirConfirmacion();
    pulsar("Sí, buscar");
    await esperar(() => caja.textContent?.includes("Te has quedado sin créditos de ScrapeCreators"), "el aviso");
  });

  it("400 sin_clave enseña el enlace a Ajustes y desactiva buscar", async () => {
    preparar({ buscar: () => json({ error: { codigo: "sin_clave", mensaje: "Falta la clave." } }, 400) });
    await abrirConfirmacion();
    pulsar("Sí, buscar");
    await esperar(() => caja.querySelector('a[href="/ajustes"]'), "el enlace");
    expect(caja.querySelector('a[href="/ajustes"]')?.textContent).toContain("Conectar en Ajustes → Conexiones");
    expect(boton("Buscar virales")?.disabled).toBe(true);
  });

  it("400 sin_clave ya en la vista previa: no sale la caja de créditos, sí el enlace, y buscar queda desactivado", async () => {
    preparar({ vistaPrevia: () => json({ error: { codigo: "sin_clave", mensaje: "Falta la clave." } }, 400) });
    await pintar();
    pulsar("Buscar virales");
    await esperar(() => caja.querySelector('a[href="/ajustes"]'), "el enlace");
    expect(caja.querySelector('[role="dialog"]')).toBeNull();
    expect(boton("Buscar virales")?.disabled).toBe(true);
  });

  it("no hay ningún botón «Sacar la foto real»", async () => {
    preparar();
    await abrirConfirmacion();
    expect(caja.textContent).not.toMatch(/foto real/i);
  });
});

describe("CCuentas · dejar de vigilar", () => {
  it("pide confirmación y llama a DELETE", async () => {
    preparar();
    const alCambiar = await pintar();
    pulsar("Más opciones");
    await esperar(() => boton("Dejar de vigilar"), "el menú");
    pulsar("Dejar de vigilar");
    await esperar(() => caja.textContent?.includes("¿Dejar de vigilar a @rival? Sus vídeos dejan de salir aquí"), "la pregunta");
    expect(llamo("/api/competencia/K1", "DELETE")).toBeUndefined();
    pulsar("Sí, dejar de vigilar");
    await esperar(() => llamo("/api/competencia/K1", "DELETE"), "el DELETE");
    await esperar(() => alCambiar.mock.calls.length > 0, "aviso al padre");
  });
});

describe("CCuentas · inglés", () => {
  it("los textos salen en inglés", async () => {
    localStorage.setItem("mclips_idioma", "en");
    preparar();
    raiz.render(createElement(ProveedorIdioma, null, createElement(CCuentas, {})));
    await esperar(() => caja.textContent?.includes("+ Add account"), "las cuentas");
    expect(caja.textContent).toContain("Searched 2 days ago");
    expect(boton("Find viral videos")).toBeDefined();
  });
});

describe("CCuentas · te quedan N", () => {
  it("con tope, la caja dice «Te quedan N este mes» con el `quedan` de la vista previa; sin tope, no", async () => {
    preparar({ previa: { quedan: 12 } as Partial<typeof PREVIA> });
    await abrirConfirmacion();
    expect(caja.querySelector('[role="dialog"]')!.textContent).toContain("Te quedan 12 este mes");
    pulsar("Cancelar");
    await esperar(() => !caja.querySelector('[role="dialog"]'), "cerrar");
    raiz.unmount();
    raiz = createRoot(caja);
    preparar({ previa: { quedan: null } as Partial<typeof PREVIA> });
    await abrirConfirmacion();
    expect(caja.textContent).not.toContain("Te quedan");
  });
});
