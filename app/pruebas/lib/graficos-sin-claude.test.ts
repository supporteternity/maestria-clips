// Diseño 2026-12-18 graficos-sin-claude §1: si Claude no da ningún gráfico, Maestria los saca por reglas de la
// transcripción (determinista, solo los tipos del estilo, nunca objeto3d, con los límites de limpiarGraficosClip).
// Claude va con un ejecutor falso: nunca de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { fijarEjecutorIA } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { graficosPorReglas, limpiarGraficosClip, planificarGraficos, TIPOS_GRAFICO } from "@/lib/graficos";

interface Palabra {
  texto: string;
  inicio: number;
  fin: number;
}

/** Palabras de un texto, una cada `paso` segundos desde `desde`. */
function frase(texto: string, desde = 0, paso = 0.4): Palabra[] {
  return texto.split(/\s+/).filter(Boolean).map((t, i) => ({ texto: t, inicio: +(desde + i * paso).toFixed(2), fin: +(desde + i * paso + 0.35).toFixed(2) }));
}

/** Un clip de `dur` s con relleno y la frase dicha en el segundo `en`. */
function clip(texto: string, en = 5, dur = 30): Palabra[] {
  // El relleno acaba en punto: la frase dicha empieza una oración nueva.
  const relleno = (a: number, b: number) => frase(Array.from({ length: Math.max(0, Math.floor((b - a) / 0.4)) }, () => "bla").join(" ") + ".", a);
  const dicha = frase(texto, en);
  const fin = dicha.length ? dicha[dicha.length - 1].fin + 0.1 : en;
  return [...relleno(0, en), ...dicha, ...relleno(fin, dur)];
}

const TODOS = ["nota", "dato", "lista", "golpe", "icono", "versus"];
const solo = (tipo: string, texto: string, extra?: string) => graficosPorReglas(clip(texto), [tipo], 6, 2, 30, extra);

describe("graficosPorReglas: cada regla", () => {
  it("dato: un número con su unidad; las palabras de después son la etiqueta", () => {
    expect(solo("dato", "Mis ventas subieron un 35% en un mes.")).toEqual([{ tipo: "dato", t: 6.6, dur: 2.5, valor: 35, sufijo: "%", etiqueta: "En un mes" }]);
    expect(solo("dato", "Gané 3 mil euros en dos semanas.")).toEqual([expect.objectContaining({ valor: 3000, sufijo: "€", etiqueta: "En dos semanas" })]);
    expect(solo("dato", "Ahora tengo 120 clientes nuevos.")).toEqual([expect.objectContaining({ valor: 120, etiqueta: "Clientes nuevos" })]);
    expect(solo("dato", "Ahora tengo 120 clientes nuevos.")[0]).not.toHaveProperty("sufijo");
    expect(solo("dato", "Ya facturo 2 millones al año.")).toEqual([expect.objectContaining({ valor: 2_000_000, etiqueta: "Al año" })]);
    expect(solo("dato", "Cuesta $50 al mes.")).toEqual([expect.objectContaining({ valor: 50, sufijo: "$", etiqueta: "Al mes" })]);
    // Sin palabras después, la etiqueta son las de antes.
    expect(solo("dato", "Mis seguidores ya son 4.500.")).toEqual([expect.objectContaining({ valor: 4500, etiqueta: "Mis seguidores ya son" })]);
  });

  it("dato: un año suelto no es un dato", () => {
    expect(solo("dato", "Empecé en 2024 sin nada.")).toEqual([]);
  });

  it("versus: «no … sino …», «antes … ahora …», «X vs Y» y «X o Y»", () => {
    expect(solo("versus", "No es talento sino práctica.")).toEqual([{ tipo: "versus", t: 5, dur: 3, malo: "Talento", bueno: "Práctica" }]);
    expect(solo("versus", "Antes grababa tres horas. Ahora grabo veinte minutos.")).toEqual([expect.objectContaining({ malo: "Grababa tres horas", bueno: "Grabo veinte minutos" })]);
    expect(solo("versus", "Reels vs carruseles.")).toEqual([expect.objectContaining({ malo: "Reels", bueno: "Carruseles" })]);
    expect(solo("versus", "¿Grabar o editar?")).toEqual([expect.objectContaining({ malo: "Grabar", bueno: "Editar" })]);
    // «antes de» y «dos o tres» no son una contraposición.
    expect(solo("versus", "Antes de grabar piensa. Ahora sí.")).toEqual([]);
    expect(solo("versus", "Haz dos o tres vídeos.")).toEqual([]);
  });

  // Diseño 2026-12-19 versus-por-reglas: el «no» que abre cláusula, sin palabra común al empezar ni colgada al final.
  it("versus «no … sino …» con la transcripción real y lados sin palabras colgadas", () => {
    expect(solo("versus", "No haría dropshipping o e-commerce, no porque eso no funcione, sino porque el riesgo de mi dinero metido ahí es demasiado alto.")).toEqual([
      expect.objectContaining({ malo: "Eso no funcione", bueno: "El riesgo de mi dinero" }),
    ]);
    expect(solo("versus", "No es por el dinero sino por la libertad de hacer lo que quiero.")).toEqual([expect.objectContaining({ malo: "El dinero", bueno: "La libertad de hacer" })]);
    expect(solo("versus", "Eso no es talento sino práctica.")).toEqual([expect.objectContaining({ malo: "Talento", bueno: "Práctica" })]);
  });

  it("lista: «primero, segundo…», «uno, dos, tres» y «1., 2., 3.»", () => {
    expect(solo("lista", "Tres pasos: primero grabas, segundo editas, tercero publicas.")).toEqual([
      { tipo: "lista", t: 5.8, dur: 4.1, titulo: "Tres pasos", items: ["Grabas", "Editas", "Publicas"] },
    ]);
    expect(solo("lista", "Uno, la luz. Dos, el sonido.")).toEqual([expect.objectContaining({ items: ["La luz", "El sonido"] })]);
    expect(solo("lista", "1. Graba 2. Edita 3. Publica")).toEqual([expect.objectContaining({ items: ["Graba", "Edita", "Publica"] })]);
    // Contar sin nada entre medias no es una lista.
    expect(solo("lista", "Uno, dos, tres.")).toEqual([]);
  });

  it("golpe: la palabra del cierre o una palabra fuerte", () => {
    expect(solo("golpe", "Comenta guía y te lo mando.", "GUIA")).toEqual([{ tipo: "golpe", t: 5.4, dur: 1.6, palabra: "GUIA" }]);
    expect(solo("golpe", "Esto es gratis para ti.")).toEqual([expect.objectContaining({ palabra: "GRATIS" })]);
    expect(solo("golpe", "El secreto está aquí.")).toEqual([expect.objectContaining({ palabra: "SECRETO" })]);
  });

  it("icono y nota: solo si el estilo los admite, con un texto corto", () => {
    expect(solo("icono", "Esto es gratis para ti.")).toEqual([{ tipo: "icono", t: 5.8, dur: 2, emoji: "🎁", texto: "Gratis" }]);
    expect(solo("nota", "El mayor error es no publicar.")).toEqual([{ tipo: "nota", t: 5.8, dur: 3, texto: "El mayor error es no publicar.", resalta: "error" }]);
    expect(solo("golpe", "Hoy hablamos de vídeos.")).toEqual([]);
  });
});

