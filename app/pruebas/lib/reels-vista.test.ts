// Pantalla Reels (diseño 2026-12-14-pantalla-reels): la vista. recharts no dibuja en el servidor; aquí se comprueba lo
// que no depende del dibujo: KPI, mapa de calor, tarjetas, insignias, filtro, orden y el vacío.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { ReelsVista, claseVsMedia } from "@/componentes/CReels";
import { traducir } from "@/i18n/textos";
import type { ReelLista } from "@/lib/reels-calculos";

const AHORA = new Date("2026-12-14T12:00:00Z");
const r = (id: string, o: Partial<ReelLista> = {}): ReelLista => ({
  id, version_id: `V${id}`, tipo: "trial", publicada_en: "2026-12-10T12:00:00Z", retirada_en: null, gancho: `Gancho ${id}`,
  formato: "vertical_completo", estilo: null, duracion_s: 31, cuenta: "maestria", leida_en: "2026-12-14T11:00:00Z",
  vistas: null, likes: null, comentarios: null, compartidos: null, guardados: null, vistas_hace_24h: null, ...o,
});
const pintar = (reels: ReelLista[]) => renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(ReelsVista, { reels, ahora: AHORA })));

describe("ReelsVista", () => {
  const reels = [r("1", { vistas: 1000, likes: 100 }), r("2", { vistas: 3000, likes: 300, tipo: "normal", estilo: "SALVAJE" }), r("3", { retirada_en: "2026-12-12T00:00:00Z" })];

  it("KPI: reels, vistas totales, vistas medias y engagement medio", () => {
    const html = pintar(reels);
    expect(html).toContain(traducir("es", "rl.kpi_reels"));
    expect(html).toContain(">3<");
    expect(html).toContain(">4.000<");
    expect(html).toContain(">2.000<");
    expect(html).toMatch(/>10\u00a0%</); // Intl separa con espacio duro
  });

  it("una tarjeta por reel con miniatura, gancho, chips, ×N y «sin lecturas» cuando no tiene", () => {
    const html = pintar(reels);
    expect(html).toContain('src="/api/versiones/V1/poster"');
    expect(html).toContain("Gancho 2");
    expect(html).toContain("SALVAJE");
    expect(html).toContain(traducir("es", "rl.chip_retirada"));
    expect(html).toContain("×1,5");
    expect(html).toContain("×0,5");
    expect(html).toContain(traducir("es", "rl.sin_lecturas"));
  });

  it("dispersión y mapa de calor, cada uno con resumen para lectores de pantalla", () => {
    const html = pintar(reels);
    expect(html).toContain(traducir("es", "rl.disp_titulo"));
    expect(html).toContain(traducir("es", "rl.calor_titulo"));
    expect(html.split('role="img"').length - 1).toBe(1); // la dispersión; el mapa es una tabla
    expect(html).toContain("<table");
    expect(html).toContain(traducir("es", "rl.dia_0"));
  });

  it("auditoría · mapa de calor: el texto usa el token de texto (contraste ≥ 5:1 en claro y oscuro), nunca un blanco fijo", () => {
    const html = pintar(reels);
    expect(html).not.toMatch(/color:\s*#fff/i);
    expect(html).toContain("color:var(--texto)");
  });

  it("B4: chip «N/100» de outlier en la tarjeta cuando hay 5 reels anteriores de la cuenta", () => {
    const base = [1, 2, 3, 4, 5].map((d) => r(`b${d}`, { vistas: 100, publicada_en: `2026-12-0${d}T12:00:00Z` }));
    const html = pintar([...base, r("x", { vistas: 200, publicada_en: "2026-12-10T12:00:00Z" })]);
    expect(html).toContain(">75/100<");
    expect(html.split("data-outlier").length - 1).toBe(1);
  });

  it("chip «+N en 24 h» cuando el reel ha ganado vistas en el último día", () => {
    const html = pintar([r("1", { vistas: 900, likes: 9, vistas_hace_24h: 600 }), r("2", { vistas: 50, likes: 5, vistas_hace_24h: 50 })]);
    expect(html).toContain(traducir("es", "rl.tiron", { n: "300" }));
    expect(html).not.toContain(traducir("es", "rl.tiron", { n: "0" }));
  });

  it("filtro por tipo y selector de orden", () => {
    const html = pintar(reels);
    for (const k of ["rl.filtro_todos", "rl.filtro_trial", "rl.filtro_normal", "rl.orden_recientes", "rl.orden_vistas", "rl.orden_engagement", "rl.orden_vs_media", "rl.orden_tiron"] as const) {
      expect(html).toContain(traducir("es", k));
    }
  });

  it("sin reels publicados, el vacío lleva a Publicar", () => {
    const html = pintar([]);
    expect(html).toContain(traducir("es", "rl.vacio"));
    expect(html).toContain('href="/publicar"');
    expect(html).not.toContain(traducir("es", "rl.disp_titulo"));
  });
});

describe("claseVsMedia", () => {
  it("verde desde ×1,5, rojo hasta ×0,67, neutra en medio y sin dato", () => {
    expect([1.5, 2, 1.49, 0.68, 0.67, 0.1, null].map(claseVsMedia)).toEqual(["ok", "ok", "gris", "gris", "mal", "mal", "gris"]);
  });
});

describe("ReelsVista · Top 5 (capa visual tipo Arko)", () => {
  it("ranking con los de más vistas, barra proporcional al primero, ×media y cuántos triplican tu media", () => {
    const reels = [r("1", { vistas: 100 }), r("2", { vistas: 1000 }), r("3", { vistas: 200 }), r("4", { vistas: null })];
    const html = pintar(reels);
    expect(html).toContain(traducir("es", "rl.top_titulo"));
    const top = html.slice(html.indexOf('aria-labelledby="titulo-rl-top"'));
    // 2 (1.000) → 3 (200) → 1 (100); el 4 sin vistas no entra
    expect(top.indexOf("Gancho 2")).toBeLessThan(top.indexOf("Gancho 3"));
    expect(top.indexOf("Gancho 3")).toBeLessThan(top.indexOf("Gancho 1"));
    expect(top.slice(0, top.indexOf("</ol>"))).not.toContain("Gancho 4");
    expect(top).toContain("width:100%");
    expect(top).toContain("width:20%");
    // media (100+1000+200)/3 ≈ 433 → el 2 es ×2,3: ninguno triplica
    expect(html).toContain(traducir("es", "rl.top_triplican_0"));
  });

  it("sin reels con vistas no sale", () => {
    expect(pintar([r("1")])).not.toContain(traducir("es", "rl.top_titulo"));
  });
});
