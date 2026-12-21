// @vitest-environment jsdom
// Tarjeta «Contraseña» de Ajustes (spec 2026-12-19-cambiar-contrasena-design): en modo central y para todos los roles
// (también el superadmin). Cambia la contraseña con la actual y la nueva (PUT), o pide el email si no recuerda la actual (POST).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(), usePathname: () => "/ajustes", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { AjContrasena } = await import("@/componentes/AjContrasena");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
  localStorage.clear();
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

interface Llamada {
  url: string;
  metodo: string;
  cuerpo: unknown;
}

function servidor(opciones: { modo?: string; rol?: string | null; put?: () => Response } = {}) {
  const llamadas: Llamada[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? "GET";
      llamadas.push({ url, metodo, cuerpo: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url === "/api/sesion") return json({ modo: opciones.modo ?? "central", hay_cuenta: true, sesion_abierta: true, rol: opciones.rol === undefined ? "superadmin" : opciones.rol });
      if (url === "/api/central/perfil/contrasena" && metodo === "PUT") return opciones.put ? opciones.put() : json({ cambiada: true });
      if (url === "/api/central/perfil/contrasena" && metodo === "POST") return json({ enviado: true });
      return json({ error: { codigo: "no", mensaje: url } }, 404);
    }),
  );
  return llamadas;
}

async function pintar() {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AjContrasena))));
}

const campo = (nombre: string) => caja.querySelector(`[name="${nombre}"]`) as HTMLInputElement;
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;
const cambios = (ll: Llamada[]) => ll.filter((l) => l.url === "/api/central/perfil/contrasena" && l.metodo === "PUT");

function escribir(input: HTMLInputElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function rellenar(actual: string, nueva: string, repetir = nueva) {
  await esperar(() => campo("actual"), "el formulario");
  await act(async () => {
    escribir(campo("actual"), actual);
    escribir(campo("nueva"), nueva);
    escribir(campo("repetir"), repetir);
  });
}

describe("tarjeta «Contraseña»", () => {
  it("sale al superadmin en modo central, con campos de contraseña y autocompletar correcto", async () => {
    servidor();
    await pintar();
    await esperar(() => caja.querySelector("#contrasena"), "la tarjeta");
    expect(campo("actual").type).toBe("password");
    expect(campo("actual").autocomplete).toBe("current-password");
    expect(campo("nueva").autocomplete).toBe("new-password");
    expect(campo("repetir").autocomplete).toBe("new-password");
  });

  it("en modo local no sale", async () => {
    const llamadas = servidor({ modo: "local" });
    await pintar();
    await esperar(() => llamadas.some((l) => l.url === "/api/sesion"), "la sesión");
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(caja.querySelector("#contrasena")).toBeNull();
  });

  it("cambia la contraseña con la actual y la nueva, avisa y vacía los campos", async () => {
    const llamadas = servidor();
    await pintar();
    await rellenar("vieja-1234", "nueva-segura-1");
    await act(async () => boton("Cambiar contraseña").click());
    await esperar(() => caja.textContent?.includes("Contraseña cambiada"), "el aviso");
    expect(cambios(llamadas)).toEqual([{ url: "/api/central/perfil/contrasena", metodo: "PUT", cuerpo: { actual: "vieja-1234", nueva: "nueva-segura-1" } }]);
    expect(campo("actual").value).toBe("");
    expect(campo("nueva").value).toBe("");
  });

  it("si las dos nuevas no coinciden o son cortas, lo dice sin llamar al servidor", async () => {
    const llamadas = servidor();
    await pintar();
    await rellenar("vieja-1234", "nueva-segura-1", "otra-cosa-22");
    await act(async () => boton("Cambiar contraseña").click());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("no coinciden");
    expect(campo("repetir").getAttribute("aria-invalid")).toBe("true");
    await rellenar("vieja-1234", "corta");
    await act(async () => boton("Cambiar contraseña").click());
    await esperar(() => caja.querySelector("[role=alert]")?.textContent?.includes("entre 8 y 72"), "el error de largo");
    expect(cambios(llamadas)).toHaveLength(0);
  });

  it("con la actual mal, enseña el error del servidor en el campo «actual»", async () => {
    servidor({ put: () => json({ error: { codigo: "contrasena_actual_mal", mensaje: "La contraseña actual no es correcta.", campo: "actual" } }, 400) });
    await pintar();
    await rellenar("mala", "nueva-segura-1");
    await act(async () => boton("Cambiar contraseña").click());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("La contraseña actual no es correcta.");
    expect(campo("actual").getAttribute("aria-invalid")).toBe("true");
  });

  it("«¿No recuerdas la actual?» pide el email", async () => {
    const llamadas = servidor({ rol: "clipper" });
    await pintar();
    await esperar(() => boton("No recuerdas la actual"), "el enlace");
    await act(async () => boton("No recuerdas la actual").click());
    await esperar(() => caja.textContent?.includes("Te enviamos un email"), "el aviso");
    expect(llamadas.filter((l) => l.url === "/api/central/perfil/contrasena" && l.metodo === "POST")).toHaveLength(1);
  });

  it("en inglés", async () => {
    localStorage.setItem("mclips_idioma", "en");
    servidor();
    await pintar();
    await esperar(() => caja.textContent?.includes("Current password"), "en inglés");
    expect(caja.textContent).toContain("Change password");
    expect(caja.textContent).toContain("Forgot the current one?");
  });
});

describe("tarjeta «Contraseña» a 375 px", () => {
  it("el botón «¿No recuerdas la actual?» puede partir su texto (no se sale de la pantalla en el móvil)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const fuente = fs.readFileSync(path.join(__dirname, "../../src/componentes/AjContrasena.tsx"), "utf8");
    expect(fuente).toMatch(/className="btn btn-borde whitespace-normal[^"]*" onClick=\{\(\) => void pedirEmail\(\)\}/);
  });
});
