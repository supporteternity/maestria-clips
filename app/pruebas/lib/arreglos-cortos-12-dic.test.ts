// Recorrido del 12-dic (informe 32 §9): hallazgo 4 («Extraer estructura» activo sin transcripción) y hallazgo 8 (Publicar sin
// enlace a Cuentas y sin elegir la única cuenta).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { cuentaElegida } from "@/lib/publicar-ui";
import { TEXTOS } from "@/i18n/textos";

const fuente = (n: string) => fs.readFileSync(path.resolve(__dirname, "../../src/componentes", n), "utf8");

describe("Publicar: la cuenta", () => {
  it("con una sola cuenta activa y nada elegido, se usa esa", () => {
    expect(cuentaElegida("", [{ id: "C1" }])).toBe("C1");
  });
  it("lo que elige la persona manda; con varias o ninguna, nada elegido", () => {
    expect(cuentaElegida("C2", [{ id: "C1" }, { id: "C2" }])).toBe("C2");
    expect(cuentaElegida("", [{ id: "C1" }, { id: "C2" }])).toBe("");
    expect(cuentaElegida("", [])).toBe("");
  });
  it("una cuenta elegida que ya no está activa no se manda", () => {
    expect(cuentaElegida("VIEJA", [{ id: "C1" }])).toBe("C1");
    expect(cuentaElegida("VIEJA", [{ id: "C1" }, { id: "C2" }])).toBe("");
  });
  it("CPublicar usa cuentaElegida y, sin cuentas, enlaza a Cuentas", () => {
    const f = fuente("CPublicar.tsx");
    expect(f).toContain("cuentaElegida(");
    expect(f).toMatch(/c\.pub_sin_cuentas[\s\S]{0,400}href="\/cuentas"/);
    for (const k of ["c.pub_ir_cuentas"] as const) {
      expect(TEXTOS.es[k]).toBeTruthy();
      expect(TEXTOS.en[k]).toBeTruthy();
    }
  });
});

