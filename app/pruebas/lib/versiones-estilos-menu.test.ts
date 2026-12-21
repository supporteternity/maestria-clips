// @vitest-environment jsdom
// T1 · V2-FR-060 (auditoría 2026-12-16, hallazgo 5): «Editar con un estilo» solo ofrece los estilos del menú de Estilos
// (GET /api/estilos/carpetas, los que pasan el validador). Un estilo «validado» con la carpeta rota no sale.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BVersiones } from "@/componentes/BVersiones";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const CLIP = { id: "C1", inicio_s: 0, fin_s: 6, puntuacion: 0.9, bruto_id: "B1" };
const estilo = (id: string, nombre: string) => ({
  id, nombre, motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [],
  apariencia: { escenas: [], subtitulos: null, musica: null, cierre: { texto: "Comenta", palabra: "INFO" } },
});
const nodo = (ruta: string, estilos: unknown[] = []) => ({ ruta, nombre: ruta, estilos, subcarpetas: [], total: estilos.length });
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
let cuerpos: unknown[] = [];

function fetchCon(carpetas: "menu" | "404") {
  return vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada);
    if (url === "/api/clips") return json({ clips: [CLIP] });
    if (url === "/api/estilos") return json({ estilos: [estilo("S1", "Bueno"), estilo("S2", "Roto por dentro")] });
    if (url === "/api/estilos/carpetas" && carpetas === "menu") {
      return json({ central: false, carpetas: [nodo("Viral", [{ id: "S1", nombre: "Bueno", motor: "reelkit", carpeta_menu: "Viral", origen: "local", publicado_id: null, publicado_version: null }]), nodo("Motion"), nodo("Talking head")], rotos: [{ id: "S2", nombre: "Roto por dentro", motivo: "x" }], puede: { publicar_cliente: false, publicar_global: false } });
    }
    if (url.endsWith("/versiones")) return json({ versiones: [] });
    if (url.endsWith("/paginas")) return json({ paginas: [], buscado_en: null });
    if (url === "/api/clips/C1/editar") {
      const cuerpo = JSON.parse(String(init?.body));
      cuerpos.push(cuerpo);
      return json(cuerpo.estilos ? { ediciones: [{ trabajo_id: "T1", estilo_id: "S1" }, { trabajo_id: "T2", estilo_id: "S2" }] } : { trabajo_id: "T1" }, 202);
    }
    if (url === "/api/trabajos/T1") return json({ id: "T1", tipo: "reelkit", estado: "en_cola", progreso: 0, paso: null, resultado: null });
    return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
  });
}

let raiz: Root;
let caja: HTMLDivElement;
async function esperar(condicion: () => unknown, que: string) {
  for (let i = 0; i < 150; i++) {
    if (condicion()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`No llegó: ${que}`);
}
const boton = (texto: string) => [...caja.querySelectorAll("button")].find((b) => b.textContent?.trim() === texto) ?? null;
const EDITAR = traducir("es", "edi3.editar_con", { estilo: "Bueno" });

async function montar(carpetas: "menu" | "404") {
  localStorage.setItem("mclips_idioma", "es");
  cuerpos = [];
  vi.stubGlobal("fetch", fetchCon(carpetas));
  window.history.replaceState(null, "", "/versiones?clip=C1");
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  raiz.render(createElement(ProveedorIdioma, null, createElement(BVersiones)));
  await esperar(() => caja.querySelector("#edi-titulo"), "el formulario de editar");
}

afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Versiones · editar solo con estilos del menú", () => {
  it("un estilo validado con la carpeta rota no se ofrece; se edita con el bueno", async () => {
    await montar("menu");
    await esperar(() => boton(EDITAR) && !boton(EDITAR)!.disabled, "el botón activo con el único estilo bueno");
    expect(caja.textContent).not.toContain("Roto por dentro");
    expect(caja.querySelector("input[type=checkbox][value='S2']")).toBeNull();
    boton(EDITAR)!.click();
    await esperar(() => cuerpos.length === 1, "la petición de editar");
    expect(cuerpos[0]).toMatchObject({ estilo_id: "S1" });
  });

  it("sin GET /api/estilos/carpetas (404) se ofrecen los validados, como antes", async () => {
    await montar("404");
    await esperar(() => caja.querySelector("input[type=checkbox][value='S2']"), "los dos estilos validados");
    expect(caja.querySelector("input[type=checkbox][value='S1']")).not.toBeNull();
    // Mejoras 19-dic: los dos salen marcados (5 por defecto) y el botón crea una edición con cada uno.
    await esperar(() => boton(traducir("es", "e.edi_boton_n", { n: 2 })), "«Crear 2 ediciones»");
    boton(traducir("es", "e.edi_boton_n", { n: 2 }))!.click();
    await esperar(() => cuerpos.length === 1, "la petición de editar");
    expect(cuerpos[0]).toMatchObject({ estilos: ["S1", "S2"] });
  });
});
