// Tanda 3 §16 · «Sacar todo el jugo» (diseño 2026-12-16 §7): validadores puros, sin Claude.
import { describe, it, expect } from "vitest";
import { validarTextos, validarGuiones, validarCarrusel, bloquesSlide, leerPartes } from "@/lib/jugo";

const IG = { gancho: "Nadie te cuenta esto nunca", texto: "Texto para Instagram.\n\n#a #b #c #d #e" };

describe("jugo · validadores", () => {
  it("textos: uno por red pedida, con las reglas de cada red", () => {
    const ok = validarTextos({ textos: { instagram: IG, youtube: { titulo: "Título", texto: "Desc" }, tiktok: { texto: "Tik" } } }, ["instagram", "tiktok", "youtube"]);
    expect("textos" in ok && ok.textos.map((t) => [t.red, t.titulo])).toEqual([["instagram", IG.gancho], ["tiktok", null], ["youtube", "Título"]]);
    expect(validarTextos({ textos: { instagram: IG } }, ["instagram", "tiktok"])).toEqual({ motivo: "falta el texto de tiktok" });
    expect(validarTextos({ textos: { instagram: { ...IG, texto: "sin hashtags" } } }, ["instagram"])).toMatchObject({ motivo: expect.stringContaining("5 hashtags") });
    expect(validarTextos({ textos: { youtube: { titulo: "x".repeat(101), texto: "d" } } }, ["youtube"])).toMatchObject({ motivo: expect.stringContaining("título") });
    expect(validarTextos({ textos: { youtube: { texto: "d" } } }, ["youtube"])).toEqual({ motivo: "falta el título de youtube" });
    expect(validarTextos({}, ["instagram"])).toEqual({ motivo: "falta «textos»" });
  });

  it("guiones: 3, distintos y no vacíos", () => {
    const tres = [{ angulo: "a", texto: "uno" }, { angulo: "b", texto: "dos" }, { angulo: "c", texto: "tres" }];
    expect(validarGuiones({ guiones: tres })).toEqual({ guiones: tres });
    expect(validarGuiones({ guiones: tres.slice(0, 2) })).toEqual({ motivo: "hacen falta 3 guiones" });
    expect(validarGuiones({ guiones: [...tres.slice(0, 2), { angulo: "c", texto: "¡Uno!" }] })).toEqual({ motivo: "dos guiones son iguales" });
    expect(validarGuiones({ guiones: [...tres.slice(0, 2), { angulo: "c", texto: " " }] })).toMatchObject({ motivo: expect.stringContaining("vacío") });
  });

  it("carrusel: de 5 a 10 «SLIDE n» y la palabra del cierre en el último", () => {
    const guion = (n: number, ultimo = "Comenta GUIA") => Array.from({ length: n }, (_, i) => `SLIDE ${i + 1}\n${i === n - 1 ? ultimo : `Texto ${i + 1}`}`).join("\n\n");
    expect(bloquesSlide(guion(6))).toHaveLength(6);
    expect(validarCarrusel({ titulo: "T", guion: guion(6) }, "GUIA")).toEqual({ titulo: "T", guion: guion(6) });
    expect(validarCarrusel({ titulo: "T", guion: guion(4) }, null)).toEqual({ motivo: "4 bloques SLIDE (de 5 a 10)" });
    expect(validarCarrusel({ titulo: "T", guion: guion(11) }, null)).toEqual({ motivo: "11 bloques SLIDE (de 5 a 10)" });
    expect(validarCarrusel({ titulo: "T", guion: guion(6, "Comenta GUIAS") }, "GUIA")).toMatchObject({ motivo: expect.stringContaining("GUIA") });
    expect(validarCarrusel({ titulo: "", guion: guion(6) }, null)).toMatchObject({ motivo: expect.stringContaining("título") });
  });

  it("partes: por defecto las 3; una lista vacía o desconocida no vale", () => {
    expect(leerPartes(undefined)).toEqual(["textos", "guiones", "carrusel"]);
    expect(leerPartes(["carrusel", "textos"])).toEqual(["textos", "carrusel"]);
    expect(() => leerPartes([])).toThrow();
    expect(() => leerPartes(["videos"])).toThrow();
  });
});