describe("graficosPorReglas: ritmo, tipos y límites", () => {
  const largo = frase(
    "Mi truco es gratis. Gané 300 euros en un día. No es suerte sino método. Antes dudaba mucho. Ahora publico diario. Es un error fatal. El secreto es constancia. Tengo 50 clientes. Nunca pares nunca. Gratis otra vez gratis. Otro error más grande. Último secreto aquí ya. Fin del vídeo bla bla bla bla bla bla.",
    0,
    0.5,
  );
  const duracion = largo[largo.length - 1].fin;

  it("separación de cada_s, después de desde, nada en los 5 últimos y como mucho el objetivo", () => {
    const r = graficosPorReglas(largo, TODOS, 5, 3, duracion);
    const objetivo = Math.max(1, Math.floor((duracion - 3 - 5) / 5));
    expect(r.length).toBeGreaterThan(1);
    expect(r.length).toBeLessThanOrEqual(objetivo);
    expect(r[0].t).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < r.length; i++) expect(r[i].t - r[i - 1].t).toBeGreaterThanOrEqual(5);
    for (const g of r) expect(g.t).toBeLessThanOrEqual(duracion - 5);
    // No repite el mismo tipo seguido si puede elegir otro.
    for (let i = 1; i < r.length; i++) expect(r[i].tipo).not.toBe(r[i - 1].tipo);
  });

  it("solo los tipos del estilo y nunca objeto3d", () => {
    expect(new Set(graficosPorReglas(largo, ["dato"], 4, 1, duracion).map((g) => g.tipo))).toEqual(new Set(["dato"]));
    expect(graficosPorReglas(largo, ["objeto3d"], 4, 1, duracion)).toEqual([]);
    expect(graficosPorReglas(largo, [...TIPOS_GRAFICO], 4, 1, duracion).some((g) => g.tipo === "objeto3d")).toBe(false);
  });

  it("lo que devuelven pasa limpiarGraficosClip sin errores ni cambios", () => {
    const r = graficosPorReglas(largo, TODOS, 4, 1, duracion);
    expect(new Set(r.map((g) => g.tipo)).size).toBeGreaterThanOrEqual(3);
    const l = limpiarGraficosClip(r, TODOS, duracion);
    expect(l.errores).toEqual([]);
    expect(l.lista).toEqual(r);
    // Y uno de cada tipo.
    const ejemplos: [string, string][] = [["dato", "Gané 3 mil euros en dos semanas."], ["versus", "No es talento sino práctica."], ["lista", "Tres pasos: primero grabas, segundo editas, tercero publicas."], ["golpe", "Esto es gratis."], ["icono", "Esto es gratis."], ["nota", "El mayor error es no publicar."]];
    for (const [tipo, texto] of ejemplos) {
      const uno = solo(tipo, texto);
      expect(uno, tipo).toHaveLength(1);
      expect(limpiarGraficosClip(uno, [tipo], 30)).toEqual({ lista: uno, errores: [] });
    }
  });

  it("textos largos se cortan por palabras a los límites del motor", () => {
    const r = graficosPorReglas(clip("No es aprender muchísimas técnicas complicadísimas sino practicar constantemente cada día.", 5, 30), ["versus"], 6, 2, 30);
    expect(r).toHaveLength(1);
    expect(String(r[0].malo).length).toBeLessThanOrEqual(24);
    expect(String(r[0].bueno).length).toBeLessThanOrEqual(24);
    expect(limpiarGraficosClip(r, ["versus"], 30).errores).toEqual([]);
  });

  it("determinista: las mismas palabras dan los mismos gráficos", () => {
    expect(graficosPorReglas(largo, TODOS, 4, 1, duracion)).toEqual(graficosPorReglas(largo, TODOS, 4, 1, duracion));
  });

  it("sin nada que subrayar, lista vacía", () => {
    expect(graficosPorReglas(clip("Hola a todos qué tal estáis hoy."), TODOS, 6, 2, 30)).toEqual([]);
  });
});

