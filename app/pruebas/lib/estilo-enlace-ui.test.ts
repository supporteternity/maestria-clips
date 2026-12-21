// Lógica de pantalla de «Estilo desde un enlace» (diseño 2026-12-13): comprobación rápida del enlace, segundo legible y
// opciones de muestra (clips y brutos transcritos).
import { describe, it, expect } from "vitest";
import { pareceReelInstagram, segundoLegible, opcionesMuestra, colorValido } from "@/lib/estilo-enlace-ui";

describe("pareceReelInstagram", () => {
  it("sí con /reel/, /p/ y /tv/ de instagram.com", () => {
    expect(pareceReelInstagram("https://www.instagram.com/reel/ABC/")).toBe(true);
    expect(pareceReelInstagram("  https://instagram.com/p/x_y-1/?igsh=1 ")).toBe(true);
  });
  it("no con otros sitios, perfiles o texto suelto", () => {
    expect(pareceReelInstagram("https://youtube.com/shorts/x")).toBe(false);
    expect(pareceReelInstagram("https://www.instagram.com/maestria/")).toBe(false);
    expect(pareceReelInstagram("https://instagram.com.malo.com/reel/x/")).toBe(false);
    expect(pareceReelInstagram("hola")).toBe(false);
  });
});

describe("segundoLegible", () => {
  it("m:ss, y vacío sin tiempo", () => {
    expect(segundoLegible(3.4)).toBe("0:03");
    expect(segundoLegible(75)).toBe("1:15");
    expect(segundoLegible(null)).toBe("");
  });
});

describe("opcionesMuestra", () => {
  const brutos = [
    { id: "B1", nombre: "charla.mp4", transcripcion_ruta: "brutos/B1/t.json" },
    { id: "B2", nombre: null, transcripcion_ruta: null },
  ];
  const clips = [{ id: "C1", bruto_id: "B1", inicio_s: 10, fin_s: 25.5 }, { id: "C2", bruto_id: "B2", inicio_s: 0, fin_s: 5 }];
  it("solo clips y brutos transcritos, primero los clips", () => {
    const o = opcionesMuestra(clips, brutos);
    expect(o.map((x) => x.valor)).toEqual(["clip:C1", "bruto:B1"]);
    expect(o[0].etiqueta).toContain("charla.mp4");
    expect(o[0].etiqueta).toContain("0:10–0:25");
  });
});

describe("opcionesMuestra sin clips editados ni vídeos ajenos", () => {
  it("quita los clips que salen de una edición y los brutos que no son archivo o grabación", () => {
    const brutos = [
      { id: "B1", nombre: "charla.mp4", transcripcion_ruta: "t.json", origen: "archivo" },
      { id: "B3", nombre: "ajeno", transcripcion_ruta: "t.json", origen: "url" },
    ];
    const clips = [
      { id: "C1", bruto_id: "B1", inicio_s: 0, fin_s: 5, editado: true },
      { id: "C2", bruto_id: "B1", inicio_s: 0, fin_s: 5, editado: false },
      { id: "C3", bruto_id: "B3", inicio_s: 0, fin_s: 5 },
    ];
    expect(opcionesMuestra(clips, brutos).map((x) => x.valor)).toEqual(["clip:C2", "bruto:B1"]);
  });
});

describe("colorValido", () => {
  it("#rrggbb", () => {
    expect(colorValido("#A1b2C3")).toBe(true);
    expect(colorValido("rojo")).toBe(false);
  });
});
