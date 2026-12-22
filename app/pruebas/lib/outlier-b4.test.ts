// B4 · Puntuación de outlier 0–100 (idea de openoutlier metrics.js y Reel-Radar metrics.ts, MIT): vistas del post frente
// a la mediana de los posts ANTERIORES de la misma cuenta. No toca la regla de 10× ni el P80.
import { describe, expect, it } from "vitest";
import { OUTLIER_MIN_BASE, puntuacionOutlier } from "@/lib/competencia-calculos";
import { conVsMedia, type ReelLista } from "@/lib/reels-calculos";

const AHORA = new Date("2026-12-21T12:00:00Z");
const dia = (d: number) => `2026-12-${String(d).padStart(2, "0")}T12:00:00Z`;
const p = (id: string, vistas: number | null, d: number, fijado = false) => ({ id, vistas, publicado_en: dia(d), fijado });
// 5 posts del 1 al 5 con 100, 200, 300, 400, 10000 vistas: mediana 300.
const base = [p("a", 100, 1), p("b", 200, 2), p("c", 300, 3), p("d", 400, 4), p("e", 10000, 5)];

describe("puntuacionOutlier", () => {
  it("usa la mediana (no la media): igual que la mediana → 50; el doble → 75; la mitad → 25", () => {
    expect(puntuacionOutlier(p("x", 300, 10), base, AHORA)).toBe(50);
    expect(puntuacionOutlier(p("x", 600, 10), base, AHORA)).toBe(75);
    expect(puntuacionOutlier(p("x", 150, 10), base, AHORA)).toBe(25);
  });
  it("recorta a 0–100", () => {
    expect(puntuacionOutlier(p("x", 300 * 1024, 10), base, AHORA)).toBe(100);
    expect(puntuacionOutlier(p("x", 1, 10), base, AHORA)).toBe(0);
  });
  it("no mira al futuro: los posteriores al puntuado no cuentan", () => {
    const todos = [...base, p("f1", 1_000_000, 12), p("f2", 1_000_000, 13), p("f3", 1_000_000, 14)];
    expect(puntuacionOutlier(p("x", 300, 10), todos, AHORA)).toBe(50);
  });
  it("excluye fijados y posts de menos de 72 h de la base", () => {
    const todos = [...base, p("fij", 1_000_000, 6, true), p("nuevo", 1_000_000, 19)]; // el 19 a mediodía: 48 h
    expect(puntuacionOutlier(p("x", 300, 20), todos, AHORA)).toBe(50);
  });
  it("se excluye a sí mismo y a los que no tienen vistas", () => {
    expect(puntuacionOutlier(p("x", 300, 10), [...base, p("x", 300, 10), p("n", null, 6), p("z", 0, 7)], AHORA)).toBe(50);
  });
  it(`sin ${OUTLIER_MIN_BASE} anteriores válidos, sin fecha o sin vistas → null`, () => {
    expect(puntuacionOutlier(p("x", 300, 10), base.slice(1), AHORA)).toBeNull();
    expect(puntuacionOutlier({ id: "x", vistas: 300, publicado_en: null }, base, AHORA)).toBeNull();
    expect(puntuacionOutlier(p("x", null, 10), base, AHORA)).toBeNull();
    // Revisión final: 0 vistas es «aún sin dato» (recién publicado), como en la base y en mediaReferencia; no «outlier 0».
    expect(puntuacionOutlier(p("x", 0, 10), base, AHORA)).toBeNull();
  });
  it("la base son los 30 anteriores más recientes", () => {
    const viejos = Array.from({ length: 10 }, (_, i) => ({ id: `v${i}`, vistas: 1, publicado_en: `2026-10-${String(i + 1).padStart(2, "0")}T00:00:00Z` }));
    const recientes = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, vistas: 300, publicado_en: `2026-11-${String(i + 1).padStart(2, "0")}T00:00:00Z` }));
    expect(puntuacionOutlier(p("x", 300, 10), [...viejos, ...recientes], AHORA)).toBe(50);
  });
});

describe("conVsMedia · outlier por cuenta", () => {
  const r = (id: string, cuenta: string, vistas: number, d: number): ReelLista => ({
    id, version_id: `V${id}`, tipo: "normal", publicada_en: dia(d), retirada_en: null, gancho: null, formato: "vertical_completo", estilo: null,
    duracion_s: 30, cuenta, leida_en: null, vistas, likes: null, comentarios: null, compartidos: null, guardados: null, vistas_hace_24h: null,
  });
  it("solo compara con los anteriores de la misma cuenta y no cambia vsMedia", () => {
    const reels = [1, 2, 3, 4, 5].map((d) => r(`a${d}`, "a", 100, d)).concat([r("b1", "b", 1_000_000, 6), r("x", "a", 200, 10)]);
    const c = conVsMedia(reels, AHORA);
    const x = c.find((y) => y.id === "x")!;
    expect(x.outlier).toBe(75);
    expect(c.find((y) => y.id === "b1")!.outlier).toBeNull();
    expect(x.vsMedia).toBeCloseTo(200 / ((500 + 1_000_000 + 200) / 7));
  });
  it("el mismo usuario en Instagram y en TikTok son dos cuentas: no se mezclan", () => {
    const ig = [1, 2, 3, 4, 5].map((d) => ({ ...r(`i${d}`, "marca", 100, d), cuenta_social_id: "IG" }));
    const tt = { ...r("t", "marca", 200, 10), cuenta_social_id: "TT" };
    expect(conVsMedia([...ig, tt], AHORA).find((y) => y.id === "t")!.outlier).toBeNull();
  });
});
