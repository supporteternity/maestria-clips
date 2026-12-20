// Mejoras 19-dic (fallos silenciosos): qué fallos de un GET opcional se avisan y cuáles ocultan la pieza.
import { describe, it, expect } from "vitest";
import { falloAvisable } from "@/componentes/Estados";

describe("falloAvisable", () => {
  it("403, 404 y 409 se ocultan (no va contigo); 401 pide entrar; lo demás es fallo de red", () => {
    expect(falloAvisable(403)).toBeNull();
    expect(falloAvisable(404)).toBeNull();
    expect(falloAvisable(409)).toBeNull();
    expect(falloAvisable(401)).toBe("sin_sesion");
    expect(falloAvisable(0)).toBe("red");
    expect(falloAvisable(500)).toBe("red");
    expect(falloAvisable(503)).toBe("red");
  });
});
