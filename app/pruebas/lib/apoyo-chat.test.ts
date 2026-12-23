// Diseño 2026-12-22 chat-cambiar-apoyo: qué fotogramas ve Claude y dónde empieza el trozo.
import { describe, it, expect } from "vitest";
import { dentroDeLaToma, promptApoyo, segundosDeHojas, segundosParaAfinar, separarBusqueda, type ParaAnadir } from "@/lib/apoyo-chat";

const ANADIR: ParaAnadir = { palabras: [{ i: 0, t: 7.04, fin: 7.4, w: "ven" }], huecos: [[2.1, 6.6], [9, 14.7]], banco: "Pixabay", candidatos: null };

describe("segundosDeHojas", () => {
  it("uno por segundo en los cortos y como mucho 36 repartidos en los largos", () => {
    expect(segundosDeHojas(4)).toEqual([0, 1, 2, 3]);
    const largo = segundosDeHojas(3600);
    expect(largo).toHaveLength(36);
    expect(largo.at(-1)).toBe(3500);
  });
});

describe("dentroDeLaToma", () => {
  it("adelanta el inicio si el plano cruzaría un corte", () => {
    expect(dentroDeLaToma(10, 1.6, [8, 11], 30)).toBe(9.35);
  });
  it("sin cortes en medio no lo mueve; en una toma más corta que el plano, desde su principio", () => {
    expect(dentroDeLaToma(10, 1.6, [8, 14], 30)).toBe(10);
    expect(dentroDeLaToma(10.5, 1.6, [10, 11], 30)).toBe(10);
  });
  it("no se pasa del final del vídeo", () => {
    expect(dentroDeLaToma(29.5, 2, [], 30)).toBe(27.95);
  });
});

it("promptApoyo da el segundo de cada fotograma por filas y lo que se dice en cada plano", () => {
  const p = promptApoyo("el pueblo en vez del lago", "cambia el lago", [{ id: "b1", desde_reel: 7, hasta_reel: 8.6, dice: "ven a verlo", foto: "/f/b1.jpg" }], [
    { id: "B1", duracion: 6, delClip: true, hojas: [{ archivo: "/h/hoja_0.jpg", segundos: [0, 1, 2, 3, 4, 5] }] },
  ], ANADIR);
  expect(p).toContain("fila 1: 0, 1, 2, 3 · fila 2: 4, 5");
  expect(p).toContain('- b1 · 7–8.6 s · "ven a verlo" · /f/b1.jpg');
});

it("segundosParaAfinar: cada cuarto de segundo alrededor del trozo, sin salirse del vídeo", () => {
  expect(segundosParaAfinar(0.5, 1, 2)).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75]);
  expect(segundosParaAfinar(10, 1.6, 30)[0]).toBe(8.75);
});

describe("promptApoyo: añadir y stock (23-dic)", () => {
  const con = (n: Partial<ParaAnadir>) => promptApoyo("un coche", "pon un coche", [], [], { ...ANADIR, ...n });
  it("lleva lo que se dice y los huecos libres, y sirve sin planos", () => {
    const p = con({});
    expect(p).toContain("[7.0] ven");
    expect(p).toContain("2.1–6.6, 9–14.7");
    expect(p).toContain('"op": "anadir_apoyo"');
  });
  it("solo deja pedir stock si hay banco y aún no se ha buscado; con candidatos, enseña sus hojas", () => {
    expect(con({})).toContain('"buscar_stock"');
    const elegidos = con({ candidatos: [{ id: "pixabay:7", duracion: 9, delClip: false, hojas: [{ archivo: "/f/stock.jpg", segundos: [1, 3, 5, 7] }] }] });
    expect(elegidos).not.toContain('"buscar_stock"');
    expect(elegidos).toContain("- stock pixabay:7 (9.0 s):");
    expect(elegidos).toContain("/f/stock.jpg · fila 1: 1, 3, 5, 7");
    const sinBanco = con({ banco: null });
    expect(sinBanco).not.toContain('"buscar_stock"');
    expect(sinBanco).toContain("Conecta Pixabay (gratis) en Ajustes → Conexiones");
  });
});

it("separarBusqueda: como mucho 2 búsquedas cortas de texto, fuera de la respuesta", () => {
  const r = separarBusqueda({ respuesta: "x", buscar_stock: ["city  night", 7, "", "city night", "a".repeat(200), "otra"] });
  expect(r.resto).toEqual({ respuesta: "x" });
  expect(r.consultas).toEqual(["city night", "a".repeat(80)]);
  expect(separarBusqueda({ buscar_stock: "city" }).consultas).toEqual([]);
});
