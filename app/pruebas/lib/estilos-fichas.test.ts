// @vitest-environment jsdom
// Regla 50 (elegido por el dueño el 2026-12-11, «Dibujo del estilo»): la ficha de cada estilo se dibuja con su `apariencia`
// (escenas, subtítulos, cierre con su palabra, música), así dos estilos parecidos se distinguen aunque no tengan vídeo de prueba.
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { EEstilos } from "@/componentes/EEstilos";
import { traducir } from "@/i18n/textos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const base = { motor: "reelkit", estado: "validado", validado_en: "2026-12-11T12:00:00Z", creado_en: "2026-12-11T12:00:00Z", huecos: [] };
const ESTILOS = [
  { ...base, id: "S1", nombre: "prueba reel", apariencia: { acento: "#1F7AF5", escenas: ["invoice"], musica: true, subtitulos: { palabras: 3, resaltadas: ["gratis"] }, cierre: { texto: "Comenta:", palabra: "SALVAJE" } } },
  { ...base, id: "S2", nombre: "Maestria (de serie)", apariencia: { acento: "#1F7AF5", escenas: [], musica: false, subtitulos: { palabras: 3, resaltadas: [] }, cierre: { texto: "Comenta:", palabra: null } } },
];
const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL) => {
  const url = String(entrada);
  if (url === "/api/estilos") return json({ estilos: ESTILOS });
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
afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Estilos · ficha dibujada con la apariencia", () => {
  it("cada ficha enseña su escena, su música y el cierre con su palabra; el de serie, que la palabra se elige al editar", async () => {
    localStorage.setItem("mclips_idioma", "es");
    vi.stubGlobal("fetch", fetchFalso);
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos)));
    await esperar(() => caja.querySelectorAll("[data-ficha]").length === 2, "las fichas");
    const [a, b] = [...caja.querySelectorAll("[data-ficha]")] as HTMLElement[];
    expect(a.textContent).toContain("SALVAJE");
    expect(a.textContent).toContain(traducir("es", "e.fic_escena_invoice"));
    expect(a.textContent).toContain(traducir("es", "e.fic_musica"));
    expect(a.textContent).toContain("gratis");
    expect(b.textContent).toContain(traducir("es", "e.fic_palabra_al_editar"));
    expect(b.textContent).toContain(traducir("es", "e.fic_sin_escenas"));
    expect(b.textContent).not.toContain(traducir("es", "e.fic_musica"));
    // El dibujo lleva un texto para lectores de pantalla con lo mismo.
    expect(a.getAttribute("aria-label")).toBe(traducir("es", "e.fic_resumen", { escenas: traducir("es", "e.fic_escena_invoice"), musica: traducir("es", "e.fic_con_musica"), cierre: "Comenta: SALVAJE" }));
    expect(caja.querySelectorAll("li video")).toHaveLength(0);
  });

  it("H34 · FR-020: sin muestra (tiene_muestra false) no ofrece «Validar de nuevo», que fallaría siempre; se decide por el dato, no por el nombre", async () => {
    const ap = ESTILOS[1].apariencia;
    const estilos = [
      { ...base, id: "S1", nombre: "con muestra", apariencia: ap, tiene_muestra: true },
      { ...base, id: "S2", nombre: "Maestria (de serie)", apariencia: ap, tiene_muestra: true },
      { ...base, id: "S3", nombre: "otro sin muestra", apariencia: ap, tiene_muestra: false },
      { ...base, id: "S4", nombre: "API antigua", apariencia: ap },
    ];
    localStorage.setItem("mclips_idioma", "es");
    vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL) => (String(entrada) === "/api/estilos" ? json({ estilos }) : json({ error: { codigo: "no_encontrado", mensaje: "" } }, 404))));
    caja = document.createElement("div");
    document.body.appendChild(caja);
    raiz = createRoot(caja);
    raiz.render(createElement(ProveedorIdioma, null, createElement(EEstilos)));
    await esperar(() => caja.querySelectorAll("[data-ficha]").length === 4, "las fichas");
    // Front fácil: validar y borrar están en «Avanzado» de la ficha de cada estilo (se abre al tocar su tarjeta).
    const abrir = async (id: string) => {
      await act(async () => caja.querySelector<HTMLButtonElement>(`[data-estilo-tarjeta=${id}]`)!.click());
      await esperar(() => document.querySelector(`[data-detalle-estilo=${id}]`), `la ficha de ${id}`);
    };
    await abrir("S1");
    expect(document.querySelector("[data-validar=S1]")).not.toBeNull();
    await abrir("S2");
    expect(document.querySelector("[data-validar=S2]")).not.toBeNull();
    await abrir("S3");
    expect(document.querySelector("[data-validar=S3]")).toBeNull();
    // Se puede seguir borrando.
    expect(document.querySelector("[data-borrar=S3]")).not.toBeNull();
    // Si la API no dice nada, el botón sigue como antes.
    await abrir("S4");
    expect(document.querySelector("[data-validar=S4]")).not.toBeNull();
    // Sin copia del nombre de serie en la pantalla.
    const mod = (await import("@/componentes/EEstilos")) as Record<string, unknown>;
    expect(mod.NOMBRE_ESTILO_DE_SERIE).toBeUndefined();
  });

  it("textos en español y en inglés", () => {
    const claves = ["e.fic_musica", "e.fic_con_musica", "e.fic_sin_musica", "e.fic_sin_escenas", "e.fic_palabra_al_editar", "e.fic_subtitulo", "e.fic_resumen", "e.fic_escena_window", "e.fic_escena_invoice", "e.fic_escena_counter", "e.fic_escena_logos", "e.fic_escena_signup", "e.fic_escena_terminal", "e.fic_escena_checklist", "e.fic_escena_compare"] as const;
    for (const c of claves) {
      expect(traducir("es", c)).not.toBe(c);
      expect(traducir("en", c)).not.toBe(c);
      expect(traducir("en", c)).not.toBe(traducir("es", c));
    }
  });
});
