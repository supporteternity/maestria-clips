// Metas del mes en Inicio (diseño 2026-12-14-metas): la tarjeta y cómo la alimenta resumenInicio.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { MetasDelMes } from "@/componentes/InicioMetas";
import { FUENTES_INICIO, InicioVista, resumenInicio, type DatosInicio } from "@/componentes/Inicio";
import { traducir } from "@/i18n/textos";
import { actualMes, type Metas } from "@/lib/metas-calculos";
import type { LecturaGrafico } from "@/lib/metricas-graficos";

const dia = (iso: string) => iso.slice(0, 10);
const l = (id: string, pub: string, leida_en: string, vistas: number, likes: number): LecturaGrafico => ({ id, publicacion_id: pub, leida_en, vistas, likes, comentarios: null, compartidos: null, guardados: null });
// Mes de diciembre hasta el 10: A ya tenía 1000 vistas en noviembre; gana 3000 en diciembre. B nace el 5 con 1000.
const lecturas = [
  l("1", "A", "2026-11-28T10:00:00Z", 1000, 50),
  l("2", "A", "2026-12-08T10:00:00Z", 4000, 250),
  l("3", "B", "2026-12-05T10:00:00Z", 1000, 50),
];
const publicaciones = [
  { id: "A", estado: "publicada", version_id: "VA", publicada_en: "2026-11-27T08:00:00Z" },
  { id: "B", estado: "publicada", version_id: "VB", publicada_en: "2026-12-05T08:00:00Z" },
];
const SIN: Metas = { vistas: null, interacciones: null, engagement: null, publicadas: null };
const pintar = (metas: Metas, actual = actualMes({ lecturas, publicaciones, hoy: "2026-12-10", diaDe: dia })) =>
  renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(MetasDelMes, { metas, actual, hoy: "2026-12-10" })));

describe("actualMes", () => {
  it("lo ganado del día 1 a hoy, con el mismo cálculo que Rendimiento", () => {
    expect(actualMes({ lecturas, publicaciones, hoy: "2026-12-10", diaDe: dia })).toEqual({ vistas: 4000, interacciones: 250, engagement: 250 / 4000, publicadas: 1 });
  });

  it("sin lecturas en el mes: null (no 0), salvo los reels publicados", () => {
    expect(actualMes({ lecturas: [], publicaciones, hoy: "2026-12-10", diaDe: dia })).toEqual({ vistas: null, interacciones: null, engagement: null, publicadas: 1 });
  });
});

describe("MetasDelMes", () => {
  it("sin metas: título con el mes, texto y botón «Poner metas»", () => {
    const html = pintar(SIN);
    expect(html).toContain(traducir("es", "mt.titulo", { mes: "diciembre" }));
    expect(html).toContain(traducir("es", "mt.vacio"));
    expect(html).toContain(traducir("es", "mt.poner"));
    expect(html).not.toContain('role="img"');
  });

  it("con metas: una dona por meta con su %, lo que lleva de la meta, el estado y el ritmo", () => {
    const html = pintar({ ...SIN, vistas: 10_000, publicadas: 1 });
    expect(html).toContain(traducir("es", "mt.editar"));
    expect(html.match(/role="img"/g)).toHaveLength(2);
    // vistas 4000 de 10.000 el día 10 de 31: 40 %, a este ritmo 12.400 → en ritmo
    expect(html).toContain("40 %");
    expect(html).toContain(traducir("es", "mt.de", { meta: "10.000" }));
    expect(html).toContain(traducir("es", "mt.ritmo", { n: "12.400" }));
    expect(html).toContain(traducir("es", "mt.en_ritmo"));
    // publicadas 1 de 1 → cumplida
    expect(html).toContain(traducir("es", "mt.cumplida"));
    expect(html).toContain(traducir("es", "mt.aria", { nombre: traducir("es", "ini.kpi_vistas"), actual: "4.000", meta: "10.000", pct: "40 %" }));
  });

  it("engagement: % sobre la meta en %, sin proyección (muestra cuánto va el mes)", () => {
    const html = pintar({ ...SIN, engagement: 0.1 });
    expect(html).toContain(traducir("es", "mt.de", { meta: "10 %" }));
    expect(html).toContain(traducir("es", "mt.mes_va", { pct: "32 %" }));
    expect(html).toContain(traducir("es", "mt.por_debajo"));
  });

  it("sin lecturas este mes: «—» y el aviso, nunca 0 %", () => {
    const html = pintar({ ...SIN, vistas: 10_000 }, { vistas: null, interacciones: null, engagement: null, publicadas: 0 });
    expect(html).toContain(traducir("es", "mt.sin_dato"));
    expect(html).not.toContain("0 %");
  });
});

describe("Inicio y las metas", () => {
  const base: DatosInicio = { brutos: [], clips: [], publicaciones: [], metricas: [], trabajos: [], competencia: [], conexiones: [], error: null };

  it("Inicio lee /api/metas", () => {
    expect(FUENTES_INICIO).toContain("/api/metas");
  });

  it("la tarjeta sale aunque no haya lecturas (para poner metas) y no sale si /api/metas falló", () => {
    const ahora = new Date("2026-12-10T12:00:00Z");
    const con = resumenInicio({ ...base, metas: SIN }, ahora);
    expect(con.metas).toMatchObject({ metas: SIN, hoy: "2026-12-10" });
    const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(InicioVista, { resumen: con })));
    expect(html).toContain('aria-labelledby="inicio-metas"');
    expect(resumenInicio({ ...base, metas: null }, ahora).metas).toBeNull();
    expect(resumenInicio(base, ahora).metas).toBeNull();
  });
});
