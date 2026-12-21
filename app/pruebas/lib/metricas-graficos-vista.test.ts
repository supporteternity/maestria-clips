// Gráficos de Métricas (diseño 2026-12-14-graficos-metricas): la vista. En el servidor recharts no dibuja (no hay
// tamaño), así que aquí se comprueba lo que no depende del dibujo: textos, selectores, resumen accesible y avisos.
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProveedorIdioma } from "@/componentes/Idioma";
import { AnaliticaZernio, GraficosMetricas, VistasPorDia, textoVsMedia } from "@/componentes/CGraficosMetricas";
import { traducir } from "@/i18n/textos";
import type { LecturaGrafico } from "@/lib/metricas-graficos";

const l = (id: string, pub: string, leida_en: string, vistas: number | null): LecturaGrafico => ({ id, publicacion_id: pub, leida_en, vistas, likes: 10, comentarios: null, compartidos: null, guardados: null });
const nombre = (id: string) => `vídeo ${id}`;
const corto = (id: string) => `corto ${id}`;
const pintar = (lecturas: LecturaGrafico[]) => renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(GraficosMetricas, { lecturas, nombre, corto })));

describe("GraficosMetricas", () => {
  const lecturas = [l("1", "A", "2026-12-14T10:00:00Z", 100), l("2", "A", "2026-12-14T11:00:00Z", 400), l("3", "B", "2026-12-14T11:00:00Z", 200)];

  it("enseña las dos tarjetas, con el vídeo de más vistas elegido y todos en el selector", () => {
    const html = pintar(lecturas);
    expect(html).toContain(traducir("es", "f5.graf_crec_titulo"));
    expect(html).toContain(traducir("es", "f5.graf_comp_titulo"));
    expect(html).toMatch(/<option value="A" selected="">vídeo A<\/option>/);
    expect(html).toContain('<option value="B">vídeo B</option>');
  });

  it("cada gráfico es una imagen con un resumen para lectores de pantalla", () => {
    const html = pintar(lecturas);
    expect(html).toContain(`aria-label="${traducir("es", "f5.graf_crec_aria", { metrica: "Vistas", video: "vídeo A", desde: "100", hasta: "400", n: 2 })}"`);
    expect(html).toContain(`aria-label="${traducir("es", "f5.graf_comp_aria", { n: 2, video: "vídeo A", vistas: "400" })}"`);
    expect(html.split('role="img"').length - 1).toBe(2);
  });

  it("con una sola lectura del vídeo elegido, avisa de que hacen falta dos", () => {
    const html = pintar([l("1", "A", "2026-12-14T10:00:00Z", 100)]);
    expect(html).toContain(traducir("es", "f5.graf_pocos"));
  });

  it("si ningún vídeo tiene vistas, la comparativa lo dice en vez de dibujar barras vacías", () => {
    const html = pintar([l("1", "A", "2026-12-14T10:00:00Z", null)]);
    expect(html).toContain(traducir("es", "f5.graf_sin_vistas"));
  });

  it("sin lecturas no pinta nada (la tabla ya enseña su vacío)", () => {
    expect(pintar([])).toBe("");
  });
});

describe("textoVsMedia", () => {
  it("«×N» con un decimal en el idioma de la interfaz; sin media, nada", () => {
    expect(textoVsMedia(2.345, "es")).toBe("×2,3");
    expect(textoVsMedia(2.345, "en")).toBe("×2.3");
    expect(textoVsMedia(null, "es")).toBe("");
  });

  it("por debajo de 1, dos decimales para que un vídeo pequeño no salga como «×0»", () => {
    expect(textoVsMedia(0.048, "es")).toBe("×0,05");
    expect(textoVsMedia(0, "es")).toBe("×0");
  });
});

describe("VistasPorDia", () => {
  const pintarDia = (lecturas: LecturaGrafico[]) => renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(VistasPorDia, { lecturas, hoy: "2026-12-14", diaDe: (iso: string) => iso.slice(0, 10) })));

  it("título, total de los 30 días y resumen accesible", () => {
    const html = pintarDia([l("1", "A", "2026-12-12T10:00:00Z", 100), l("2", "A", "2026-12-13T10:00:00Z", 400), l("3", "B", "2026-12-13T11:00:00Z", 50)]);
    expect(html).toContain(traducir("es", "f5.dia_titulo"));
    expect(html).toContain(">450<"); // 100 (día 12) + 300 y 50 (día 13)
    expect(html).toContain(`aria-label="${traducir("es", "f5.dia_aria", { total: "450", dias: 2 })}"`);
  });

  it("sin lecturas no pinta nada; con lecturas pero ninguna en la ventana, lo dice", () => {
    expect(pintarDia([])).toBe("");
    expect(pintarDia([l("1", "A", "2026-10-01T10:00:00Z", 100)])).toContain(traducir("es", "f5.dia_vacio"));
  });
});

describe("AnaliticaZernio (A5)", () => {
  const pintarZ = (datos: Parameters<typeof AnaliticaZernio>[0]["datos"]) =>
    renderToStaticMarkup(createElement(ProveedorIdioma, null, createElement(AnaliticaZernio, { datos, local: (iso: string) => ({ dia: (new Date(iso).getUTCDay() + 6) % 7, hora: new Date(iso).getUTCHours() }) })));

  it("sin datos o con las dos partes null (402/403) no pinta nada", () => {
    expect(pintarZ(null)).toBe("");
    expect(pintarZ({ horas: null, seguidores: null })).toBe("");
  });

  it("enseña las mejores horas y los seguidores ganados frente al periodo anterior", () => {
    const html = pintarZ({
      horas: [{ dia: 2, hora: 18, interaccion: 510.3, publicaciones: 15 }],
      seguidores: { dias: [{ dia: "2026-12-20", ganados: 3 }], seguidores: { actual: 1250, ganados: 18 }, antes: { actual: 1232, ganados: 12 } },
    });
    expect(html).toContain(traducir("es", "f5.zer_horas_titulo"));
    expect(html).toContain("18:00");
    expect(html).toContain(traducir("es", "f5.zer_seg_titulo"));
    expect(html).toContain("+18");
    expect(html).toContain(traducir("es", "f5.zer_seg_antes", { n: "+12" }));
  });

  it("sin horas sale solo la de seguidores", () => {
    const html = pintarZ({ horas: null, seguidores: { dias: [], seguidores: { actual: 10, ganados: 0 }, antes: null } });
    expect(html).not.toContain(traducir("es", "f5.zer_horas_titulo"));
    expect(html).toContain(traducir("es", "f5.zer_seg_titulo"));
  });
});
