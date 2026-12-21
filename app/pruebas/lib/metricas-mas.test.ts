// Métricas: las gráficas de Arko que faltaban (diseño 2026-12-14-metricas-todas-las-graficas). Cálculos puros.
import { describe, it, expect } from "vitest";
import { interaccionesPorDia, composicion, porDiaSemana, tendenciaReels, diaADiaReel, reelVsMedia, miniSerie, horasLocales } from "@/lib/metricas-mas";
import type { LecturaGrafico } from "@/lib/metricas-graficos";

const dia = (iso: string) => iso.slice(0, 10);
const l = (id: string, pub: string, leida_en: string, o: Partial<LecturaGrafico>): LecturaGrafico => ({
  id, publicacion_id: pub, leida_en, vistas: null, likes: null, comentarios: null, compartidos: null, guardados: null, ...o,
});
// A: dos días de lecturas. B: un día.
const lecturas = [
  l("1", "A", "2026-12-10T10:00:00Z", { vistas: 1000, likes: 50, comentarios: 5, guardados: 10 }),
  l("2", "A", "2026-12-11T10:00:00Z", { vistas: 1600, likes: 80, comentarios: 7, guardados: 20 }),
  l("3", "B", "2026-12-11T09:00:00Z", { vistas: 400, likes: 20, compartidos: 4 }),
];

describe("interaccionesPorDia", () => {
  it("lo nuevo de cada tipo por día (la primera foto cuenta entera); null en los días sin dato", () => {
    const s = interaccionesPorDia(lecturas, "2026-12-12", 3, dia);
    expect(s).toEqual([
      { dia: "2026-12-10", likes: 50, comentarios: 5, compartidos: null, guardados: 10 },
      { dia: "2026-12-11", likes: 50, comentarios: 2, compartidos: 4, guardados: 10 },
      { dia: "2026-12-12", likes: null, comentarios: null, compartidos: null, guardados: null },
    ]);
  });
});

describe("composicion", () => {
  it("suma la última lectura de cada reel por tipo, con su fracción; fuera los tipos a 0 o sin dato", () => {
    const c = composicion(lecturas);
    expect(c.map((x) => [x.clave, x.valor])).toEqual([["likes", 100], ["guardados", 20], ["comentarios", 7], ["compartidos", 4]]);
    expect(c[0].fraccion).toBeCloseTo(100 / 131);
  });

  it("sin interacciones: lista vacía", () => {
    expect(composicion([l("1", "A", "2026-12-10T10:00:00Z", { vistas: 10 })])).toEqual([]);
  });
});

describe("porDiaSemana", () => {
  it("7 días (lunes primero): media de vistas de los reels publicados ese día y cuántos; null sin reels con vistas", () => {
    const pubs = [
      { id: "A", publicada_en: "2026-12-07T10:00:00Z" }, // lunes
      { id: "B", publicada_en: "2026-12-14T10:00:00Z" }, // lunes
      { id: "C", publicada_en: "2026-12-12T10:00:00Z" }, // sábado, sin lecturas
    ];
    const local = (iso: string) => ({ dia: (new Date(iso).getUTCDay() + 6) % 7, hora: 0 });
    const s = porDiaSemana(lecturas, pubs, local);
    expect(s).toHaveLength(7);
    expect(s[0]).toEqual({ dia: 0, media: 1000, n: 2 });
    expect(s[5]).toEqual({ dia: 5, media: null, n: 1 });
    expect(s[2]).toEqual({ dia: 2, media: null, n: 0 });
  });
});

describe("tendenciaReels", () => {
  it("reels con vistas en orden de publicación, con la media de los 3 últimos", () => {
    const pubs = [{ id: "B", publicada_en: "2026-12-09T10:00:00Z" }, { id: "A", publicada_en: "2026-12-05T10:00:00Z" }, { id: "Z", publicada_en: null }];
    expect(tendenciaReels(lecturas, pubs)).toEqual([
      { publicacion_id: "A", vistas: 1600, media3: 1600 },
      { publicacion_id: "B", vistas: 400, media3: 1000 },
    ]);
  });
});

describe("diaADiaReel", () => {
  it("vistas nuevas e interacciones nuevas por día de un reel", () => {
    expect(diaADiaReel(lecturas, "A", dia)).toEqual([
      { dia: "2026-12-10", vistas: 1000, interacciones: 65 },
      { dia: "2026-12-11", vistas: 600, interacciones: 42 },
    ]);
  });
});

describe("reelVsMedia", () => {
  it("cada métrica del reel frente a la media de tus reels con dato en ella", () => {
    const f = reelVsMedia(lecturas, "B");
    expect(f.map((x) => x.clave)).toEqual(["vistas", "likes", "comentarios", "compartidos", "guardados"]);
    expect(f[0]).toEqual({ clave: "vistas", reel: 400, media: 1000 });
    expect(f[3]).toEqual({ clave: "compartidos", reel: 4, media: 4 });
    expect(f[2]).toEqual({ clave: "comentarios", reel: null, media: 7 });
  });
});

describe("miniSerie", () => {
  it("vistas acumuladas por día del reel (para la mini gráfica de la tarjeta)", () => {
    expect(miniSerie(lecturas, "A", dia)).toEqual([{ dia: "2026-12-10", valor: 1000 }, { dia: "2026-12-11", valor: 1600 }]);
    expect(miniSerie(lecturas, "Z", dia)).toEqual([]);
  });
});

describe("horasLocales (A5)", () => {
  const h = (dia: number, hora: number, interaccion: number) => ({ dia, hora, interaccion, publicaciones: 1 });
  // Zona de prueba: UTC+2, sin horario de verano.
  const masDos = (iso: string) => {
    const d = new Date(Date.parse(iso) + 2 * 3_600_000);
    return { dia: (d.getUTCDay() + 6) % 7, hora: d.getUTCHours() };
  };

  it("pasa día y hora de UTC a la zona local (domingo 23 h UTC → lunes 1 h) y ordena por interacción, como mucho n", () => {
    const r = horasLocales([h(0, 9, 100), h(6, 23, 500), h(2, 18, 300)], new Date("2026-12-21T10:00:00Z"), masDos, 2);
    expect(r).toEqual([h(0, 1, 500), h(2, 20, 300)]);
  });
});
