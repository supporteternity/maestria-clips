// Mejoras 19-dic: en /videos, «Reels de la competencia» es plegable (cerrado con más de 5) y cada fila lleva la tarjeta
// compacta (miniatura, @cuenta, × media) en vez de la URL en crudo; tras extraer la estructura se ve el fotograma.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const s = fs.readFileSync(path.resolve(__dirname, "../../src/componentes/BVideos.tsx"), "utf8");
const fila = s.slice(s.indexOf("function FilaCompetencia"), s.indexOf("export interface BrutoCompartidoVisto"));

describe("/videos · Reels de la competencia", () => {
  it("bloque <details> abierto solo con 5 reels o menos", () => {
    expect(s).toMatch(/<details open=\{competencia\.carga\.datos\.videos\.length <= 5\}>/);
    expect(s).toContain('t("b.vid.comp_ver"');
  });
  it("la fila no pinta la URL como texto: miniatura, @cuenta y × media", () => {
    expect(fila).not.toMatch(/>\{v\.url\}</);
    expect(fila).toMatch(/<img src=\{v\.fotograma_url\}/);
    expect(fila).toContain("`@${v.usuario}`");
    expect(fila).toContain("vecesCorto(v.veces_sobre_media");
  });
  it("con la estructura extraída, el fotograma va a su lado", () => {
    const caja = fila.slice(fila.indexOf("{estructura && ("));
    expect(caja.slice(0, 600)).toContain("v.fotograma_url");
  });
});
