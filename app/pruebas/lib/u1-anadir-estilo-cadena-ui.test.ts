// @vitest-environment jsdom
// U1 · plan v2 §6 «Añadir nuevo estilo»: al crear un estilo con el formulario, la app lanza sola la validación
// (POST /api/estilos/:id/validar) en cuanto el estilo está listo (con transcripción: enseguida; sin ella: al acabar de
// transcribir la muestra) y la pantalla dice en qué punto va y si pasó. Validar no gasta créditos (render local).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EAnadirEstilo } from "@/componentes/EAnadirEstilo";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ESTILO = { id: "N1", nombre: "Nuevo", motor: "reelkit", estado: "borrador", validado_en: null, creado_en: "x" };

let raiz: Root;
let caja: HTMLDivElement;
let pedidos: { url: string; metodo: string }[];
/** Estado de cada trabajo que devuelve GET /api/trabajos/:id; se cambia desde la prueba. */
let trabajos: Record<string, { estado: string; resultado: unknown }>;

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 300; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(texto)) ?? null;
const poner = (el: HTMLInputElement, valor: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const elegirArchivo = (el: HTMLInputElement, f: File) =>
  act(async () => {
    Object.defineProperty(el, "files", { value: [f], configurable: true });
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });

async function crear(respuestaCrear: unknown, validar: () => Response, conTranscripcion: boolean) {
  pedidos = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: RequestInfo | URL, init?: RequestInit) => {
      const url = String(u);
      const metodo = init?.method ?? "GET";
      pedidos.push({ url, metodo });
      if (url === "/api/estilos/carpetas") return json({ central: false, carpetas: [], rotos: [], puede: { publicar_cliente: false, publicar_global: false } });
      if (url === "/api/estilos" && metodo === "POST") return json(respuestaCrear, 201);
      if (url === "/api/estilos/N1/validar" && metodo === "POST") return validar();
      const t = url.match(/^\/api\/trabajos\/(\w+)$/)?.[1];
      if (t && trabajos[t]) return json({ id: t, tipo: "x", ...trabajos[t] });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }),
  );
  await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(EAnadirEstilo, { alCambiar: () => {} }))));
  await act(async () => caja.querySelector<HTMLButtonElement>("button[data-anadir-estilo]")!.click());
  await poner(caja.querySelector("input#estilo-nombre") as HTMLInputElement, "Nuevo");
  await elegirArchivo(caja.querySelector("input#estilo-spec") as HTMLInputElement, new File(["{}"], "spec.json", { type: "application/json" }));
  await elegirArchivo(caja.querySelector("input#estilo-muestra") as HTMLInputElement, new File(["x"], "m.mp4", { type: "video/mp4" }));
  if (conTranscripcion) await elegirArchivo(caja.querySelector("input#estilo-transcripcion") as HTMLInputElement, new File(["{}"], "t.json", { type: "application/json" }));
  await act(async () => boton(ES("e.add_boton"))!.click());
}
const validaciones = () => pedidos.filter((p) => p.url === "/api/estilos/N1/validar" && p.metodo === "POST").length;

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  trabajos = {};
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("EAnadirEstilo · cadena automática crear → validar", () => {
  it("con transcripción: valida enseguida, dice que está validando y luego que pasó", async () => {
    trabajos.V1 = { estado: "en_curso", resultado: null };
    await crear({ estilo: ESTILO }, () => json({ trabajo_id: "V1" }, 202), true);
    await esperar(() => validaciones() === 1, "la validación");
    await esperar(() => caja.textContent?.includes(ES("v2.f7.auto_validando", { nombre: "Nuevo" })), "validando");
    trabajos.V1 = { estado: "hecho", resultado: { datos: {} } };
    await esperar(() => caja.textContent?.includes(ES("v2.f7.auto_validado", { nombre: "Nuevo" })), "validado");
    expect(validaciones()).toBe(1);
  });

  it("sin transcripción: primero transcribe y, al acabar, valida sola", async () => {
    trabajos.T1 = { estado: "en_curso", resultado: null };
    trabajos.V1 = { estado: "en_curso", resultado: null };
    await crear({ estilo: ESTILO, trabajo_id: "T1" }, () => json({ trabajo_id: "V1" }, 202), false);
    await esperar(() => caja.textContent?.includes(ES("v2.f7.auto_transcribiendo", { nombre: "Nuevo" })), "transcribiendo");
    expect(validaciones()).toBe(0);
    trabajos.T1 = { estado: "hecho", resultado: { datos: {} } };
    await esperar(() => validaciones() === 1, "la validación tras transcribir");
    await esperar(() => caja.textContent?.includes(ES("v2.f7.auto_validando", { nombre: "Nuevo" })), "validando");
  });

  it("si la transcripción falla, no valida", async () => {
    trabajos.T1 = { estado: "fallido", resultado: { error: { codigo: "x", mensaje: "Whisper falló" } } };
    await crear({ estilo: ESTILO, trabajo_id: "T1" }, () => json({ trabajo_id: "V1" }, 202), false);
    await esperar(() => caja.textContent?.includes("Whisper falló"), "el fallo");
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(validaciones()).toBe(0);
  });

  it("si no pasa la prueba, lo dice con el motivo", async () => {
    trabajos.V1 = { estado: "fallido", resultado: { error: { codigo: "motor", mensaje: "spec.json no vale" } } };
    await crear({ estilo: ESTILO }, () => json({ trabajo_id: "V1" }, 202), true);
    await esperar(() => caja.textContent?.includes(ES("v2.f7.auto_no_pasa", { nombre: "Nuevo", error: "spec.json no vale" })), "no pasa");
  });

  it("si no se puede lanzar la validación, lo dice", async () => {
    await crear({ estilo: ESTILO }, () => json({ error: { codigo: "estilo_incompleto", mensaje: "A la carpeta del estilo le falta: transcripcion.json." } }, 409), true);
    await esperar(() => caja.textContent?.includes(ES("v2.f7.auto_no_lanzada", { nombre: "Nuevo", error: "A la carpeta del estilo le falta: transcripcion.json." })), "no lanzada");
  });

  it("el texto de arriba ya no pide pulsar «Validar»", async () => {
    await crear({ estilo: ESTILO }, () => json({ trabajo_id: "V1" }, 202), true);
    expect(caja.textContent).toContain(ES("v2.f7.add_sub"));
    expect(caja.textContent).not.toContain(ES("e.add_sub"));
  });
});
