// @vitest-environment jsdom
// D1 (pasada visual): en 375 px la cabecera dejaba ~100 px al texto (☰ + buscar + tema + campana), y la fecha («MARTES,
// 15 DE DICIEMBRE») salía en 3 líneas y el saludo («Buenas noches, Ana») en otras 3. Por debajo de 600 px los botones van
// en una fila (☰ a la izquierda, el resto a la derecha) y el texto debajo con todo el ancho; la fecha, en una línea con «…».
// En 1440 px no cambia nada: las clases solo actúan por debajo de 600 px (salvo la fecha, que allí ya cabe en una línea).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("next/navigation", () => {
  const params = new URLSearchParams("");
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => params, usePathname: () => "/", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CabeceraVista } = await import("@/componentes/Cabecera");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let caja: HTMLDivElement;

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});

async function cabecera(): Promise<HTMLElement> {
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
  const estado = { sesion: true, nombre: "Hugo", email: "ana@prueba.local", errores: 0, rol: "clipper" as const, quien: "Ana" };
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta: "/", estado }, null))));
  const c = caja.querySelector<HTMLElement>("header.cabecera");
  if (!c) throw new Error("sin cabecera");
  return c;
}

const clases = (el: Element | null | undefined) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("cabecera en 375 px (D1)", () => {
  it("por debajo de 600 px la cabecera se parte en dos filas: botones arriba, texto debajo a todo el ancho", async () => {
    const c = await cabecera();
    expect(clases(c)).toContain("max-[599px]:flex-wrap");
    const texto = c.querySelector(".fecha")?.parentElement;
    expect(clases(texto)).toEqual(expect.arrayContaining(["max-[599px]:order-last", "max-[599px]:basis-full"]));
    // ☰ a la izquierda y buscar, tema y campana a la derecha.
    expect(clases(c.querySelector(".boton-menu"))).toContain("max-[599px]:mr-auto");
  });

  it("la fecha va en una línea con «…» (no se parte)", async () => {
    const c = await cabecera();
    expect(clases(c.querySelector(".fecha"))).toContain("truncate");
  });
});
