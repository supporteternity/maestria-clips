// @vitest-environment jsdom
// P9 (FR-016): «El sistema DEBE ofrecer teleprompter para grabar el guion, y permitir llevar el bruto al Editor.»
// En la app: guion en /guiones → «Teleprompter» (el texto a pantalla completa) → «Subir el bruto» (o «Grabar y editar»)
// lleva a Editar (/versiones?grabar=<guion>) → el bruto subido sale en la lista → sus clips llevan al Editor.
// Desde la 0019 la subida lleva el `guion_id` del guion del teleprompter (regla 57; pruebas en api/bruto-guion.test.ts y lib/bruto-guion-ui.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVideos } from "@/componentes/BVideos";
import { GGuiones } from "@/componentes/GGuiones";
import { traducir } from "@/i18n/textos";
import { urlGrabar } from "@/lib/guiones-ui";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/guiones" }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const GUION = { id: "G1", estructura_id: null, tema: "Mi tema", texto: "Hola, esto es lo que voy a leer en el teleprompter.", version: 1, creado_en: "2026-12-11T10:00:00Z" };
const BRUTO = { id: "B1", origen: "archivo", url: null, nombre: "grabacion.mp4", creado_en: "2026-12-12T10:00:00Z", duracion_s: 40, transcripcion_ruta: "t.json" };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const ES = (c: Parameters<typeof traducir>[1]) => traducir("es", c);

let raiz: Root;
let caja: HTMLDivElement;
let subido = false;
const posts: unknown[] = [];

async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 200; i++) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

afterEach(async () => {
  await act(async () => raiz.unmount());
  caja.remove();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

describe("Teleprompter → bruto → Editor (P9, FR-016)", () => {
  it("se graba el guion con el teleprompter, «Subir el bruto» lleva a subirlo y sus clips llevan a Versiones (Editor)", async () => {
    localStorage.setItem("mclips_idioma", "es");
    Element.prototype.scrollIntoView = () => undefined;
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal(
      "fetch",
      vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
        const url = String(entrada);
        if (url === "/api/brutos" && init?.method === "POST") {
          posts.push(JSON.parse(String(init.body)));
          subido = true;
          return json({ bruto: BRUTO }, 201);
        }
        if (url === "/api/brutos") return json({ brutos: subido ? [BRUTO] : [] });
        if (url === "/api/brutos/B1/clips") return json({ clips: [{ id: "C1", inicio_s: 0, fin_s: 35, puntuacion: 0.8 }] });
        if (url === "/api/guiones") return json({ guiones: [GUION] });
        if (url === "/api/estructuras") return json({ estructuras: [] });
        if (url === "/api/videos-competencia") return json({ videos: [] });
        return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
      }),
    );
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    history.replaceState(null, "", "/guiones");
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(GGuiones))));

    // 1. Abrir el guion (Mis guiones) y su teleprompter: el texto del guion a pantalla completa.
    const tarjeta = () => caja.querySelector<HTMLButtonElement>(`button[aria-label="${traducir("es", "gui3.abrir", { tema: GUION.tema })}"]`);
    await esperar(() => tarjeta(), "el guion en Mis guiones");
    await act(async () => tarjeta()!.click());
    const destino = urlGrabar({ id: GUION.id, tema: GUION.tema });
    expect(caja.querySelector(`a[href="${destino}"]`)?.textContent).toContain(ES("gui3.grabar"));
    await act(async () => boton(ES("p.tel_abrir"))!.click());
    const dialogo = document.querySelector("[role=dialog][aria-modal=true]"); // en un portal al <body>
    expect(dialogo?.textContent).toContain(GUION.texto);

    // 2. «Subir el bruto» desde el teleprompter: se cierra y lleva a Editar con el guion puesto (aquí se prueba con la subida de /videos, que lee lo mismo).
    const subirDesdeTele = [...dialogo!.querySelectorAll("button")].find((b) => b.textContent?.trim() === ES("p.tel_subir_bruto"))!;
    await act(async () => subirDesdeTele.click());
    expect(document.querySelector("[role=dialog][aria-modal=true]")).toBeNull();
    expect(push).toHaveBeenCalledWith(destino);
    await act(async () => raiz.unmount());
    history.replaceState(null, "", destino);
    raiz = createRoot(caja);
    await act(async () => raiz.render(createElement(ProveedorIdioma, null, createElement(BVideos))));
    await esperar(() => caja.querySelector("#vid-ruta"), "el formulario de subida");

    // 3. Subir lo grabado.
    const campo = caja.querySelector("#vid-ruta") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "/Users/ana/Movies/grabacion.mp4");
      campo.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => boton(ES("b.vid.subir_boton"))!.click());
    expect(posts).toEqual([{ archivo: "/Users/ana/Movies/grabacion.mp4", guion_id: "G1" }]);

    // 4. El bruto sale en la lista y sus clips llevan a Versiones, donde está el Editor.
    await esperar(() => boton(ES("b.vid.ver_clips")), "el bruto subido");
    await act(async () => boton(ES("b.vid.ver_clips"))!.click());
    await esperar(() => caja.querySelector('a[href="/versiones?clip=C1"]'), "el enlace a Versiones");
    expect(caja.querySelector('a[href="/versiones?clip=C1"]')?.textContent).toContain(ES("b.vid.hacer_versiones"));
  });
});