describe("planificarGraficos con Claude fallando o bien", () => {
  let db: Database.Database;
  let datos: string;
  let respuesta: string;
  let llamadas: number;
  const ids = { marca_id: "M", persona_id: "P" };
  const T = "2026-12-01T00:00:00.000Z";

  beforeEach(() => {
    ({ db, datos } = prepararApp());
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'Maestria', ?, ?)").run(T, T);
    llamadas = 0;
    respuesta = "esto no es JSON";
    const falso: Ejecutor = async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      llamadas++;
      return { codigo: 0, salida: respuesta, stdout: respuesta };
    };
    fijarEjecutorIA(falso);
  });
  afterEach(() => fijarEjecutorIA(null));

  function preparar(texto: string): { spec: string; tr: string } {
    const spec = path.join(datos, "spec.json");
    const tr = path.join(datos, "transcripcion.json");
    fs.writeFileSync(spec, JSON.stringify({ graficos: { cada_s: 5, tipos: ["dato", "versus", "golpe"] }, cta: { keyword: "GUIA" } }));
    fs.writeFileSync(tr, JSON.stringify({ palabras: clip(texto, 4, 30) }));
    return { spec, tr };
  }
  const leer = (ruta: string) => JSON.parse(fs.readFileSync(ruta, "utf8")) as Record<string, unknown>;

  it("Claude no da nada que valga: el spec queda con los gráficos de las reglas y un aviso suave", async () => {
    const { spec, tr } = preparar("Gané 300 euros en un día. Y lo repetí muchas muchas muchas veces seguidas. No es suerte sino método.");
    const r = await planificarGraficos(db, ids, spec, tr);
    expect(llamadas).toBe(2);
    expect(r).toEqual({ aviso: "Los gráficos de este clip los puso Maestria sin Claude.", entradas: {} });
    const g = leer(spec).graficos_clip as Record<string, unknown>[];
    expect(g.map((x) => x.tipo)).toEqual(["dato", "versus"]);
    expect(limpiarGraficosClip(g, ["dato", "versus", "golpe"], 30).errores).toEqual([]);
  });

  it("las reglas tampoco encuentran nada: como hoy, sin gráficos y con el aviso", async () => {
    const { spec, tr } = preparar("Hola a todos qué tal estáis hoy.");
    const r = await planificarGraficos(db, ids, spec, tr);
    expect(r).toEqual({ aviso: "No se pudieron elegir los gráficos de este clip: el reel sale sin ellos.", entradas: {} });
    expect(leer(spec)).not.toHaveProperty("graficos_clip");
  });

  it("con Claude bien, no cambia nada: sus gráficos y sin aviso", async () => {
    respuesta = JSON.stringify({ graficos: [{ tipo: "golpe", t: 8, dur: 1.5, palabra: "YA" }] });
    const { spec, tr } = preparar("Gané 300 euros en un día. Y lo repetí muchas muchas muchas veces seguidas. No es suerte sino método.");
    const r = await planificarGraficos(db, ids, spec, tr);
    expect(r).toEqual({ aviso: null, entradas: {} });
    expect(leer(spec).graficos_clip).toEqual([{ tipo: "golpe", t: 8, dur: 1.5, palabra: "YA" }]);
  });
});
