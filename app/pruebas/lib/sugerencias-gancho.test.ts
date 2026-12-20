// Mejoras 19-dic (Competencia): en «Tú contra ellos», los tipos de gancho de ellos que tú no usas, con su mejor reel.
import { describe, it, expect } from "vitest";
import { sugerenciasGancho } from "@/lib/ganchos-calculos";

const e = (id: string, gancho_tipo: string | null, vistas: number | null) => ({ id, gancho_tipo, vistas });

describe("sugerenciasGancho", () => {
  it("solo tipos que ellos usan y tú no, con su reel de más vistas, de más a menos vistas y como mucho 3", () => {
    const ellos = [e("a", "dato", 100), e("b", "dato", 900), e("c", "pregunta", 50), e("d", "lista", 5000), e("f", "polemica", 10), e("g", "historia", 20), e("h", null, 99999)];
    const tuyos = [{ gancho_tipo: "pregunta", vistas: 10 }];
    expect(sugerenciasGancho(ellos, tuyos)).toEqual([
      { tipo: "lista", video_id: "d" },
      { tipo: "dato", video_id: "b" },
      { tipo: "historia", video_id: "g" },
    ]);
  });
  it("sin etiquetas de ellos, ninguna", () => {
    expect(sugerenciasGancho([e("a", null, 1)], [])).toEqual([]);
  });
});
