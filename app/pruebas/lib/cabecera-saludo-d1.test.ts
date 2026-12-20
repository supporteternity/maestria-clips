// @vitest-environment jsdom
// D1 (pasada visual): en Inicio, la cabecera saluda con el nombre de la persona del central, como la maqueta v2
// («Buenas tardes, Mateo R.»). En modo local (sin nombre) sigue igual: solo el saludo.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CabeceraVista, cargarEstadoCabecera } = await import("@/componentes/Cabecera");
type Estado = Parameters<typeof CabeceraVista>[0]["estado"];

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function tituloCon(estado: Estado, ruta = "/"): Promise<string> {
  // 16:00 en Mazatlán (UTC-7) = «Buenas tardes».
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T23:00:00Z"));
  // El onboarding automático (OnboardingV2) también pide su progreso: que reciba una respuesta con su forma.
  const onboarding = { progreso: { plataforma: "mac", hechos: [], pospuesto: false }, pasos: [], mostrar: false };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      new Response(JSON.stringify(String(url).startsWith("/api/central/formacion/onboarding") ? onboarding : { clientes: [] }), { status: 200 }),
    ),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta, estado }, null))));
  return caja.querySelector(".cabecera .titulo")?.textContent ?? "";
}

const base = { sesion: true, nombre: "Hugo", email: "mateo@prueba.local", errores: 0 };

describe("saludo de la cabecera (D1)", () => {
  it("modo central: «Buenas tardes, <nombre>» en Inicio", async () => {
    expect(await tituloCon({ ...base, rol: "clipper", quien: "Mateo" })).toBe("Buenas tardes, Mateo");
  });

  it("modo local (sin nombre de persona): solo el saludo, como antes", async () => {
    expect(await tituloCon(base)).toBe("Buenas tardes");
  });

  it("fuera de Inicio, el nombre de la pantalla sin saludo", async () => {
    expect(await tituloCon({ ...base, rol: "clipper", quien: "Mateo" }, "/pagos")).not.toContain("Mateo");
  });
});

describe("cargarEstadoCabecera lee el nombre del central", () => {
  const respuestas = (sesion: unknown) =>
    vi.fn(async (url: string) => new Response(JSON.stringify(url === "/api/sesion" ? sesion : { nombre: "Hugo", errores: [] }), { status: 200 }));

  it("con `nombre` en GET /api/sesion (modo central) lo guarda en `quien`", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("fetch", respuestas({ modo: "central", hay_cuenta: true, sesion_abierta: true, persona: { id: "P", email: "m@x.test" }, rol: "clipper", nombre: "  Mateo R. " }));
    expect((await cargarEstadoCabecera()).quien).toBe("Mateo R.");
  });

  it("sin nombre (vacío o modo local) no hay `quien`", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal("fetch", respuestas({ modo: "central", hay_cuenta: true, sesion_abierta: true, persona: { id: "P", email: "m@x.test" }, rol: "clipper", nombre: " " }));
    expect((await cargarEstadoCabecera()).quien).toBeUndefined();
    vi.stubGlobal("fetch", respuestas({ hay_cuenta: true, sesion_abierta: true, persona: { id: "P", email: "m@x.test" } }));
    expect((await cargarEstadoCabecera()).quien).toBeUndefined();
  });
});

// Prueba en navegador del Inicio central (19-dic): el clipper recibía 403 de GET /api/errores en cada carga.
// Solo se pide con `ver_logs` (superadmin y admin) en modo central; en modo local, siempre, como antes.
describe("cargarEstadoCabecera pide /api/errores solo si el rol puede verlos", () => {
  const pedidasCon = async (sesion: Record<string, unknown>): Promise<string[]> => {
    const pedidas: string[] = [];
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        pedidas.push(String(url));
        return new Response(JSON.stringify(url === "/api/sesion" ? sesion : { nombre: "Hugo", errores: [] }), { status: 200 });
      }),
    );
    await cargarEstadoCabecera();
    return pedidas;
  };
  const central = { modo: "central", hay_cuenta: true, sesion_abierta: true, persona: { id: "P", email: "m@x.test" } };

  it.each(["clipper", "director", "admin_clippers", "usuario"])("modo central, %s: no la pide", async (rol) => {
    expect(await pedidasCon({ ...central, rol })).not.toContain("/api/errores?estado=pendientes");
  });

  it.each(["superadmin", "admin"])("modo central, %s: la pide", async (rol) => {
    expect(await pedidasCon({ ...central, rol })).toContain("/api/errores?estado=pendientes");
  });

  it("modo local: la pide, como antes", async () => {
    expect(await pedidasCon({ hay_cuenta: true, sesion_abierta: true, persona: { email: "a@x.test" } })).toContain("/api/errores?estado=pendientes");
  });
});
