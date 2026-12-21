// Lógica pura de la interfaz de P7: sacar las descripciones guardadas de las versiones de un clip (regla 28).
// (El árbol de guiones por estructura salió con la pantalla Guiones, front fácil Fase 3.)
import { describe, it, expect } from "vitest";
import { descripcionesGuardadas } from "@/componentes/PDescripciones";

describe("descripcionesGuardadas", () => {
  const V = (id: string, gancho: string | null, descripcion: string | null) => ({ id, formato: "base", limpio: true, gancho, descripcion });

  it("devuelve las versiones con gancho y descripción, con su número en el clip", () => {
    const r = descripcionesGuardadas([V("a", null, null), V("b", "Gancho", "Texto\n\n#a #b #c #d #e"), V("c", "Otro", "Más")]);
    expect(r).toEqual([
      { id: "b", formato: "base", gancho: "Gancho", descripcion: "Texto\n\n#a #b #c #d #e", n: 2 },
      { id: "c", formato: "base", gancho: "Otro", descripcion: "Más", n: 3 },
    ]);
  });

  it("sin ninguna descripción escrita, null", () => {
    expect(descripcionesGuardadas([V("a", null, null), V("b", "Solo gancho", null)])).toBeNull();
    expect(descripcionesGuardadas([])).toBeNull();
  });
});
