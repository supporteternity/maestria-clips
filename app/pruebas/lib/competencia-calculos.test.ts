// Diseño 2026-12-18 §3.2: la media de una cuenta es la MEDIANA de las vistas de sus reels con vistas > 0 y de más de 48 h.
import { describe, it, expect } from "vitest";
import { medianaVistas, vecesSobre } from "@/lib/competencia-calculos";

const AHORA = new Date("2026-12-18T12:00:00Z");
const viejo = "2026-12-01T00:00:00Z";
const reciente = "2026-12-17T12:00:00Z"; // hace 24 h
const v = (vistas: number | null, publicado_en: string | null = viejo) => ({ vistas, publicado_en });

describe("medianaVistas", () => {
  it("impares: el del medio", () => {
    expect(medianaVistas([v(10), v(1000), v(30)], AHORA)).toBe(30);
  });
  it("pares: media de los dos del medio", () => {
    expect(medianaVistas([v(10), v(20), v(40), v(2_000_000)], AHORA)).toBe(30);
  });
  it("excluye vistas 0 o null y los de menos de 48 h; la fecha desconocida cuenta", () => {
    expect(medianaVistas([v(0), v(null), v(10), v(20, null), v(30), v(9999, reciente)], AHORA)).toBe(20);
  });
  it("una fecha que no se puede leer cuenta como desconocida", () => {
    expect(medianaVistas([v(10), v(20), v(30), v(1000, "basura")], AHORA)).toBe(25);
  });
  it("con menos de 3 válidos usa todos los que tienen vistas (también los recientes)", () => {
    expect(medianaVistas([v(10), v(20), v(90, reciente), v(0)], AHORA)).toBe(20);
  });
  it("vacío o sin vistas → null", () => {
    expect(medianaVistas([], AHORA)).toBeNull();
    expect(medianaVistas([v(0), v(null)], AHORA)).toBeNull();
  });
});

describe("vecesSobre", () => {
  it("redondea a 2 decimales", () => {
    expect(vecesSobre(1000, 300)).toBe(3.33);
  });
  it("sin vistas o sin media → null", () => {
    expect(vecesSobre(null, 300)).toBeNull();
    expect(vecesSobre(100, null)).toBeNull();
    expect(vecesSobre(100, 0)).toBeNull();
  });
});
