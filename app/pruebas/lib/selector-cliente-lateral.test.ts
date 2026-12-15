// @vitest-environment jsdom
// B4 (integración de la oleada 2): el selector de cliente va en la barra lateral, encima del menú, solo en modo central
// (con rol). Como `pintar()` de docs/maqueta-v2.html: «Todos los clientes» solo para superadmin y admin.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Rol } from "@/lib/central/tipos";

vi.mock("next/navigation", () => {
  const router = { push: () => undefined, replace: () => undefined };
  return { useSearchParams: () => new URLSearchParams(), usePathname: () => "/", useRouter: () => router };
});

const { ProveedorIdioma } = await import("@/componentes/Idioma");
const { CabeceraVista } = await import("@/componentes/Cabecera");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const CLIENTES = [
  { id: "01JCCR1S000000000000000000", nombre: "Fernando Ortiz", rol: "admin" },
  { id: "01JCJ0HN000000000000000000", nombre: "Hugo · Digital Guidance", rol: "admin" },
];

let raiz: Root | null = null;
let caja: HTMLDivElement;
let pedidas: string[] = [];

afterEach(async () => {
  if (raiz) await act(async () => raiz!.unmount());
  raiz = null;
  caja?.remove();
  vi.unstubAllGlobals();
});

async function pintar(rol?: Rol) {
  pedidas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: RequestInfo | URL) => {
      const url = String(entrada);
      pedidas.push(url);
      if (url === "/api/central/clientes") return json({ clientes: CLIENTES, activo: CLIENTES[1].id });
      if (url === "/api/marca/publica") return json({ tiene_logo: false });
      return json({ error: { codigo: "no_encontrado", mensaje: "no" } }, 404);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  const estado = { sesion: true, nombre: "Hugo", email: "m@x.test", errores: 0, ...(rol ? { rol } : {}) };
  await act(async () => raiz!.render(createElement(ProveedorIdioma, null, createElement(CabeceraVista, { ruta: "/", estado }, createElement("p", null, "C")))));
  for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
}

const selector = () => caja.querySelector<HTMLSelectElement>("aside select#f2-selector-cliente");
const opciones = () => [...(selector()?.options ?? [])].map((o) => o.textContent);

describe("selector de cliente en la barra lateral", () => {
  it("con rol: sale en la barra lateral, encima del menú", async () => {
    await pintar("director");
    const s = selector();
    expect(s).not.toBeNull();
    const nav = caja.querySelector("aside nav")!;
    expect(s!.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(s!.value).toBe(CLIENTES[1].id);
  });

  it("en modo local (sin rol): no sale ni se pide la lista", async () => {
    await pintar();
    expect(selector()).toBeNull();
    expect(pedidas).not.toContain("/api/central/clientes");
  });

  it("«Todos los clientes» solo para superadmin y admin", async () => {
    for (const rol of ["superadmin", "admin"] as const) {
      await pintar(rol);
      expect(opciones()).toEqual(["Todos los clientes", "Fernando Ortiz", "Hugo · Digital Guidance"]);
      await act(async () => raiz!.unmount());
      raiz = null;
      caja.remove();
    }
    for (const rol of ["director", "clipper"] as const) {
      await pintar(rol);
      expect(opciones()).toEqual(["Fernando Ortiz", "Hugo · Digital Guidance"]);
      await act(async () => raiz!.unmount());
      raiz = null;
      caja.remove();
    }
  });

  it("admin de clippers y usuario: sin selector (como la maqueta)", async () => {
    for (const rol of ["admin_clippers", "usuario"] as const) {
      await pintar(rol);
      expect(selector()).toBeNull();
      await act(async () => raiz!.unmount());
      raiz = null;
      caja.remove();
    }
  });
});
