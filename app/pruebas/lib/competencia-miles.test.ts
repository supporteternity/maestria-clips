// @vitest-environment jsdom
// Hallazgo 3 de la pasada visual: en es-ES, toLocaleString no agrupa 4 cifras («9477» junto a «10.564»).
// Regla común (lib/formato-graficos): miles también en 4 cifras y null → «—».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type Database from "better-sqlite3";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { BCompetencia } from "@/componentes/BCompetencia";
import { formatoMetrica } from "@/lib/publicar-ui";
import { guardarMetas } from "@/lib/metas";
import { traducir } from "@/i18n/textos";
import { conteoCompacto } from "@/lib/formato-graficos";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const json = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
const CUENTAS = [{ id: "K1", red: "instagram", usuario: "rival", media_vistas: 9477.4, ultima_busqueda_en: null, virales: 0 }];
const VIDEOS = [
  { id: "V1", cuenta_competencia_id: "K1", red: "instagram", usuario: "rival", fotograma_url: null, fotograma_origen: null, estilo_id: null, url: "https://www.instagram.com/reel/a/", vistas: 9477, veces_sobre_media: 1, duracion_s: 30 },
  { id: "V2", cuenta_competencia_id: "K1", red: "instagram", usuario: "rival", fotograma_url: null, fotograma_origen: null, estilo_id: null, url: "https://www.instagram.com/reel/b/", vistas: 4586, veces_sobre_media: 0.5, duracion_s: 20 },
  { id: "V3", cuenta_competencia_id: "K1", red: "instagram", usuario: "rival", fotograma_url: null, fotograma_origen: null, estilo_id: null, url: "https://www.instagram.com/reel/c/", vistas: 10564, veces_sobre_media: 1.1, duracion_s: 25 },
  { id: "V4", cuenta_competencia_id: "K1", red: "instagram", usuario: "rival", fotograma_url: null, fotograma_origen: null, estilo_id: null, url: "https://www.instagram.com/reel/d/", vistas: null, veces_sobre_media: null, duracion_s: null },
];
const fetchFalso = vi.fn(async (entrada: RequestInfo | URL) => {
  const url = String(entrada);
  if (url === "/api/competencia") return json({ competencia: CUENTAS });
  if (url === "/api/videos-competencia") return json({ videos: VIDEOS });
  if (url === "/api/reels") return json({ reels: [] });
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

beforeEach(() => {
  localStorage.setItem("mclips_idioma", "es");
  vi.stubGlobal("fetch", fetchFalso);
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
});
afterEach(() => {
  raiz.unmount();
  caja.remove();
  vi.unstubAllGlobals();
});

describe("Competencia · miles también en 4 cifras", () => {
  // Sin tabla (T12): las vistas van en la tarjeta en formato corto y los KPI con separador; nunca «9477» a pelo.
  it("las tarjetas dan las vistas en formato corto y ningún recuento de 4 cifras sale sin separador", async () => {
    raiz.render(createElement(ProveedorIdioma, null, createElement(BCompetencia)));
    await esperar(() => caja.querySelector('[data-reel="V3"]') && caja.querySelector(".kpi"), "las tarjetas y los KPI");
    expect(caja.querySelector('[data-reel="V3"]')!.textContent).toContain(traducir("es", "b.comp2.vistas", { n: conteoCompacto(10564, "es") }));
    expect(caja.textContent).not.toMatch(/\b9477\b|\b4586\b|\b10564\b/);
  });
});

describe("formatos sueltos de recuentos", () => {
  it("formatoMetrica agrupa 4 cifras en español y conserva null y decimales", () => {
    expect(formatoMetrica(9477, "es")).toBe("9.477");
    expect(formatoMetrica(9477, "en")).toBe("9,477");
    expect(formatoMetrica(999, "es")).toBe("999");
    expect(formatoMetrica(1234.5, "es")).toBe("1.234,5");
    expect(formatoMetrica(null, "es")).toBeNull();
  });

  it("el tope de publicadas del error de metas sale «1.000»", () => {
    let error: unknown;
    try {
      guardarMetas({} as Database.Database, { marca_id: "M", persona_id: "P" }, { publicadas: 5000 });
    } catch (e) {
      error = e;
    }
    expect((error as Error).message).toContain("de 1 a 1.000.");
  });
});

describe("Competencia · sin cuentas (nota 165)", () => {
  it("no pinta «Tú contra ellos» con todo a 0: solo el estado vacío de cuentas", async () => {
    vi.stubGlobal("fetch", vi.fn(async (entrada: RequestInfo | URL) => {
      const url = String(entrada);
      if (url === "/api/competencia") return json({ competencia: [] });
      if (url === "/api/videos-competencia") return json({ videos: [] });
      if (url === "/api/reels") return json({ reels: [] });
      return json({ error: { codigo: "no_encontrado", mensaje: url } }, 404);
    }));
    raiz.render(createElement(ProveedorIdioma, null, createElement(BCompetencia)));
    await esperar(() => caja.querySelector(".vacio"), "el estado vacío");
    await new Promise((r) => setTimeout(r, 50));
    expect(caja.querySelector("#comp-tu-vs-ellos")).toBeNull();
    expect(caja.querySelector(".kpi")).toBeNull();
  });
});
