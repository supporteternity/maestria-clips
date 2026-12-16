// V2-FR-061 (hallazgo 6 de la auditoría del 16-dic): las versiones se parten en los límites de frase y, sin título,
// el gancho es la primera frase de la transcripción. Funciones puras.
import { describe, it, expect } from "vitest";
import { frasesDe, tramosDeFrases, ganchoDeFrases } from "@/lib/versiones-opciones";

const p = (texto: string, inicio: number, fin: number) => ({ texto, inicio, fin });

// 6 frases: «Hoy te cuento algo.» 0–2 · «Es muy fácil.» 2,4–4 · «Primero, mira esto» 4,2–6 (pausa larga) ·
// «y luego aquello.» 7–9 · «Funciona siempre.» 9,3–11 · «Comenta GUIA y te lo mando.» 11,4–14
const PALABRAS = [
  p("Hoy", 0, 0.4), p("te", 0.5, 0.7), p("cuento", 0.8, 1.3), p("algo.", 1.4, 2),
  p("Es", 2.4, 2.7), p("muy", 2.8, 3.2), p("fácil.", 3.3, 4),
  p("Primero,", 4.2, 4.8), p("mira", 4.9, 5.4), p("esto", 5.5, 6),
  p("y", 7, 7.2), p("luego", 7.3, 7.8), p("aquello.", 7.9, 9),
  p("Funciona", 9.3, 10), p("siempre.", 10.1, 11),
  p("Comenta", 11.4, 12), p("GUIA", 12.1, 12.6), p("y", 12.7, 12.8), p("te", 12.9, 13), p("lo", 13.1, 13.3), p("mando.", 13.4, 14),
];

describe("frasesDe", () => {
  it("corta en . ? ! … y en las pausas largas", () => {
    const f = frasesDe(PALABRAS);
    expect(f.map((x) => x.texto)).toEqual(["Hoy te cuento algo.", "Es muy fácil.", "Primero, mira esto", "y luego aquello.", "Funciona siempre.", "Comenta GUIA y te lo mando."]);
    expect(f[2]).toEqual({ texto: "Primero, mira esto", inicio: 4.2, fin: 6 });
  });

  it("sin palabras, sin frases", () => {
    expect(frasesDe([])).toEqual([]);
  });
});

describe("tramosDeFrases", () => {
  it("los cortes caen entre frases y el último tramo es la última frase (el cierre)", () => {
    const t = tramosDeFrases(frasesDe(PALABRAS), null)!;
    expect(t[0][0]).toBe(0);
    for (let i = 1; i < t.length; i++) expect(t[i][0]).toBe(t[i - 1][1]);
    expect(t.at(-1)).toEqual([11.2, 14]);
    // cada corte está en el hueco entre dos frases, nunca dentro de una
    const frases = frasesDe(PALABRAS);
    for (const [, fin] of t.slice(0, -1)) expect(frases.some((f) => f.fin <= fin && frases.some((g) => g.inicio >= fin && g.inicio - f.fin < 2))).toBe(true);
    expect(t.length).toBeGreaterThanOrEqual(4);
    expect(t.length).toBeLessThanOrEqual(8);
  });

  it("con el inicio del cierre (CTA) sabido, el cierre empieza en el último hueco antes de él", () => {
    const t = tramosDeFrases(frasesDe(PALABRAS), 10.5)!;
    expect(t.at(-1)).toEqual([9.15, 14]);
  });

  it("como mucho 8 tramos aunque haya muchas frases", () => {
    const muchas = Array.from({ length: 20 }, (_, i) => p(`Frase${i}.`, i * 2, i * 2 + 1.5));
    const t = tramosDeFrases(frasesDe(muchas), null)!;
    expect(t.length).toBe(8);
    expect(t.every(([a, b]) => b - a >= 0.5)).toBe(true);
  });

  it("con menos de 3 frases no hay tramos (el motor usa los suyos)", () => {
    expect(tramosDeFrases(frasesDe([p("Hola.", 0, 1), p("Adiós.", 2, 3)]), null)).toBeNull();
    expect(tramosDeFrases([], null)).toBeNull();
  });
});

describe("ganchoDeFrases", () => {
  it("es la primera frase; si tiene menos de 4 palabras, con la siguiente", () => {
    expect(ganchoDeFrases(frasesDe(PALABRAS))).toBe("Hoy te cuento algo.");
    expect(ganchoDeFrases(frasesDe([p("Hola.", 0, 1), p("Hoy", 1.2, 1.5), p("vendes", 1.6, 2), p("más.", 2.1, 2.5)]))).toBe("Hola. Hoy vendes más.");
  });

  it("no pasa de 120 caracteres y corta en una palabra con «…»", () => {
    const larga = Array.from({ length: 40 }, (_, i) => p("palabra", i, i + 0.5));
    const g = ganchoDeFrases(frasesDe(larga))!;
    expect(g.length).toBeLessThanOrEqual(120);
    expect(g.endsWith("palabra…")).toBe(true);
  });

  it("sin frases, null", () => {
    expect(ganchoDeFrases([])).toBeNull();
  });
});
