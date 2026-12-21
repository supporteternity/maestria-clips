// D5 (INVESTIGACION-cinetic-cuadrantia §5): claves que el chat toca sin que el pedido las nombre (de momento solo se registran).
import { describe, it, expect } from "vitest";
import { clavesDePaso } from "@/lib/cambiar-edicion";

const poner = (clave: string, valor: unknown) => ({ op: "poner", clave, valor });

describe("clavesDePaso", () => {
  it("«subtítulos más grandes» con tamaño y transiciones → solo transitions.every va de paso", () => {
    expect(clavesDePaso("Subtítulos más grandes", [poner("look.caption.size", 100), poner("transitions.every", 2)])).toEqual(["transitions.every"]);
  });
  it("solo lo pedido → nada", () => {
    expect(clavesDePaso("subtítulos más grandes", [poner("look.caption.size", 100)])).toEqual([]);
    expect(clavesDePaso("Quita el segundo 7 y resalta dinero", [{ op: "quitar_tramo", desde_s: 7, hasta_s: 8 }, { op: "anadir", clave: "captions.highlight", valores: ["dinero"] }])).toEqual([]);
    expect(clavesDePaso("más dinámico", [poner("transitions.every", 1), poner("presenter.auto.every", 1)])).toEqual([]);
  });
  it("operaciones sin clave usan el nombre de la operación; la última parte de la clave también vale", () => {
    expect(clavesDePaso("pon la música más baja", [poner("musica.volumen", 10), { op: "recorte", inicio_s: 1, fin_s: 9 }])).toEqual(["recorte"]);
    expect(clavesDePaso("cambia el every", [poner("transitions.every", 3)])).toEqual([]);
  });
});
