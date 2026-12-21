// Front fácil, Fase 5 (Estilos): las fases visibles de «Analizando» salen del paso real del trabajo `estilo_enlace`
// (lib/estilo-enlace.ts) y de la prueba en un vídeo tuyo; el estado de cada estilo en una palabra; y la lista de lo que se
// copió (Igual / Parecido / No) a partir de analisis.json.
import { describe, it, expect } from "vitest";
import { FASES_ANALISIS, faseDelAnalisis, filasCopiado, palabraEstado } from "@/lib/estilos-pantalla";

describe("faseDelAnalisis", () => {
  it("cada paso del trabajo cae en su fase", () => {
    expect(FASES_ANALISIS).toHaveLength(5);
    expect(faseDelAnalisis(null)).toBe(0);
    expect(faseDelAnalisis({ estado: "en_cola", paso: null, progreso: 0 })).toBe(0);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "pidiendo el reel", progreso: 0.05 })).toBe(0);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "descargando", progreso: 0.15 })).toBe(0);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "transcribiendo", progreso: 0.25 })).toBe(1);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "midiendo cortes y sonidos", progreso: 0.4 })).toBe(2);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "sacando fotogramas", progreso: 0.5 })).toBe(2);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "analizando con Claude", progreso: 0.6 })).toBe(3);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "comprobando el estilo", progreso: 0.9 })).toBe(3);
    expect(faseDelAnalisis({ estado: "hecho", paso: "terminado", progreso: 1 })).toBe(4);
  });

  it("un paso que no conoce se sitúa por el progreso", () => {
    expect(faseDelAnalisis({ estado: "en_curso", paso: "otro", progreso: 0.2 })).toBe(0);
    expect(faseDelAnalisis({ estado: "en_curso", paso: "otro", progreso: 0.35 })).toBe(1);
    expect(faseDelAnalisis({ estado: "en_curso", paso: null, progreso: 0.5 })).toBe(2);
    expect(faseDelAnalisis({ estado: "en_curso", paso: null, progreso: 0.7 })).toBe(3);
  });
});

describe("palabraEstado", () => {
  it("Listo / Preparando / Con fallo", () => {
    expect(palabraEstado("validado")).toEqual({ clave: "est3.listo", clase: "ok" });
    expect(palabraEstado("borrador")).toEqual({ clave: "est3.preparando", clase: "aviso" });
    expect(palabraEstado("roto")).toEqual({ clave: "est3.con_fallo", clase: "mal" });
    expect(palabraEstado("raro")).toEqual({ clave: "est3.preparando", clase: "aviso" });
  });
  it("validándose ahora cuenta como Preparando aunque estuviera listo", () => {
    expect(palabraEstado("validado", true)).toEqual({ clave: "est3.preparando", clase: "aviso" });
  });
});

describe("filasCopiado", () => {
  it("copiado → Igual, aproximado → Parecido (con cómo), no copiado → No (con por qué)", () => {
    const filas = filasCopiado({
      copiado: [{ que: "Subtítulos de 2 palabras", tiempo_s: 1.5 }],
      aproximado: [{ que: "Letra", como: "Montserrat en vez de una de pago", tiempo_s: null }],
      no_copiado: [{ que: "Planos del vídeo", por_que: "son de otro creador", tiempo_s: null }],
    });
    expect(filas).toEqual([
      { que: "Subtítulos de 2 palabras", detalle: null, tiempo_s: 1.5, estado: "igual" },
      { que: "Letra", detalle: "Montserrat en vez de una de pago", tiempo_s: null, estado: "parecido" },
      { que: "Planos del vídeo", detalle: "son de otro creador", tiempo_s: null, estado: "no" },
    ]);
  });
});
