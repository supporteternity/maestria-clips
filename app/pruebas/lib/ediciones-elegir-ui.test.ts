// @vitest-environment jsdom
// Mejoras 19-dic: «Elige una edición» (VEdiciones). Cada edición hecha enseña su estilo, «Elegir esta» (devuelve su clip
// editado) y «Guardar como estilo» (POST /api/ediciones/:id/guardar-estilo con el nombre por defecto o el escrito).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { VEdiciones } from "@/componentes/VEdiciones";
import { traducir } from "@/i18n/textos";
import type { EdicionVista } from "@/lib/galeria-vista";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ES = (c: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", c, v);
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ed = (id: string, numero: number, estado: string, clip_id: string | null, estilo: string): EdicionVista => ({
  id, numero, padre_id: null, origen: "estilo", pedido: null, estado, clip_id, estilo: { id: `S${numero}`, nombre: estilo }, creado_en: "2026-12-19T10:00:00Z",
});

let raiz: Root;
let caja: HTMLDivElement;
let cuerpos: unknown[];
const boton = (texto: string, dentro: ParentNode = caja) => [...dentro.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  cuerpos = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const cuerpo = JSON.parse(String(init?.body));
      cuerpos.push(cuerpo);
      return json({ estilo: { id: "N1", nombre: cuerpo.nombre } }, 201);
    }),
  );
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});

afterEach(() => {
  act(() => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
});

describe("VEdiciones", () => {
  it("cada edición con su estilo; «Elegir esta» solo en las hechas y devuelve su clip; «Guardar como estilo» manda el nombre por defecto", async () => {
    const alElegir = vi.fn();
    await act(async () =>
      raiz.render(createElement(ProveedorIdioma, null, createElement(VEdiciones, { ediciones: [ed("E2", 2, "en_curso", null, "Motion"), ed("E1", 1, "hecha", "K1", "Viral")], bloqueado: false, alElegir }))),
    );
    const [enCurso, hecha] = [...caja.querySelectorAll("li")];
    expect(enCurso.textContent).toContain("Motion");
    expect(boton(ES("v2.elegir_esta"), enCurso)).toBeNull();
    expect(hecha.textContent).toContain("Viral");
    await act(async () => boton(ES("v2.elegir_esta"), hecha)!.click());
    expect(alElegir).toHaveBeenCalledWith("K1");

    await act(async () => boton(ES("v2.guardar_estilo"), hecha)!.click());
    expect((caja.querySelector("#gest-E1") as HTMLInputElement).value).toBe(ES("v2.copia_de_edicion", { estilo: "Viral" }));
    await act(async () => boton(ES("v2.guardar_estilo_si"), hecha)!.click());
    for (let i = 0; i < 50 && !caja.textContent?.includes(ES("v2.guardar_estilo_ok", { nombre: "Viral (copia de edición)" })); i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(cuerpos).toEqual([{ nombre: "Viral (copia de edición)" }]);
    expect(caja.textContent).toContain(ES("v2.guardar_estilo_ok", { nombre: "Viral (copia de edición)" }));
  });
});
