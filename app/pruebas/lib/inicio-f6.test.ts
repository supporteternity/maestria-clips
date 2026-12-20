// F6 · Inicio (docs/PLAN-FRONTEND-maqueta-v1.md, P2): solo datos reales de GET que ya existen; si falta un dato, no se enseña.
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { FUENTES_INICIO, InicioVista, cargarInicio, resumenInicio, type DatosInicio } from "@/componentes/Inicio";

afterEach(() => vi.unstubAllGlobals());

const AHORA = new Date("2026-12-10T18:00:00Z");

function galeriaDe(estados: string[]) {
  return { id: "B1", nombre: null, creado_en: "2026-12-01T10:00:00Z", clips: estados.map((estado, i) => ({ id: `C${i + 1}`, estado, ediciones: 0 })) };
}

function datos(parcial: Partial<DatosInicio> = {}): DatosInicio {
  return {
    brutos: [{ id: "B1" }, { id: "B2" }, { id: "B3" }],
    clips: [
      { id: "C1", estado: "sin_versiones" },
      { id: "C2", estado: "sin_versiones" },
      { id: "C3", estado: "con_versiones" },
      { id: "C4", estado: "publicado" },
    ],
    publicaciones: [
      { id: "P1", estado: "publicada", publicada_en: "2026-12-09T10:00:00Z" },
      { id: "P2", estado: "publicada", publicada_en: "2026-12-01T10:00:00Z" },
      { id: "P3", estado: "fallida", publicada_en: null },
      { id: "P4", estado: "publicada", publicada_en: "2026-12-04T10:00:00Z" },
    ],
    metricas: [
      { publicacion_id: "P1", leida_en: "2026-12-10T10:00:00Z", vistas: 1500 },
      { publicacion_id: "P1", leida_en: "2026-12-09T10:00:00Z", vistas: 900 },
      { publicacion_id: "P2", leida_en: "2026-12-05T10:00:00Z", vistas: 200 },
      { publicacion_id: "P4", leida_en: "2026-12-06T10:00:00Z", vistas: null },
    ],
    trabajos: [
      // La API da el progreso entre 0 y 1 (lib/cola.ts, lib/trabajos.ts), no en %.
      { id: "T1", tipo: "recortar", estado: "en_curso", progreso: 0.45 },
      { id: "T2", tipo: "versiones", estado: "en_cola", progreso: 0 },
      { id: "T3", tipo: "transcribir", estado: "hecho", progreso: 1 },
    ],
    competencia: [{ id: "K1", usuario: "rival.ai" }, { id: "K2", usuario: "otra.agencia" }],
    conexiones: [{ servicio: "claude", configurada: true }],
    // Los pasos cuentan los clips de la galería (prueba real 20-dic), no las salidas de ediciones de /api/clips.
    galeria: [galeriaDe(["sin_editar", "editado", "versiones", "publicado"])],
    ...parcial,
  };
}

describe("resumenInicio", () => {
  it("trabajos en curso: solo en cola o en curso, con su progreso", () => {
    expect(resumenInicio(datos(), AHORA).trabajos.map((t) => [t.id, t.tipo, t.progreso])).toEqual([
      ["T1", "recortar", 0.45],
      ["T2", "versiones", 0],
    ]);
  });

  it("H12: los fallidos de las últimas 24 h siguen en la lista con su mensaje; los antiguos, no", () => {
    const trabajos = [
      { id: "T1", tipo: "recortar", estado: "en_curso", progreso: 0.2 },
      { id: "F1", tipo: "transcribir", estado: "fallido", progreso: 0.3, actualizado_en: "2026-12-10T12:00:00Z", resultado: { error: "No se pudo sacar el sonido del vídeo.", codigo: "audio_ilegible" } },
      { id: "F2", tipo: "versiones", estado: "fallido", progreso: 0, actualizado_en: "2026-12-08T12:00:00Z", resultado: { error: "Viejo." } },
    ] as DatosInicio["trabajos"];
    expect(resumenInicio(datos({ trabajos }), AHORA).trabajos.map((t) => t.id)).toEqual(["T1", "F1"]);
  });

  it("siguiente paso a partir de la galería: versiones de los clips sin versiones y publicar los que ya las tienen", () => {
    expect(resumenInicio(datos(), AHORA).pasos).toEqual([
      { clave: "f6.paso_versiones", href: "/versiones", n: 2 },
      { clave: "f6.paso_publicar_1", href: "/publicar", n: 1 },
    ]);
  });

  it("con un solo clip el paso va en singular (hallazgo 6 del ensayo)", () => {
    const r = resumenInicio(
      datos({ galeria: [galeriaDe(["sin_editar", "versiones"])] }),
      AHORA,
    );
    expect(r.pasos).toEqual([
      { clave: "f6.paso_versiones_1", href: "/versiones", n: 1 },
      { clave: "f6.paso_publicar_1", href: "/publicar", n: 1 },
    ]);
  });

  it("sin Claude, sin vídeos y sin competencia: los pasos de empezar, en orden", () => {
    const r = resumenInicio(datos({ conexiones: [{ servicio: "claude", configurada: false }], brutos: [], clips: [], galeria: [], competencia: [] }), AHORA);
    expect(r.pasos.map((p) => p.clave)).toEqual(["f6.paso_claude", "f6.paso_subir", "f6.paso_competencia"]);
  });

  it("si una fuente falla no se inventa un paso por ella", () => {
    const r = resumenInicio(datos({ conexiones: null, brutos: null, clips: null, galeria: null, competencia: null }), AHORA);
    expect(r.pasos).toEqual([]);
  });
});

