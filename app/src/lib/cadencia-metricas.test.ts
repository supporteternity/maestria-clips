// B5: la regla de la cadencia contra la tabla de casos que comparte con el central (cadencia-casos.json).
import { describe, it, expect } from "vitest";
import casos from "./cadencia-casos.json";
import { proximaLectura, proximaLecturaEn, rachaSinCambios, toca, type LecturaCadencia } from "./cadencia-metricas";

describe("proximaLectura(edad, racha)", () => {
  for (const c of casos.proximaLectura) {
    it(`edad ${c.edad} h, racha ${c.racha} → ${c.min} min`, () => {
      expect(proximaLectura(Number(c.edad), c.racha)).toBe(c.min);
    });
  }
  it("edad infinita → última banda, igual que la copia del central", () => {
    expect(proximaLectura(Infinity, 0)).toBe(1440);
  });
});

describe("rachaSinCambios", () => {
  for (const c of casos.rachaSinCambios) {
    it(`${c.nota} → ${c.n}`, () => {
      expect(rachaSinCambios(c.lecturas as LecturaCadencia[])).toBe(c.n);
    });
  }
});

describe("proximaLecturaEn", () => {
  for (const c of casos.proximaLecturaEn) {
    it(`caso ${c.caso}${c.nota ? `: ${c.nota}` : ""}`, () => {
      expect(proximaLecturaEn(c.publicada_en, c.lecturas as LecturaCadencia[])).toBe(c.resultado);
    });
  }
});

describe("toca", () => {
  for (const c of casos.toca.casos) {
    it(`${c.proxima} → ${c.toca}`, () => {
      expect(toca(c.proxima, new Date(casos.toca.ahora))).toBe(c.toca);
    });
  }
});
