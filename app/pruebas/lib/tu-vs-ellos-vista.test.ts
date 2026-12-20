// Tarjetas «Tú vs Ellos» (Competencia) y «Progreso de Mi marca» (diseño 2026-12-14-tu-vs-ellos-y-progreso-marca).
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { TuVsEllosVista } from "@/componentes/BTuVsEllos";
import { ProgresoMarcaVista } from "@/componentes/GProgresoMarca";
import { traducir } from "@/i18n/textos";
import { progresoMarca } from "@/lib/tu-vs-ellos";

const AHORA = new Date("2026-12-14T12:00:00Z");
const reels = [
  { vistas: 1000, publicada_en: "2026-12-01T10:00:00Z", duracion_s: 20 },
  { vistas: 3000, publicada_en: "2026-11-20T10:00:00Z", duracion_s: 40 },
];
const cuentas = [{ id: "A", usuario: "rival" }, { id: "B", usuario: "otra" }, { id: "C", usuario: "sinvideos" }];
const videos = [
  { cuenta_competencia_id: "A", vistas: 4000, duracion_s: 60 },
  { cuenta_competencia_id: "A", vistas: 4000, duracion_s: 60 },
  { cuenta_competencia_id: "B", vistas: 1000, duracion_s: null },
];
const pintar = (o: Partial<Parameters<typeof TuVsEllosVista>[0]> = {}) =>
  renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(TuVsEllosVista, { reels, videos, cuentas, ahora: AHORA, ...o })));

describe("TuVsEllosVista", () => {
  it("título, pestaña «Todas» elegida y una pestaña por cuenta con vídeos (no las vacías)", () => {
    const html = pintar();
    expect(html).toContain(traducir("es", "tve.titulo"));
    expect(html).toMatch(new RegExp(`aria-pressed="true"[^>]*>${traducir("es", "tve.todas")}<`));
    expect(html).toContain("@rival");
    expect(html).toContain("@otra");
    expect(html).not.toContain("@sinvideos");
  });

  it("las 4 filas; en «Todas» tu media 2 mil frente a 3 mil → −33 % en rojo", () => {
    const html = pintar();
    for (const k of ["tve.media", "tve.mejor", "tve.duracion", "tve.n"] as const) expect(html).toContain(traducir("es", k));
    expect(html).toContain("2\u00a0mil");
    expect(html).toContain("3\u00a0mil");
    expect(html).toMatch(/class="[^"]*mal[^"]*"[^>]*>−33 %</);
    expect(html).toContain("0:30"); // tu duración media
  });

  it("sin vídeos de la competencia: aviso para buscar reels y sin filas", () => {
    const html = pintar({ videos: [] });
    expect(html).toContain(traducir("es", "tve.vacio"));
    expect(html).not.toContain(traducir("es", "tve.media"));
  });

  it("sin reels tuyos: tu lado «—», nunca 0", () => {
    const html = pintar({ reels: [] });
    expect(html).toContain(traducir("es", "tve.sin_tuyos"));
    expect(html).toContain("—");
  });
});

describe("ProgresoMarcaVista", () => {
  const p = progresoMarca({
    marca: { tono: "x".repeat(90), cliente_ideal: "corto", oferta: null, competencia: null, logo_ruta: "marca/logo.png" },
    archivos: [],
    branding: false,
    pistas: 1,
  });
  const html = renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(ProgresoMarcaVista, { progreso: p })));

  it("porcentaje total con barra accesible", () => {
    // 3 hechas + 1 a medias = 3,5 / 7 = 50 %
    expect(html).toContain(traducir("es", "pm.titulo", { pct: "50 %" }));
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="50"');
  });

  it("cada parte con su estado y un enlace a su sección", () => {
    for (const k of ["tono", "cliente_ideal", "oferta", "competencia", "logo", "colores", "musica"]) expect(html).toContain(`href="#marca-${k}"`);
    expect(html).toContain(traducir("es", "pm.hecho"));
    expect(html).toContain(traducir("es", "pm.a_medias"));
    expect(html).toContain(traducir("es", "pm.falta"));
  });
});

describe("TuVsEllosVista · sugerencias de gancho (mejoras 19-dic)", () => {
  it("un botón por tipo de gancho de ellos que no usas, con su nombre y «hacer guion» en la etiqueta", () => {
    const html = pintar({ sugerencias: [{ tipo: "lista", video_id: "V9" }], alHacerGuion: () => undefined });
    expect(html).toContain(traducir("es", "tve.sugerencias"));
    expect(html).toContain(`aria-label="${traducir("es", "tve.sugerencia_aria", { tipo: traducir("es", "gch.tipo.lista") })}"`);
  });
  it("sin sugerencias, sin bloque", () => {
    expect(pintar({ alHacerGuion: () => undefined })).not.toContain(traducir("es", "tve.sugerencias"));
  });
});
