// @vitest-environment jsdom
// H45: si el clip ya se está editando, POST /api/clips/:id/editar responde 409 `edicion_en_curso` con el `trabajo_id`
// de esa edición. La pantalla enseña el aviso y sigue esa edición en su tarjeta (no crea otra).
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";
import { claveErrorEditar } from "@/lib/edicion-ui";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const ESTILO = {
  id: "S1", nombre: "Mi estilo", motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [],
  apariencia: { escenas: [], subtitulos: null, musica: null, cierre: { texto: "Comenta", palabra: "INFO" } },
};
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let pedidosTrabajo: string[] = [];
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL) => {
  const url = String(entrada);
  if (url === "/api/clips") return json({ clips: [CLIP] });
  if (url === "/api/estilos") return json({ estilos: [ESTILO] });
  if (url.endsWith("/versiones")) return json({ versiones: [] });
  if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
  if (url === "/api/clips/C1/editar") {
    return json({ error: { codigo: "edicion_en_curso", mensaje: "Este clip ya se está editando. Espera a que acabe.", mensaje_en: "This clip is already being edited. Wait for it to finish.", trabajo_id: "T9" } }, 409);
  }
  if (url.startsWith("/api/trabajos/T9")) {
    pedidosTrabajo.push(url);
    return json({ id: "T9", tipo: "reelkit", estado: "en_curso", progreso: 0.4, paso: null, resultado: null });
  }
  return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
});

let raiz: Root | null = null;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 100; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const alertas = () => [...caja.querySelectorAll('[role="alert"]')].map((n) => n.textContent ?? "");
const titulos = () => [...caja.querySelectorAll("h2")].map((n) => n.textContent ?? "");

async function montar(idioma: "es" | "en") {
  localStorage.setItem("mclips_idioma", idioma);
  pedidosTrabajo = [];
  vi.stubGlobal("fetch", fetchFalso);
  window.history.replaceState(null, "", "/versiones?clip=C1");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones)));
  await esperar(() => boton(traducir(idioma, "edi3.editar_con", { estilo: "Mi estilo" })) && !boton(traducir(idioma, "edi3.editar_con", { estilo: "Mi estilo" }))!.disabled, "el botón de editar");
}

afterEach(() => {
  if (!raiz) return;
  raiz.unmount();
  raiz = null;
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones · editar un clip que ya se está editando (H45)", () => {
  it("el código tiene su texto propio", () => {
    expect(claveErrorEditar("edicion_en_curso")).toBe("e.err_en_curso");
  });

  for (const idioma of ["es", "en"] as const) {
    it(`409 edicion_en_curso: enseña el aviso y sigue la edición que ya va (${idioma})`, async () => {
      await montar(idioma);
      boton(traducir(idioma, "edi3.editar_con", { estilo: "Mi estilo" }))!.click();
      await esperar(() => alertas().length > 0, "el aviso");
      expect(alertas()).toContain(traducir(idioma, "e.err_en_curso"));
      // La tarjeta de la edición aparece y sigue el trabajo T9; mientras va, no se puede volver a pulsar.
      await esperar(() => titulos().includes(traducir(idioma, "e.edi_trabajo")), "la tarjeta de la edición");
      expect(boton(traducir(idioma, "edi3.editar_con", { estilo: "Mi estilo" }))!.disabled).toBe(true);
      await esperar(() => pedidosTrabajo.length > 0, "la lectura del trabajo T9");
    });
  }
});
