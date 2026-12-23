// Diseño 2026-12-23 chat-lo-que-faltaba, trozo 2: dónde cabe un vídeo de apoyo, con los márgenes del motor (broll.py).
import { describe, it, expect } from "vitest";
import { apoyosQueSalen, huecosDeApoyo, sitioDelReel, sinSitio } from "@/lib/apoyo-sitio";

const MONTAJE = { speed: 1, segments: [[0, 37]] as [number, number][] };
const PALABRAS = [{ texto: "Hola", inicio: 0, fin: 0.4 }, { texto: "adiós", inicio: 36, fin: 36.5 }];
const plano = (n: number, t: number, dur: number) => ({ t, dur, archivo: `assets/broll/broll_${n}.mp4` });
// Los mismos planos que motores/reelkit/pruebas/test_broll.py::test_leer_sanea_y_descarta: cierre en 35, gancho hasta 2,05.
const SPEC = {
  hook: { dur: 2 },
  cta: { t: 35 },
  graficos_clip: [{ tipo: "golpe", t: 19.5, dur: 2 }],
  broll_clip: [plano(0, 5, 9), plano(1, 6, 1), plano(2, 12, 1.5), plano(5, 1, 1.5), plano(6, 20, 1.5), plano(7, 36, 2)],
};
const sitio = (spec: Record<string, unknown>, palabras = PALABRAS, montaje = MONTAJE) => sitioDelReel(spec, palabras, montaje);

describe("apoyosQueSalen: lo que el motor pinta y lo que descarta en silencio", () => {
  it("fuera los que pisan a otro, al gancho, al cierre o a un gráfico a pantalla completa", () => {
    expect(apoyosQueSalen(SPEC, sitio(SPEC)).map((x) => [x.id, x.desde, x.hasta])).toEqual([["b0", 5, 9], ["b2", 12, 13.5]]);
  });
});

describe("sitioDelReel", () => {
  it("sin gancho se puede desde el principio; el título fijo desde el segundo 0 también lo apaga", () => {
    expect(sitio({ cta: { t: 35 } }).gancho).toBeNull();
    expect(sitio({ hook: { dur: 2 }, rotulo: {}, cta: { t: 35 } }).gancho).toBeNull();
    expect(sitio(SPEC).gancho).toBeCloseTo(2.05);
  });
  it("cierre contado desde el final, adelantado a cuando se dice «comenta», y sin cierre hasta el final", () => {
    const cta = { t: 0, dm_at: 2, desde_el_final: 5 };
    expect(sitio({ cta }).cierre).toBe(32);
    expect(sitio({ cta }, [...PALABRAS.slice(0, 1), { texto: "Comenta,", inicio: 30, fin: 30.4 }]).cierre).toBeCloseTo(29.7);
    expect(sitio({ cta: { activo: false } }).cierre).toBeCloseTo(36.75); // con bucle: 0,2 antes del final
    // Si el cierre no cabe antes del margen final, el motor encoge sus tiempos (adaptar_spec).
    expect(sitio({ cta: { t: 0, dm_at: 5, desde_el_final: 5 } }).cierre).toBeCloseTo((32 * 35.6) / 37);
  });
});

describe("huecosDeApoyo y sinSitio", () => {
  it("los huecos libres, en segundos del Reel y sin rozar los márgenes", () => {
    expect(huecosDeApoyo(SPEC, sitio(SPEC))).toEqual([[2.1, 4.6], [9.4, 11.6], [13.9, 19.4], [21.6, 34.7]]);
  });
  it("un plano que no saldría, o que echaría a otro, se rechaza con el motivo y los huecos", () => {
    const con = (n: number, t: number, dur: number) => {
      const spec = { ...SPEC, broll_clip: [...SPEC.broll_clip, plano(n, t, dur)] };
      return sinSitio(spec, sitio(spec), `b${n}`, (t) => t);
    };
    expect(con(9, 15, 2)).toBeNull();
    expect(con(9, 1, 1)!.motivo).toMatch(/gancho.*de 2,1 a 4,6 s/);
    expect(con(9, 34, 1)!.motivo).toContain("cierre");
    expect(con(9, 20, 1)!.motivo).toContain("gráfico");
    expect(con(9, 8, 1)!.motivo).toContain("otro vídeo de apoyo");
    expect(con(9, 4, 1)!.motivo).toContain("otro vídeo de apoyo"); // echaría al b0
    expect(con(9, 1, 1)!.motivo_en).toContain("from 2.1 to 4.6 s");
  });
});
