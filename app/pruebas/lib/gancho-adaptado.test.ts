// Gancho adaptado desde un reel de la competencia (diseño 2026-12-18 §7.2, plan T6): prompt, validación y simulación.
import { describe, it, expect } from "vitest";
import { promptGanchoAdaptado, motivoGanchoInvalido, SITIO_GANCHO_ADAPTADO } from "@/lib/competencia-contenido";
import { DESCRIPCION_TIPO } from "@/lib/ganchos";
import { pedirJsonAClaude } from "@/lib/ia";
import { baseDePrueba } from "../ayuda";

const MARCA = ["Marca: Maestria", "Tono: cercano", "Oferta: mentoría de vídeo"];
const TEXTO = "Pasé de 0 a 1000 clientes en 30 días. Te cuento cómo. Comenta GUIA.";

describe("promptGanchoAdaptado", () => {
  it("lleva la marca, el texto, el tipo conocido y la regla de no copiar cifras ni ofertas", () => {
    const p = promptGanchoAdaptado({ marca: MARCA, texto: TEXTO, tipo: "dato", idioma: "neutro" });
    expect(p).toContain("Oferta: mentoría de vídeo");
    expect(p).toContain(TEXTO);
    expect(p).toContain(DESCRIPCION_TIPO.dato);
    expect(p).toMatch(/nunca.*cifras/i);
    expect(p).toContain("español neutro");
    expect(p).not.toContain('"tipo"');
  });

  it("sin tipo, lo pide en la misma respuesta; en latino avisa de «AI»; recorta el texto largo", () => {
    const p = promptGanchoAdaptado({ marca: MARCA, texto: "a ".repeat(2000), tipo: null, idioma: "latino" });
    expect(p).toContain('"tipo"');
    expect(p).toContain("pregunta");
    expect(p).toContain("escribe «AI»");
    expect(p).toContain("…(recortado)");
  });
});

describe("motivoGanchoInvalido", () => {
  it("vale de 4 a 9 palabras sin las cifras del original", () => {
    expect(motivoGanchoInvalido("Nadie te cuenta este truco", TEXTO)).toBeNull();
    expect(motivoGanchoInvalido("Así consigues tus primeros clientes sin anuncios hoy", TEXTO)).toBeNull();
    expect(motivoGanchoInvalido("Tres palabras solo", TEXTO)).toMatch(/palabras/);
    expect(motivoGanchoInvalido("uno dos tres cuatro cinco seis siete ocho nueve diez", TEXTO)).toMatch(/palabras/);
    expect(motivoGanchoInvalido("Cómo llegué a 1000 clientes", TEXTO)).toMatch(/cifra/);
    expect(motivoGanchoInvalido("Mis 5 claves para vender más", TEXTO)).toBeNull();
  });
});

describe("simulación (MCLIPS_SIMULAR=1)", () => {
  it("da un gancho válido y un tipo de la lista, sin las cifras del texto", async () => {
    const db = baseDePrueba();
    const prompt = promptGanchoAdaptado({ marca: MARCA, texto: TEXTO, tipo: null, idioma: "neutro" });
    const j = await pedirJsonAClaude(db, { marca_id: "m", persona_id: "p" }, SITIO_GANCHO_ADAPTADO, prompt);
    expect(typeof j.gancho).toBe("string");
    expect(motivoGanchoInvalido(j.gancho as string, TEXTO)).toBeNull();
    expect(DESCRIPCION_TIPO).toHaveProperty(j.tipo as string);
  });

  it("en inglés si el prompt lo pide", async () => {
    const db = baseDePrueba();
    const j = await pedirJsonAClaude(db, { marca_id: "m", persona_id: "p" }, SITIO_GANCHO_ADAPTADO, promptGanchoAdaptado({ marca: MARCA, texto: TEXTO, tipo: "dato", idioma: "en" }));
    expect(j.gancho).toMatch(/^[A-Z][a-z]/);
    expect(j.gancho).not.toMatch(/[áéíóúñ]/);
  });
});
