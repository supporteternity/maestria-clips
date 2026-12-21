// P8 (reglas 29 y 30): textos est8.* en los dos idiomas y lo que enseñan Estilos (borrar, transcribir, <Pantalla>) y Ajustes (créditos).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TEXTOS, traducir, type ClaveTexto } from "@/i18n/textos";

const fuente = (n: string) => fs.readFileSync(path.resolve(__dirname, "../../src/componentes", n), "utf8");
const CLAVES = [
  "est8.borrar",
  "est8.borrar_pregunta",
  "est8.borrar_si",
  "est8.borrar_no",
  "est8.borrando",
  "est8.borrado",
  "est8.transcribir",
  "est8.transcribiendo",
  "est8.transcrita",
  "est8.transcribir_fallida",
  "est8.ya_transcrita",
  "est8.sin_muestra",
  "est8.creditos_titulo",
  "est8.creditos_linea",
  "est8.creditos_linea_tope_cero",
  "est8.creditos_sin_tope",
  "est8.creditos_aviso",
];

describe("textos de P8", () => {
  it("todas las claves est8.* están en es y en", () => {
    for (const c of CLAVES) {
      expect(TEXTOS.es[c as ClaveTexto], `es.${c}`).toBeTruthy();
      expect(TEXTOS.en[c as ClaveTexto], `en.${c}`).toBeTruthy();
    }
  });

  it("las líneas de créditos dicen lo que pide la regla 30", () => {
    expect(traducir("es", "est8.creditos_linea" as ClaveTexto, { n: 37, tope: 45, p: 82 })).toBe("Créditos de este mes: 37 de 45 (82 %)");
    expect(traducir("es", "est8.creditos_sin_tope" as ClaveTexto, { n: 12 })).toBe("12 créditos este mes (sin tope)");
    expect(traducir("es", "est8.ya_transcrita" as ClaveTexto)).toBe("Este estilo ya tiene su transcripción: pulsa Validar.");
  });
});

describe("pantallas de P8", () => {
  it("Estilos usa <Pantalla>, borra con DELETE y transcribe con su ruta (en la ficha, front fácil)", () => {
    expect(fuente("EEstilos.tsx")).toMatch(/<Pantalla titulo="e\.est_titulo"/);
    const s = fuente("EDetalleEstilo.tsx");
    expect(s).toMatch(/metodo: "DELETE"/);
    expect(s).toMatch(/\/transcribir`/);
    expect(s).toMatch(/estilo_completo/);
  });

  it("N11: «Cancelar» de borrar un estilo sale neutro, no rojo como el aviso que lo envuelve", () => {
    const s = fuente("EDetalleEstilo.tsx");
    const boton = s.match(/<button[^>]*onClick=\{\(\) => setConfirmar\(false\)\}[^>]*>\s*\{t\("est8\.borrar_no"\)\}/);
    expect(boton, "botón Cancelar").not.toBeNull();
    expect(boton![0]).toMatch(/className="btn btn-borde text-\[var\(--texto\)\][^"]*"/);
  });
});

describe("F4: Versiones y Estilos con las piezas de la maqueta v1", () => {
  it("las claves f4.* están en español y en inglés, y el inglés no repite el español", () => {
    const claves = Object.keys(TEXTOS.es).filter((k) => k.startsWith("f4.")) as ClaveTexto[];
    expect(claves.length).toBeGreaterThanOrEqual(4);
    for (const k of claves) {
      expect(traducir("en", k), k).toBeTruthy();
      expect(traducir("en", k), k).not.toBe(traducir("es", k));
    }
  });

  it("Estilos: sin resumen a la izquierda (front fácil: galería y ficha) y la carga es un esqueleto con texto visible", () => {
    const s = fuente("EEstilos.tsx");
    expect(s).not.toMatch(/<aside/);
    expect(s).toMatch(/className="esqueleto/);
    // C5: el texto de carga ya es visible (antes solo para lectores), dentro del role="status".
    expect(s).toMatch(/<p className="sub">\{t\("v2\.c5\.cargando"\)\}<\/p>/);
    // S2: el vacío usa el componente común (Estados.tsx · Vacio), en tarjeta de vidrio.
    expect(s).toMatch(/<Vacio className="vidrio tarjeta"/);
  });

  it("Versiones: rejilla de fichas 9:16 (la .versiones5 de la maqueta v2), sin h1 propio y con las mismas peticiones", () => {
    const s = fuente("BVersiones.tsx");
    // F4: las fichas viven en VClip.tsx (VVersiones) y su marco 9:16 en globals.css (.v2-marco, .v2-versiones5).
    const css = fs.readFileSync(path.resolve(__dirname, "../../src/app/globals.css"), "utf8");
    expect(fuente("VClip.tsx")).toMatch(/className="v2-versiones5"/);
    expect(css).toMatch(/\.v2-marco \{[^}]*aspect-ratio: 9 \/ 16/);
    expect(css).toMatch(/\.v2-versiones5 \{[^}]*repeat\(5, minmax\(0, 1fr\)\)/);
    expect(s).toMatch(/<VVersiones /);
    for (const n of ["BVersiones.tsx", "VClip.tsx", "VGaleria.tsx", "VTarjetaVideo.tsx"]) expect(fuente(n), n).not.toMatch(/<h1/);
    expect(s).toMatch(/\/versiones`, \{ metodo: "POST"/);
    expect(s).toMatch(/\/editar`, \{ metodo: "POST"/);
    for (const n of ["EEstilos.tsx", "EAnadirEstilo.tsx", "PDescripciones.tsx"]) expect(fuente(n), n).not.toMatch(/<h1/);
  });
});
