// @vitest-environment jsdom
// A1 · invitar sin SMTP: «Copiar enlace de invitación» pide a la ruta el enlace (modo enlace), lo copia al portapapeles
// y explica que hay que mandárselo a la persona. Con fetch y portapapeles simulados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { FormInvitar } from "@/componentes/EqInvitar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HUGO = "01JCJ0HN000000000000000000";
const ENLACE = "http://127.0.0.1:54321/auth/v1/verify?token=t0k&type=invite";
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root;
let caja: HTMLDivElement;
let cuerpos: Record<string, unknown>[];
let writeText: ReturnType<typeof vi.fn>;

const DOS = "01JCD0S0000000000000000000";
async function pintar(respuesta: () => Response, dos = false) {
  cuerpos = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    cuerpos.push(JSON.parse(String(init?.body)));
    return respuesta();
  }));
  await act(async () => {
    raiz.render(createElement(ProveedorIdioma, null, createElement(FormInvitar, { rol: "director", clientes: [{ id: HUGO, nombre: "Hugo", rol: "director" }, ...(dos ? [{ id: DOS, nombre: "Dos", rol: "director" }] : [])] as never, activo: HUGO, alHecho: () => {}, alCancelar: () => {} })));
  });
  const email = document.querySelector<HTMLInputElement>("#f2-inv-email")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(email, "nuevo@prueba.local");
    email.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const boton = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === t) ?? null;
async function pulsarCopiar() {
  const b = boton("Copiar enlace de invitación");
  expect(b).not.toBeNull();
  await act(async () => b!.click());
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}

beforeEach(() => {
  localStorage.removeItem("mclips_idioma");
  writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("FormInvitar · Copiar enlace de invitación", () => {
  it("pide el enlace con modo enlace, lo copia y explica que hay que mandarlo", async () => {
    await pintar(() => json({ ok: true, enlace: ENLACE }));
    await pulsarCopiar();
    expect(cuerpos).toEqual([{ email: "nuevo@prueba.local", rol: "clipper", cliente_id: HUGO, modo: "enlace" }]);
    expect(writeText).toHaveBeenCalledWith(ENLACE);
    const estado = document.querySelector('[role="status"]')!.textContent!;
    expect(estado).toMatch(/enlace copiado/i);
    expect(estado).toMatch(/mándaselo/i);
    // Si el portapapeles falla, el enlace está a la vista para copiarlo a mano.
    expect(document.querySelector<HTMLInputElement>("input[readonly]")!.value).toBe(ENLACE);
  });

  it("auditoría 21-dic: si el portapapeles falla (Safari tras esperar a la red), no dice «copiado» y señala el campo", async () => {
    writeText.mockRejectedValueOnce(new Error("NotAllowedError"));
    await pintar(() => json({ ok: true, enlace: ENLACE }));
    await pulsarCopiar();
    const estado = document.querySelector('[role="status"]')!.textContent!;
    expect(estado).not.toMatch(/enlace copiado/i);
    expect(estado).toMatch(/no pude copiar/i);
    const campo = document.querySelector<HTMLInputElement>("input[readonly]")!;
    expect(campo.value).toBe(ENLACE);
    expect(document.activeElement).toBe(campo);
  });

  it("si ya tiene cuenta, no copia nada y lo dice", async () => {
    await pintar(() => json({ ok: true, enlace: null }));
    await pulsarCopiar();
    expect(writeText).not.toHaveBeenCalled();
    expect(document.querySelector('[role="status"]')!.textContent).toMatch(/ya tiene cuenta/);
  });

  it("si la ruta falla, enseña su mensaje", async () => {
    await pintar(() => json({ error: { codigo: "sin_enlace", mensaje: "Hoy ya van 20 invitaciones en este cliente. Prueba mañana." } }, 502));
    await pulsarCopiar();
    expect(writeText).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')!.textContent).toMatch(/20 invitaciones/);
  });

  it("opción a (21-dic): con varios clientes no pide enlace (solo es para quien no tiene otros clientes) y pide el email", async () => {
    await pintar(() => json({ ok: true, enlace: ENLACE }), true);
    const dos = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((c) => !c.checked)!;
    await act(async () => dos.click());
    await pulsarCopiar();
    expect(cuerpos).toEqual([]);
    expect(writeText).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')!.textContent).toMatch(/un solo cliente.*Enviar invitación/);
  });
});
