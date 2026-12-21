// N10 · Biblioteca y descripciones: la biblioteca se recarga sola al crear una estructura o un guion en Vídeos
// (evento propio del navegador), sin escribir un ref durante el render; descripciones en inglés y «1 versión».
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { EVENTO_BIBLIOTECA, escucharBiblioteca, conLectura, type EstadoBiblioteca } from "@/componentes/PBiblioteca";
import { claveDescHecho } from "@/componentes/PDescripciones";
import { TEXTOS, traducir } from "@/i18n/textos";

const fuente = (n: string) => fs.readFileSync(path.resolve(__dirname, "../../src/componentes", n), "utf8");

describe("la biblioteca se recarga sola (evento mclips:biblioteca)", () => {
  it("el evento se llama mclips:biblioteca", () => {
    expect(EVENTO_BIBLIOTECA).toBe("mclips:biblioteca");
  });

  it("escucharBiblioteca avisa con cada evento y deja de avisar al quitarla", () => {
    const objetivo = new EventTarget();
    const alCambiar = vi.fn();
    const quitar = escucharBiblioteca(objetivo, alCambiar);
    objetivo.dispatchEvent(new Event(EVENTO_BIBLIOTECA));
    objetivo.dispatchEvent(new Event("otro"));
    expect(alCambiar).toHaveBeenCalledTimes(1);
    quitar();
    objetivo.dispatchEvent(new Event(EVENTO_BIBLIOTECA));
    expect(alCambiar).toHaveBeenCalledTimes(1);
  });

  it("Guiones emite el evento cuando hay un guion nuevo (escrito o rehecho)", () => {
    expect(fuente("GGuiones.tsx")).toMatch(/window\.dispatchEvent\(new Event\(EVENTO_BIBLIOTECA\)\)/);
  });

  it("PBiblioteca escucha el evento", () => {
    expect(fuente("PBiblioteca.tsx")).toMatch(/escucharBiblioteca\(window, /);
  });
});

describe("PBiblioteca sin ref escrito durante el render (eslint react-hooks)", () => {
  it("no usa useRef ni escribe .current", () => {
    const s = fuente("PBiblioteca.tsx");
    expect(s).not.toMatch(/useRef/);
    expect(s).not.toMatch(/\.current\s*=/);
  });

  const E = { id: "e1", video_competencia_id: null, nombre: "E", pasos: [], creado_en: "2026-12-01T00:00:00Z" };
  const G = { id: "g1", estructura_id: "e1", tema: "t", texto: "x", version: 1, creado_en: "2026-12-01T00:00:00Z" };

  it("conLectura guarda cada lista leída y su fallo por separado", () => {
    let s: EstadoBiblioteca = { fallos: {} };
    s = conLectura(s, "estructuras", { lista: [E] });
    expect(s.estructuras).toEqual([E]);
    expect(s.guiones).toBeUndefined();
    s = conLectura(s, "guiones", { fallo: "red" });
    expect(s.fallos).toEqual({ guiones: "red" });
    s = conLectura(s, "guiones", { lista: [G] });
    expect(s).toEqual({ estructuras: [E], guiones: [G], fallos: {} });
  });

  it("al volver a leer con fallo se conserva lo último leído (no se cierra lo abierto)", () => {
    const s = conLectura({ estructuras: [E], guiones: [G], fallos: {} }, "estructuras", { fallo: "sin_sesion" });
    expect(s.estructuras).toEqual([E]);
    expect(s.fallos.estructuras).toBe("sin_sesion");
  });
});

describe("descripciones: inglés de p.desc_* y «1 versión»", () => {
  it("las claves p.desc_* en inglés no repiten el español (salvo «Hashtags») ni llevan letras del español", () => {
    const claves = Object.keys(TEXTOS.es).filter((k) => k.startsWith("p.desc_")) as (keyof typeof TEXTOS.es)[];
    expect(claves.length).toBeGreaterThan(5);
    for (const k of claves) {
      const en = TEXTOS.en[k];
      if (k !== "p.desc_hashtags") expect(en, k).not.toBe(TEXTOS.es[k]);
      expect(en, k).not.toMatch(/[áéíóúñ¿¡]|versiones|guardad|descripci/i);
    }
  });

  it("con 1 versión se dice «1 versión» / «1 version»; con más, en plural", () => {
    expect(traducir("es", claveDescHecho(1), { n: 1 })).toBe("Descripciones guardadas en 1 versión.");
    expect(traducir("en", claveDescHecho(1), { n: 1 })).toBe("Descriptions saved in 1 version.");
    expect(traducir("es", claveDescHecho(3), { n: 3 })).toBe("Descripciones guardadas en 3 versiones.");
    expect(traducir("en", claveDescHecho(3), { n: 3 })).toBe("Descriptions saved in 3 versions.");
  });

  it("PDescripciones pinta el aviso con claveDescHecho", () => {
    expect(fuente("PDescripciones.tsx")).toMatch(/t\(claveDescHecho\(hechas\.lista\.length\)/);
  });
});