describe("cargarInicio", () => {
  it("solo hace GET a rutas que ya existen; la que falla queda en null y las demás llegan", async () => {
    const pedidas: { url: string; metodo: string }[] = [];
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        pedidas.push({ url, metodo: init?.method ?? "GET" });
        if (url === "/api/metas") return new Response(JSON.stringify({ error: { codigo: "interno", mensaje: "x" } }), { status: 500 });
        const cuerpos: Record<string, unknown> = {
          "/api/brutos": { brutos: [{ id: "B1" }] },
          "/api/clips": { clips: [] },
          "/api/publicaciones": { publicaciones: [] },
          "/api/metricas": { metricas: [] },
          "/api/trabajos": { trabajos: [] },
          "/api/competencia": { competencia: [] },
          "/api/conexiones": { conexiones: [] },
          "/api/cuentas": { cuentas: [{ id: "CA", usuario: "a" }], versiones_listas: { CA: 2 } },
          "/api/galeria": { brutos: [] },
        };
        return new Response(JSON.stringify(cuerpos[url] ?? {}), { status: 200 });
      }),
    );
    const d = await cargarInicio();
    expect(pedidas.every((p) => p.metodo === "GET")).toBe(true);
    expect(pedidas.map((p) => p.url).sort()).toEqual([...FUENTES_INICIO].sort());
    expect(d.brutos).toEqual([{ id: "B1" }]);
    expect(d.metas).toBeNull();
    expect(d.cuentas).toEqual([{ id: "CA", usuario: "a" }]);
    expect(d.versiones_listas).toEqual({ CA: 2 });
    expect(d.galeria).toEqual([]);
    const api = path.resolve(__dirname, "../../src/app/api");
    for (const f of FUENTES_INICIO) {
      expect(fs.readFileSync(path.join(api, f.replace(/^\/api\//, ""), "route.ts"), "utf8"), f).toMatch(/export const GET/);
    }
  });
});

describe("InicioVista", () => {
  const pintar = (d: DatosInicio) => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    return renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(InicioVista, { resumen: resumenInicio(d, AHORA) })));
  };

  it("enseña «Lo que toca hoy» y Rendimiento (plegado en «Más datos») con las lecturas reales; sin KPIs ni Competencia (diseño 2026-12-19)", () => {
    const h = pintar(datos());
    expect(h).toContain("Lo que toca hoy");
    expect(h).toMatch(/<h1 class="sr-only">Inicio<\/h1>/);
    expect(h).toMatch(/<details class="mas-datos[^"]*"><summary[^>]*>Más datos<\/summary>.*aria-labelledby="inicio-rendimiento"/);
    expect(h).not.toContain("Vídeos subidos");
    expect(h).not.toContain('class="tarjeta vidrio kpi"');
    expect(h).not.toContain("inicio-competencia");
    expect(pintar(datos({ metricas: [] }))).not.toContain('aria-labelledby="inicio-rendimiento"');
  });

  it("H3: el progreso de la API (0–1) se pinta en % (0,45 → 45 %), no 100 veces más pequeño", () => {
    const h = pintar(datos());
    expect(h).toContain("45 %");
    expect(h).toMatch(/aria-valuenow="45"/);
    expect(h).toContain("width:45%");
    expect(h).not.toContain("0.45 %");
  });

  it("H12: un trabajo fallido se pinta con «Falló» (chip mal) y su mensaje en el idioma de la interfaz, sin barra", () => {
    const trabajos = [
      { id: "F1", tipo: "transcribir", estado: "fallido", progreso: 0.3, actualizado_en: "2026-12-10T12:00:00Z", resultado: { error: "No se pudo sacar el sonido del vídeo.", codigo: "audio_ilegible" } },
    ] as DatosInicio["trabajos"];
    const h = pintar(datos({ trabajos, clips: [] }));
    expect(h).toContain('<span class="chip mal">Falló</span>');
    expect(h).toContain("No se pudo sacar el sonido del vídeo.");
    expect(h).not.toContain('role="progressbar"');
    expect(h).not.toContain("Todo al día");
  });

  it("sin nada que hacer ni trabajos: lo dice", () => {
    const h = pintar(datos({ clips: [], galeria: [], trabajos: [] }));
    expect(h).toContain("Todo al día");
  });
});

describe("la raíz / ya no redirige siempre a /bienvenida", () => {
  it("page.tsx pinta Inicio (y es Inicio quien manda a /bienvenida si no hay sesión)", () => {
    const pagina = fs.readFileSync(path.resolve(__dirname, "../../src/app/page.tsx"), "utf8");
    expect(pagina).not.toMatch(/redirect\(/);
    expect(pagina).toMatch(/<Inicio\s*\/>/);
  });
});
