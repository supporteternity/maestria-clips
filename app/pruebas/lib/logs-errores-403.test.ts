// @vitest-environment jsdom
// R4 · en modo central, GET /api/errores da 403 a quien no tiene «ver_logs»: la pestaña Errores de Logs enseña el aviso
// de permiso (como Actividad), no «error de red». useCarga sigue igual para las demás pantallas: 403 → «red».
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { traducir } from "@/i18n/textos";
import { leerCarga, type Carga } from "@/componentes/useCarga";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("pestana=errores");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/logs", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { Logs } = await import("@/componentes/Logs");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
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

const r403 = () => ({ error: { codigo: "sin_permiso", mensaje: "No" }, estado: 403 });

describe("useCarga y el 403", () => {
  it("por defecto, como antes: 401 «sin sesión» y 403 «red» (las demás pantallas no cambian)", async () => {
    const vistos: Carga<string>[] = [];
    await leerCarga<string>("/api/x", { actual: 0 }, (c) => vistos.push(c), async () => r403());
    expect(vistos.filter((c) => !c.cargando)).toEqual([{ cargando: false, fallo: "red" }]);
  });

  it("si se pide, el 403 es «sin permiso» (y el 401 sigue siendo «sin sesión»)", async () => {
    const vistos: Carga<string, "sin_sesion" | "sin_permiso" | "red">[] = [];
    const turnos = { actual: 0 };
    await leerCarga<string, "sin_sesion" | "sin_permiso" | "red">("/api/x", turnos, (c) => vistos.push(c), async () => r403(), { permiso: true });
    await leerCarga<string, "sin_sesion" | "sin_permiso" | "red">("/api/x", turnos, (c) => vistos.push(c), async () => ({ error: { codigo: "sin_sesion", mensaje: "" }, estado: 401 }), { permiso: true });
    expect(vistos.filter((c) => !c.cargando)).toEqual([{ cargando: false, fallo: "sin_permiso" }, { cargando: false, fallo: "sin_sesion" }]);
  });
});

describe("Logs → Errores con 403 (modo central sin ver_logs)", () => {
  it("enseña el aviso de permiso, no el de red", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL) => {
        const url = String(entrada);
        if (url.startsWith("/api/errores")) return json({ error: { codigo: "sin_permiso", mensaje: "Tu rol no ve los registros." } }, 403);
        if (url.startsWith("/api/actividad")) return json({ actividad: [] });
        return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(Logs))));
    await esperar(() => caja.querySelector('[role="alert"]'), "el aviso");
    expect(caja.textContent).toContain(traducir("es", "logs.sin_permiso"));
    expect(caja.textContent).not.toContain(traducir("es", "app.error_red"));
  });
});
