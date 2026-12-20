// Inicio · Rendimiento (diseño 2026-12-14-inicio-rendimiento): la sección y cómo la alimenta resumenInicio.
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { Rendimiento, textoCambio } from "@/componentes/InicioRendimiento";
import { FUENTES_INICIO, InicioVista, resumenInicio, type DatosInicio } from "@/componentes/Inicio";
import { traducir } from "@/i18n/textos";
import type { LecturaGrafico } from "@/lib/metricas-graficos";
import type { ReelLista } from "@/lib/reels-calculos";

const dia = (iso: string) => iso.slice(0, 10);
const l = (id: string, pub: string, leida_en: string, vistas: number, likes: number): LecturaGrafico => ({ id, publicacion_id: pub, leida_en, vistas, likes, comentarios: null, compartidos: null, guardados: null });
const reel = (id: string, gancho: string | null): ReelLista => ({
  id, version_id: `V${id}`, tipo: "trial", publicada_en: "2026-12-01T10:00:00Z", retirada_en: null, gancho, formato: "vertical_completo", estilo: null,
  duracion_s: 30, cuenta: "maestria", leida_en: null, vistas: null, likes: null, comentarios: null, compartidos: null, guardados: null, vistas_hace_24h: null,
});
// 14 días por defecto: actual = 1–14 dic; anterior = 17–30 nov.
const lecturas = [
  l("1", "A", "2026-11-20T10:00:00Z", 1000, 100),
  l("2", "A", "2026-12-05T10:00:00Z", 2500, 200),
  l("3", "B", "2026-12-10T10:00:00Z", 800, 40),
];
const publicaciones = [
  { id: "A", estado: "publicada", version_id: "VA", publicada_en: "2026-11-20T08:00:00Z" },
  { id: "B", estado: "publicada", version_id: "VB", publicada_en: "2026-12-10T08:00:00Z" },
];
const pintar = (o: Partial<Parameters<typeof Rendimiento>[0]> = {}) =>
  renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(Rendimiento, { lecturas, publicaciones, reels: [reel("A", "El error que nadie ve"), reel("B", null)], hoy: "2026-12-14", diaDe: dia, ...o })));

describe("Rendimiento", () => {
  it("título, pestañas de periodo con 14 días elegido y las 4 KPI", () => {
    const html = pintar();
    expect(html).toContain(traducir("es", "ini.rend_titulo"));
    for (const n of [7, 14, 30, 90]) expect(html).toContain(traducir("es", "ini.periodo_n", { n }));
    expect(html).toMatch(new RegExp(`aria-pressed="true"[^>]*>${traducir("es", "ini.periodo_n", { n: 14 })}<`));
    for (const k of ["ini.kpi_vistas", "ini.kpi_inter", "ini.kpi_eng", "ini.kpi_pub"] as const) expect(html).toContain(traducir("es", k));
  });

  it("KPI frente al periodo anterior: vistas 2300 (1500 + 800) frente a 1000 → ↑ 130 %", () => {
    const html = pintar();
    expect(html).toContain(">2.300<");
    expect(html).toContain(textoCambio(1.3, 14, (k, v) => traducir("es", k, v), "es"));
  });

  it("lo mejor del periodo con su gancho (o «sin gancho») y las vistas ganadas, y el enlace a Reels", () => {
    const html = pintar();
    expect(html).toContain("El error que nadie ve");
    expect(html).toContain(traducir("es", "ini.mas_vistas", { n: "1.500" }));
    expect(html).toContain(traducir("es", "rl.sin_gancho"));
    expect(html).toContain('href="/reels"');
    expect(html).toContain('src="/api/versiones/VA/poster"');
  });

  it("el gráfico lleva resumen para lectores de pantalla", () => {
    expect(pintar()).toContain(`aria-label="${traducir("es", "ini.graf_aria", { n: 14, total: "2.300" })}"`);
  });

  it("capa visual: flecha de tendencia en las KPI que cambian y mini gráfica en vistas, interacciones y engagement", () => {
    const html = pintar();
    expect(html.match(/data-mini-linea/g)).toHaveLength(3);
    expect(html).toContain("lucide-trending-up");
    expect(html).toContain("lucide-trending-down"); // el engagement baja: 6,1 % frente a 10 %
  });

  it("sin reels (la petición falló) sigue saliendo, con el nombre corto del vídeo", () => {
    const html = pintar({ reels: null });
    expect(html).toContain(traducir("es", "ini.mejores"));
    expect(html).not.toContain("/poster");
  });
});

describe("textoCambio", () => {
  const t = (k: Parameters<typeof traducir>[1], v?: Record<string, string | number>) => traducir("es", k, v);
  it("sube, baja, igual y sin anterior", () => {
    expect(textoCambio(0.125, 7, t, "es")).toBe(traducir("es", "ini.sube", { pct: "12,5 %", n: 7 }));
    expect(textoCambio(-0.5, 7, t, "es")).toBe(traducir("es", "ini.baja", { pct: "50 %", n: 7 }));
    expect(textoCambio(0, 7, t, "es")).toBe(traducir("es", "ini.igual", { n: 7 }));
    expect(textoCambio(null, 7, t, "es")).toBe(traducir("es", "ini.sin_anterior"));
  });

  it("auditoría: si el periodo anterior fue 0, la diferencia en número («+3»), no «sin datos»", () => {
    expect(textoCambio(null, 7, t, "es", { actual: 3, anterior: 0 })).toBe("↑ +3 vs los 7 días anteriores");
    expect(textoCambio(null, 7, t, "es", { actual: 1500, anterior: 0 })).toBe("↑ +1.500 vs los 7 días anteriores");
    expect(textoCambio(null, 7, t, "es", { actual: 0, anterior: 0 })).toBe(traducir("es", "ini.igual", { n: 7 }));
    expect(textoCambio(null, 7, t, "es", { actual: null, anterior: 0 })).toBe(traducir("es", "ini.sin_anterior"));
    expect(textoCambio(null, 7, t, "es", { actual: 3, anterior: null })).toBe(traducir("es", "ini.sin_anterior"));
  });
});

describe("Inicio con Rendimiento", () => {
  const base: DatosInicio = { brutos: [], clips: [], publicaciones: [], metricas: [], trabajos: [], competencia: [], conexiones: [] };

  it("Inicio lee también /api/reels", () => {
    expect(FUENTES_INICIO).toContain("/api/reels");
  });

  it("sin lecturas, resumenInicio no trae rendimiento y la sección no sale", () => {
    const r = resumenInicio(base, new Date("2026-12-14T12:00:00Z"));
    expect(r.rendimiento).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => null });
    const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(InicioVista, { resumen: r })));
    expect(html).not.toContain(traducir("es", "ini.rend_titulo"));
  });

  it("con lecturas, trae las lecturas completas, las publicaciones y los reels", () => {
    const r = resumenInicio({ ...base, metricas: lecturas, publicaciones, reels: [reel("A", "x")] }, new Date("2026-12-14T12:00:00Z"));
    expect(r.rendimiento?.lecturas).toHaveLength(3);
    expect(r.rendimiento?.lecturas[0]).toMatchObject({ id: "1", likes: 100 });
    expect(r.rendimiento?.reels).toHaveLength(1);
    expect(r.rendimiento?.hoy).toMatch(/^2026-12-1[45]$/); // día local de la máquina
  });
});
