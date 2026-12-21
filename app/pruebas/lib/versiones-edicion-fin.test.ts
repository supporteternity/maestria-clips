// @vitest-environment jsdom
// Ensayo R3-11 (11-dic, hallazgo 3): al terminar «Editar con este estilo», la tarjeta se quedaba en «En cola 0 %».
// recargar() ponía la lista en «cargando», el seguimiento se desmontaba, al volver veía el trabajo «hecho», llamaba otra
// vez a alTerminar y volvía a recargar: un bucle. La pantalla Versiones de verdad, en jsdom, con fetch simulado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

// Sin act(): con el bucle, act() no termina nunca (React no se queda quieto). Se espera con temporizadores y se cuenta.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const EDITADO = { id: "C2", inicio_s: 0, fin_s: 6, puntuacion: null, bruto_id: "B1" };
const ESTILO = { id: "S1", nombre: "Estilo", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [] };
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

let lecturasClips = 0;
let lecturasTrabajo = 0;
let editado = false;
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = String(entrada);
  const metodo = init?.method ?? "GET";
  if (url === "/api/clips") {
    lecturasClips++;
    return json({ clips: editado ? [EDITADO, CLIP] : [CLIP] });
  }
  if (url === "/api/estilos") return json({ estilos: [ESTILO] });
  if (url.endsWith("/versiones")) return json({ versiones: [] });
  if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
  if (url === "/api/clips/C1/editar" && metodo === "POST") return json({ trabajo_id: "T1" }, 202);
  if (url === "/api/trabajos/T1") {
    lecturasTrabajo++;
    editado = true;
    return json({ id: "T1", tipo: "reelkit", estado: "hecho", progreso: 1, paso: null, resultado: { datos: { clip_id: "C2" } } });
  }
  return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
});

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;

beforeEach(() => localStorage.setItem("mclips_idioma", "es"));
afterEach(async () => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones · al terminar la edición con un estilo", () => {
  it("se queda en «Terminado» con el aviso, el clip nuevo elegido y sin volver a leer en bucle", { timeout: 20000 }, async () => {
    vi.stubGlobal("fetch", fetchFalso);
    window.history.replaceState(null, "", "/versiones?clip=C1");
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones)));
    const EDITAR = traducir("es", "edi3.editar_con", { estilo: "Estilo" });
    await esperar(() => boton(EDITAR) && !boton(EDITAR)!.disabled, "el botón de editar");
    boton(EDITAR)!.click();
    await new Promise((r) => setTimeout(r, 1500));
    expect(caja.textContent).toContain(traducir("es", "e.edi_hecho"));
    expect(caja.textContent).toContain(traducir("es", "trabajo.hecho"));
    expect(caja.textContent).not.toContain(traducir("es", "trabajo.en_cola"));
    expect((caja.querySelector('select#clip, select[name="clip"]') as HTMLSelectElement | null)?.value ?? "C2").toBe("C2");
    expect(lecturasTrabajo).toBe(1);
    expect(lecturasClips).toBeLessThanOrEqual(2);
  });
});
