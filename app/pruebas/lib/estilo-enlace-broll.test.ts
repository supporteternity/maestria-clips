// Front fácil R9 (plan 2026-12-20): el B-roll se replica como gramática (cada cuántos segundos y qué fuentes) y los planos
// del original no se copian. El prompt lo dice así y analisis.json lo refleja aunque Claude lo mande entero a no_copiado.
import { describe, it, expect } from "vitest";
import { promptEnlace, brollEnAnalisis, type Analisis } from "@/lib/estilo-enlace";

const datos = { url: "https://www.instagram.com/reel/X/", duracion: 10, cambios: [], silencios: [], golpes: [], palabras: [], fotogramas: [], carpetaFotogramas: "/tmp/f" };

describe("promptEnlace y el B-roll", () => {
  it("pide broll en el spec y ya no manda el B-roll entero a no_copiado: solo sus planos concretos", () => {
    const p = promptEnlace(datos);
    expect(p).toMatch(/claves arriba:[^\n]*broll, [^\n]*\(sin teaser\)/);
    expect(p).not.toMatch(/no sabe hacer \(B-roll/);
    expect(p).toMatch(/ritmo y las fuentes del B-roll.*aproximado/);
    expect(p).toMatch(/planos concretos de B-roll del Reel.*no_copiado/);
  });
});

describe("brollEnAnalisis", () => {
  const vacio = (): Analisis => ({ copiado: [], aproximado: [], no_copiado: [{ que: "Planos de B-roll del original", por_que: "son de otro vídeo", tiempo_s: 3 }] });

  it("con broll en el spec y sin punto del B-roll en copiado/aproximado, añade uno a aproximado con cada_s y fuentes", () => {
    const a = brollEnAnalisis({ broll: { cada_s: 6, fuentes: ["stock", "captura"] } }, vacio());
    expect(a.aproximado).toHaveLength(1);
    expect(a.aproximado[0].que).toMatch(/B-roll cada 6 s \(stock, captura\)/);
    expect(a.aproximado[0].como).toMatch(/planos/);
    expect(a.no_copiado).toHaveLength(1); // los planos concretos siguen sin copiarse
  });

  it("no repite si Claude ya lo puso, ni añade nada sin broll en el spec", () => {
    const ya = vacio();
    ya.aproximado.push({ que: "B-roll cada 5 s", como: "con stock", tiempo_s: null });
    expect(brollEnAnalisis({ broll: { cada_s: 5, fuentes: ["stock"] } }, ya).aproximado).toHaveLength(1);
    expect(brollEnAnalisis({}, vacio()).aproximado).toHaveLength(0);
  });
});
