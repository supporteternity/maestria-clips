import { describe, it, expect } from "vitest";
import { cuerpoCuenta } from "@/lib/cuentas-ui";

describe("cuentas-ui (A1: alta de la cuenta de Instagram desde la app)", () => {
  it("arma el cuerpo de POST /api/cuentas con Instagram, el usuario sin @ ni espacios y el id de Zernio", () => {
    expect(cuerpoCuenta("  @Mi_Marca ", " 66b2e19d8c3f ")).toEqual({ red: "instagram", usuario: "Mi_Marca", zernio_cuenta_id: "66b2e19d8c3f" });
  });
  it("sin id de Zernio no manda el campo (la API lo admite vacío)", () => {
    expect(cuerpoCuenta("marca", "   ")).toEqual({ red: "instagram", usuario: "marca" });
  });
});

import { cuerpoUbicacion, textoUbicacion, ubicacionElegida } from "@/lib/cuentas-ui";

describe("cuentas-ui (B2: ubicación, regla 20)", () => {
  const campos = { ciudad: " Puerto Vallarta ", estado: " Jalisco ", pais: "México", codigo: "", latitud: "20,6597", longitud: " -105.2253 " };

  it("arma el cuerpo de POST /api/ubicaciones con números (admite coma decimal) y sin opcionales vacíos", () => {
    expect(cuerpoUbicacion(campos)).toEqual({ ciudad: "Puerto Vallarta", estado: "Jalisco", pais: "México", latitud: 20.6597, longitud: -105.2253 });
  });

  it("sin latitud ni longitud (las dos vacías) vale: el cuerpo va sin coordenadas (diseño 2026-12-19)", () => {
    expect(cuerpoUbicacion({ ...campos, latitud: " ", longitud: "" })).toEqual({ ciudad: "Puerto Vallarta", estado: "Jalisco", pais: "México" });
  });

  it("devuelve null si la latitud o la longitud no son números", () => {
    expect(cuerpoUbicacion({ ...campos, latitud: "" })).toBeNull();
    expect(cuerpoUbicacion({ ...campos, longitud: "oeste" })).toBeNull();
  });

  it("describe una ubicación con ciudad, estado y país", () => {
    expect(textoUbicacion({ ciudad: "Puerto Vallarta", estado: "Jalisco", pais: "México" })).toBe("Puerto Vallarta, Jalisco, México");
    expect(textoUbicacion({ ciudad: "Madrid", estado: null, pais: "España" })).toBe("Madrid, España");
  });

  it("el valor vacío del selector es null (usar la de la marca)", () => {
    expect(ubicacionElegida("")).toBeNull();
    expect(ubicacionElegida("01ABC")).toBe("01ABC");
  });
});
