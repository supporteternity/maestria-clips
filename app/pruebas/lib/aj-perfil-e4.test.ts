// @vitest-environment jsdom
// E4 · tarjeta «Mi perfil» de Ajustes (V.ajustes de la maqueta-v2): sale en modo central a los roles SIN Ajustes globales,
// guarda nombre y carpeta, avisa a la cabecera (EVENTO_SESION) para el saludo y pide el email de cambiar la contraseña.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(), usePathname: () => "/ajustes", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { AjPerfil } = await import("@/componentes/AjPerfil");
const { EVENTO_SESION } = await import("@/componentes/Cabecera");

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

function servidor(opciones: { modo?: string; rol?: string | null; patch?: (c: Record<string, unknown>) => Response } = {}) {
  const llamadas: Llamada[] = [];
  let perfil = { nombre: "Mateo", email: "mateo@prueba.local", carpeta_drive: null as string | null };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const url = String(entrada);
      const metodo = init?.method ?? "GET";
      const cuerpo = init?.body ? JSON.parse(String(init.body)) : undefined;
      llamadas.push({ url, metodo, cuerpo });
      if (url === "/api/sesion") return json({ modo: opciones.modo ?? "central", hay_cuenta: true, sesion_abierta: true, rol: opciones.rol === undefined ? "clipper" : opciones.rol });
      if (url === "/api/central/perfil" && metodo === "GET") return json(perfil);
      if (url === "/api/central/perfil" && metodo === "PATCH") {
        if (opciones.patch) return opciones.patch(cuerpo);
        perfil = { ...perfil, nombre: String(cuerpo.nombre).trim(), carpeta_drive: cuerpo.carpeta_drive || null };
        return json(perfil);
      }
      if (url === "/api/central/perfil/contrasena") return json({ enviado: true });
      return json({ error: { codigo: "no", mensaje: url } }, 404);
    }),
  );
  return llamadas;
}

async function pintar() {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(AjPerfil))));
}

const campo = (nombre: string) => caja.querySelector(`[name="${nombre}"]`) as HTMLInputElement;
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.includes(texto)) as HTMLButtonElement;

function escribir(input: HTMLInputElement, valor: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  set.call(input, valor);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Mi perfil (E4)", () => {
  it.each(["clipper", "usuario", "director", "admin", null])("sale con rol %s y enseña nombre, email (solo lectura) y carpeta", async (rol) => {
    servidor({ rol });
    await pintar();
    await esperar(() => caja.querySelector("[data-mi-perfil]"), "la tarjeta");
    expect(caja.textContent).toContain("Mi perfil");
    expect(campo("nombre").value).toBe("Mateo");
    expect(campo("email").value).toBe("mateo@prueba.local");
    expect(campo("email").readOnly).toBe(true);
    expect(campo("carpeta_drive").value).toBe("");
    expect(caja.textContent).toContain("Mi carpeta de Drive (revisiones)");
    expect(boton("Cambiar contraseña")).toBeTruthy();
  });

  it("al superadmin (tiene Ajustes globales) no le sale y no pregunta por el perfil", async () => {
    const llamadas = servidor({ rol: "superadmin" });
    await pintar();
    await esperar(() => llamadas.some((l) => l.url === "/api/sesion"), "la sesión");
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(caja.querySelector("[data-mi-perfil]")).toBeNull();
    expect(llamadas.some((l) => l.url.startsWith("/api/central/perfil"))).toBe(false);
  });

  it("en modo local no sale", async () => {
    const llamadas = servidor({ modo: "local" });
    await pintar();
    await esperar(() => llamadas.length > 0, "la sesión");
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(caja.innerHTML).toBe("");
  });

  it("guarda nombre y carpeta, dice «Perfil guardado» y avisa a la cabecera para el saludo", async () => {
    const llamadas = servidor();
    const aviso = vi.fn();
    window.addEventListener(EVENTO_SESION, aviso);
    await pintar();
    await esperar(() => campo("nombre"), "el formulario");
    await act(async () => {
      escribir(campo("nombre"), "Mateo Ruiz");
      escribir(campo("carpeta_drive"), "https://drive.google.com/drive/folders/abc");
    });
    await act(async () => boton("Guardar").click());
    await esperar(() => caja.textContent?.includes("Perfil guardado"), "el aviso de guardado");
    expect(llamadas.find((l) => l.metodo === "PATCH")!.cuerpo).toEqual({ nombre: "Mateo Ruiz", carpeta_drive: "https://drive.google.com/drive/folders/abc" });
    expect(aviso).toHaveBeenCalled();
    window.removeEventListener(EVENTO_SESION, aviso);
  });

  it("con el nombre vacío no llama y lo dice junto al campo", async () => {
    const llamadas = servidor();
    await pintar();
    await esperar(() => campo("nombre"), "el formulario");
    await act(async () => escribir(campo("nombre"), "   "));
    await act(async () => boton("Guardar").click());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("Escribe tu nombre");
    expect(campo("nombre").getAttribute("aria-invalid")).toBe("true");
    expect(llamadas.some((l) => l.metodo === "PATCH")).toBe(false);
  });

  it("el error del servidor (carpeta mal) se enseña y marca el campo", async () => {
    servidor({
      patch: () => json({ error: { codigo: "datos_invalidos", mensaje: "La carpeta de Drive tiene que ser un enlace…", campo: "carpeta_drive" } }, 400),
    });
    await pintar();
    await esperar(() => campo("carpeta_drive"), "el formulario");
    await act(async () => escribir(campo("carpeta_drive"), "https://otra.cosa/x"));
    await act(async () => boton("Guardar").click());
    await esperar(() => caja.querySelector("[role=alert]"), "el error");
    expect(caja.querySelector("[role=alert]")!.textContent).toContain("La carpeta de Drive");
    expect(campo("carpeta_drive").getAttribute("aria-invalid")).toBe("true");
  });

  it("«Cambiar contraseña» pide el email y dice «Te enviamos un email…»", async () => {
    const llamadas = servidor();
    await pintar();
    await esperar(() => boton("Cambiar contraseña"), "el botón");
    await act(async () => boton("Cambiar contraseña").click());
    await esperar(() => caja.textContent?.includes("Te enviamos un email para cambiar la contraseña"), "el aviso");
    expect(llamadas.filter((l) => l.url === "/api/central/perfil/contrasena" && l.metodo === "POST")).toHaveLength(1);
  });

  it("en inglés", async () => {
    localStorage.setItem("mclips_idioma", "en");
    servidor();
    await pintar();
    await esperar(() => caja.querySelector("[data-mi-perfil]"), "la tarjeta");
    await esperar(() => caja.textContent?.includes("My profile"), "en inglés");
    expect(caja.textContent).toContain("Change password");
  });
});
