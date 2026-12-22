// B5 §7: la línea «Próxima lectura» de Métricas (junto a «Leer ahora»), en los dos idiomas.
import { describe, expect, it } from "vitest";
import { textoProximaLectura } from "@/componentes/CMetricas";
import { traducir } from "@/i18n/textos";

const AHORA = new Date("2026-12-21T12:00:00.000Z");
const en = (min: number) => new Date(AHORA.getTime() + min * 60_000).toISOString();
const es = (clave: string, vars?: Record<string, string | number>) => traducir("es", clave as never, vars);
const ing = (clave: string, vars?: Record<string, string | number>) => traducir("en", clave as never, vars);

describe("textoProximaLectura", () => {
  it("minutos si falta menos de 1 h, horas redondeadas hasta 48 h y días a partir de ahí", () => {
    expect(textoProximaLectura(en(25), AHORA, es)).toBe("Próxima lectura: en 25 min");
    expect(textoProximaLectura(en(170), AHORA, es)).toBe("Próxima lectura: en 3 h");
    expect(textoProximaLectura(en(47 * 60), AHORA, es)).toBe("Próxima lectura: en 47 h");
    expect(textoProximaLectura(en(8 * 1440), AHORA, es)).toBe("Próxima lectura: en 8 días");
    expect(textoProximaLectura(en(170), AHORA, ing)).toBe("Next reading: in 3 h");
    expect(textoProximaLectura(en(8 * 1440), AHORA, ing)).toBe("Next reading: in 8 days");
  });

  it("si ya toca (ahora o pasada), «en la próxima pasada»", () => {
    expect(textoProximaLectura(en(0), AHORA, es)).toBe("Próxima lectura: en la próxima pasada (como mucho 1 h)");
    expect(textoProximaLectura(en(-30), AHORA, ing)).toBe("Next reading: on the next pass (within 1 h)");
  });

  it("con null o sin el campo (modo central) no sale nada", () => {
    expect(textoProximaLectura(null, AHORA, es)).toBeNull();
    expect(textoProximaLectura(undefined, AHORA, es)).toBeNull();
  });
});
