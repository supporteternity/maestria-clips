// @vitest-environment jsdom
// H11 (auditoría, FR-045 · regla 22): Inicio con la API caída no enseña cosas falsas («Todo al día», «Aún no hay reels…»)
// ni manda a la entrada. Distingue «no se pudo leer» de «vacío»: aviso con Reintentar. Solo va a /bienvenida si la API
// responde que no hay sesión. H12: un trabajo fallido reciente sigue en «Lo que toca hoy» con su mensaje.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";

const reemplazar = vi.fn();
// El router de Next es estable entre pintadas: el doble también (si no, el efecto de Inicio se repetiría sin fin).
const ROUTER = { push: () => undefined, replace: reemplazar };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER, usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { Inicio } = await import("@/componentes/Inicio");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

const VACIAS: Record<string, unknown> = {
  "/api/brutos": { brutos: [{ id: "B1" }] },
  "/api/clips": { clips: [] },
  "/api/publicaciones": { publicaciones: [] },
  "/api/metricas": { metricas: [] },
  "/api/trabajos": { trabajos: [] },
  "/api/competencia": { competencia: [{ id: "K1", usuario: "rival" }] },
  "/api/conexiones": { conexiones: [{ servicio: "claude", configurada: true }] },
  "/api/cuentas": { cuentas: [], versiones_listas: {} },
  "/api/galeria": { brutos: [] },
};

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
  reemplazar.mockReset();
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

async function pintar(responder: (url: string) => Response | Promise<Response>) {
  const fetchFalso = vi.fn(async (entrada: RequestInfo | URL) => responder(String(entrada)));
  vi.stubGlobal("fetch", fetchFalso);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(Inicio))));
  return fetchFalso;
}

const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const ES = (c: Parameters<typeof traducir>[1]) => traducir("es", c);

describe("Inicio con la API caída (H11)", () => {
  it("si /api/sesion falla no manda a /bienvenida: avisa con Reintentar, y al reintentar con la API viva pinta Inicio", async () => {
    let viva = false;
    await pintar((url) => {
      if (!viva) throw new TypeError("Failed to fetch");
      if (url === "/api/sesion") return json({ hay_cuenta: true, sesion_abierta: true, persona: null });
      return json(VACIAS[url] ?? {});
    });
    await esperar(() => boton(ES("app.reintentar")), "el botón Reintentar");
    expect(reemplazar).not.toHaveBeenCalled();
    expect(caja.querySelector("[role=alert]")?.textContent).toContain(ES("app.error_red"));
    viva = true;
    await act(async () => boton(ES("app.reintentar"))!.click());
    await esperar(() => caja.textContent?.includes(ES("f6.hoy")), "Inicio pintado");
    expect(caja.querySelector("[role=alert]")).toBeNull();
    expect(reemplazar).not.toHaveBeenCalled();
  });

  it("si la API responde que no hay sesión, sí manda a /bienvenida", async () => {
    await pintar((url) => (url === "/api/sesion" ? json({ hay_cuenta: false, sesion_abierta: false, persona: null }) : json({})));
    await esperar(() => reemplazar.mock.calls.length > 0, "la redirección");
    expect(reemplazar).toHaveBeenCalledWith("/bienvenida");
  });

  it("si fallan los datos no dice «Todo al día»: avisa con Reintentar", async () => {
    await pintar((url) => {
      if (url === "/api/sesion") return json({ hay_cuenta: true, sesion_abierta: true, persona: null });
      return json({ error: { codigo: "error_interno", mensaje: "Algo falló." } }, 500);
    });
    await esperar(() => caja.textContent?.includes(ES("f6.hoy")), "Inicio pintado");
    expect(caja.textContent).not.toContain(ES("f6.al_dia"));
    expect(caja.querySelector("[role=alert]")?.textContent).toContain(ES("app.error_red"));
    expect(boton(ES("app.reintentar"))).not.toBeNull();
  });

  it("sin red, el aviso es el común de «sin conexión» (useFalloRed)", async () => {
    await pintar((url) => {
      if (url === "/api/sesion") return json({ hay_cuenta: true, sesion_abierta: true, persona: null });
      return json({ error: { codigo: "sin_conexion", mensaje: "Sin conexión." } }, 503);
    });
    await esperar(() => caja.querySelector("[role=alert]"), "el aviso");
    expect(caja.querySelector("[role=alert]")?.textContent).toContain(ES("app.sin_conexion"));
  });

  it("con todo leído y vacío sigue diciendo «Todo al día» y, sin metas, el botón para ponerlas; sin aviso", async () => {
    await pintar((url) => (url === "/api/sesion" ? json({ hay_cuenta: true, sesion_abierta: true, persona: null }) : json(VACIAS[url] ?? {})));
    await esperar(() => caja.textContent?.includes(ES("f6.hoy")), "Inicio pintado");
    expect(caja.textContent).toContain(ES("f6.al_dia"));
    expect(caja.textContent).toContain(ES("ini.hoy_obj_vacio"));
    expect(caja.querySelector("[role=alert]")).toBeNull();
  });
});
