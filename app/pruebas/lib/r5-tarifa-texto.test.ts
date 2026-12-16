// R5 · 2c (T6, 20261218001700_tarifa_mes.sql): calcular_pagos usa la tarifa del mes; un cambio vale desde el mes
// siguiente. El subtítulo de Ajustes globales lo dice así en los dos idiomas.
import { describe, it, expect } from "vitest";
import { es, en } from "@/i18n/v2/f5b";

describe("Ajustes globales: la tarifa nueva cuenta desde el mes siguiente", () => {
  it("en español y en inglés", () => {
    expect(es["v2.f5b.ag_sub"]).toMatch(/desde el mes siguiente/);
    expect(es["v2.f5b.ag_sub"]).not.toMatch(/mes abierto/);
    expect(en["v2.f5b.ag_sub"]).toMatch(/from the following month/);
    expect(en["v2.f5b.ag_sub"]).not.toMatch(/open month/);
  });
});
