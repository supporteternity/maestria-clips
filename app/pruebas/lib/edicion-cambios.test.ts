// Plan Versiones v2 F5 (carril D), diseño 2026-12-13 versiones-chat §4 y §5: la lista cerrada de cambios que devuelve
// Claude (o manda la pantalla sin Claude) y cómo se aplica: todo o nada, sin mutar la entrada.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { aplicarCambios, leerRespuestaChat, teaserHtml, type ContextoCambios, type EstadoEdicion } from "@/lib/edicion-cambios";

const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));

function congelar<T>(o: T): T {
  if (o && typeof o === "object") {
    Object.values(o).forEach(congelar);
    Object.freeze(o);
  }
  return o;
}

function base(): EstadoEdicion {
  const spec = JSON.parse(JSON.stringify(DE_SERIE));
  spec.cta.keyword = "GRATIS";
  spec.teaser = { html: "Comenta <b>GRATIS</b> ↓", from: 4.5 };
  return { spec, cortes: [], recorte: { inicio_s: 30, fin_s: 52 }, velocidad: 1.08 };
}

// Reel de 20 s: tramos [0,10] y [12,22] del clip a velocidad 1.
const CTX: ContextoCambios = {
  segments: { speed: 1, segments: [[0, 10], [12, 22]] },
  palabras: [
    { i: 0, t: 0.5, fin: 0.9, w: "Hola" },
    { i: 1, t: 1, fin: 1.3, w: "100" },
    { i: 2, t: 1.4, fin: 1.9, w: "dólares." },
    { i: 3, t: 2, fin: 2.4, w: "Último" },
  ],
  recorte_original: { inicio_s: 30, fin_s: 52 },
  duracion_bruto_s: 120,
  duracion_reel_s: 20,
};

const aplicar = (cambios: unknown[], b: EstadoEdicion = base(), ctx: ContextoCambios = CTX) => aplicarCambios(b, cambios, ctx);
function bien(cambios: unknown[], b?: EstadoEdicion, ctx?: ContextoCambios) {
  const r = aplicar(cambios, b, ctx);
  if (!r.ok) throw new Error(JSON.stringify(r.errores));
  return r;
}
function mal(cambios: unknown[], b?: EstadoEdicion, ctx?: ContextoCambios) {
  const r = aplicar(cambios, b, ctx);
  if (r.ok) throw new Error("se esperaba un error");
  return r.errores;
}

describe("leerRespuestaChat", () => {
  const EJEMPLO = {
    respuesta: "Hecho. He quitado 0,6 s en el segundo 12 y he resaltado los números.",
    cambios: [
      { op: "quitar_tramo", desde_s: 11.8, hasta_s: 12.4 },
      { op: "anadir", clave: "captions.highlight", valores: ["100", "dólares"] },
      { op: "poner", clave: "cta.keyword", valor: "GRATIS" },
    ],
    no_se_puede: [{ que: "Subtítulos en amarillo", por_que: "El motor solo usa el color de la marca", alternativa: "Resaltar más palabras en verde" }],
  };

  it("el ejemplo del diseño vale (como objeto y como texto JSON)", () => {
    const r = leerRespuestaChat(EJEMPLO);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(r.respuesta.cambios).toHaveLength(3);
    expect(leerRespuestaChat(JSON.stringify(EJEMPLO)).ok).toBe(true);
  });
  it("sin cambios ni no_se_puede (listas vacías) vale", () => {
    expect(leerRespuestaChat({ respuesta: "Vale.", cambios: [], no_se_puede: [] }).ok).toBe(true);
  });
  it("no es un objeto o no es JSON → error en palabras", () => {
    for (const x of [null, [], "no es json", 3]) {
      const r = leerRespuestaChat(x);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errores.length).toBeGreaterThan(0);
    }
  });
  it("respuesta vacía o de más de 600 caracteres → error", () => {
    const r = leerRespuestaChat({ ...EJEMPLO, respuesta: "x".repeat(601) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(" ")).toMatch(/respuesta/);
    expect(leerRespuestaChat({ ...EJEMPLO, respuesta: "" }).ok).toBe(false);
  });
  it("faltan las listas o no son listas → error", () => {
    expect(leerRespuestaChat({ respuesta: "x", no_se_puede: [] }).ok).toBe(false);
    expect(leerRespuestaChat({ respuesta: "x", cambios: {}, no_se_puede: [] }).ok).toBe(false);
    expect(leerRespuestaChat({ respuesta: "x", cambios: [] }).ok).toBe(false);
  });
  it("una operación que no existe o con campos de otro tipo → error que la nombra", () => {
    const r = leerRespuestaChat({ ...EJEMPLO, cambios: [{ op: "borrar_todo" }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(" ")).toMatch(/borrar_todo/);
    expect(leerRespuestaChat({ ...EJEMPLO, cambios: [{ op: "quitar_tramo", desde_s: "11", hasta_s: 12 }] }).ok).toBe(false);
    expect(leerRespuestaChat({ ...EJEMPLO, cambios: [{ op: "anadir", clave: "captions.green", valores: "100" }] }).ok).toBe(false);
  });
  it("no_se_puede sin por_que → error", () => {
    expect(leerRespuestaChat({ ...EJEMPLO, no_se_puede: [{ que: "Música" }] }).ok).toBe(false);
  });
  it("claves de más arriba → error (no se inventan claves)", () => {
    const r = leerRespuestaChat({ ...EJEMPLO, html: "<script>" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.join(" ")).toMatch(/html/);
  });
  it("más de 20 cambios → error", () => {
    expect(leerRespuestaChat({ ...EJEMPLO, cambios: Array.from({ length: 21 }, () => ({ op: "recuperar_tramo", id: "c1" })) }).ok).toBe(false);
  });
});

describe("aplicarCambios: poner", () => {
  it("cta.keyword: se guarda sin espacios y el aviso (teaser) cambia la palabra", () => {
    const r = bien([{ op: "poner", clave: "cta.keyword", valor: "  REGALO " }]);
    expect(r.resultado.spec.cta).toMatchObject({ keyword: "REGALO" });
    expect(r.resultado.spec.teaser).toEqual({ html: "Comenta <b>REGALO</b> ↓", from: 4.5 });
    expect(r.cambiado).toBe(true);
  });
  it("cta.keyword: mismas reglas que ponerPalabra (una línea, 1–30)", () => {
    expect(mal([{ op: "poner", clave: "cta.keyword", valor: "x".repeat(31) }])[0]).toMatchObject({ indice: 0 });
    mal([{ op: "poner", clave: "cta.keyword", valor: "DOS\nLINEAS" }]);
    mal([{ op: "poner", clave: "cta.keyword", valor: "   " }]);
    mal([{ op: "poner", clave: "cta.keyword", valor: 7 }]);
  });
  it("cta.label y cta.dm_text: texto plano de hasta 60", () => {
    expect(bien([{ op: "poner", clave: "cta.label", valor: "Escribe:" }]).resultado.spec.cta).toMatchObject({ label: "Escribe:" });
    expect(bien([{ op: "poner", clave: "cta.dm_text", valor: "y te lo paso" }]).resultado.spec.cta).toMatchObject({ dm_text: "y te lo paso" });
    mal([{ op: "poner", clave: "cta.label", valor: "x".repeat(61) }]);
    mal([{ op: "poner", clave: "cta.dm_text", valor: "uno\ndos" }]);
  });
  it("cta.desde_el_final: 1–15", () => {
    expect(bien([{ op: "poner", clave: "cta.desde_el_final", valor: 3 }]).resultado.spec.cta).toMatchObject({ desde_el_final: 3 });
    mal([{ op: "poner", clave: "cta.desde_el_final", valor: 0.5 }]);
    mal([{ op: "poner", clave: "cta.desde_el_final", valor: 16 }]);
  });
  it("captions.max_words: entero 1–6", () => {
    expect(bien([{ op: "poner", clave: "captions.max_words", valor: 4 }]).resultado.spec.captions).toMatchObject({ max_words: 4 });
    mal([{ op: "poner", clave: "captions.max_words", valor: 2.5 }]);
    mal([{ op: "poner", clave: "captions.max_words", valor: 7 }]);
    mal([{ op: "poner", clave: "captions.max_words", valor: 0 }]);
  });
  it("velocidad: 1,0–1,25, va fuera del spec", () => {
    const r = bien([{ op: "poner", clave: "velocidad", valor: 1.15 }]);
    expect(r.resultado.velocidad).toBe(1.15);
    expect(r.resultado.spec).not.toHaveProperty("velocidad");
    mal([{ op: "poner", clave: "velocidad", valor: 1.3 }]);
    mal([{ op: "poner", clave: "velocidad", valor: 0.9 }]);
  });
});

describe("aplicarCambios: teaser.texto (la app arma el HTML)", () => {
  it("escapa el texto y pone en <b> la palabra del cierre, conservando from", () => {
    const r = bien([{ op: "poner", clave: "teaser.texto", valor: "Comenta gratis <ya> & te lo mando" }]);
    expect(r.resultado.spec.teaser).toEqual({ html: "Comenta <b>gratis</b> &lt;ya&gt; &amp; te lo mando", from: 4.5 });
  });
  it("sin teaser antes, from = 0", () => {
    const b = base();
    delete b.spec.teaser;
    expect(bien([{ op: "poner", clave: "teaser.texto", valor: "Mira esto" }], b).resultado.spec.teaser).toEqual({ html: "Mira esto", from: 0 });
  });
  it("la palabra del cierre puesta en el mismo lote cuenta aunque vaya después", () => {
    const r = bien([
      { op: "poner", clave: "teaser.texto", valor: "Comenta REGALO abajo" },
      { op: "poner", clave: "cta.keyword", valor: "REGALO" },
    ]);
    expect((r.resultado.spec.teaser as { html: string }).html).toBe("Comenta <b>REGALO</b> abajo");
  });
  it("más de 80 caracteres, varias líneas o vacío → error", () => {
    mal([{ op: "poner", clave: "teaser.texto", valor: "x".repeat(81) }]);
    mal([{ op: "poner", clave: "teaser.texto", valor: "uno\ndos" }]);
    mal([{ op: "poner", clave: "teaser.texto", valor: "" }]);
  });
  it("un texto que escapado pasa de 300 caracteres → error", () => {
    mal([{ op: "poner", clave: "teaser.texto", valor: "&".repeat(80) }]);
  });
});

describe("teaserHtml", () => {
  it("solo resalta la palabra entera, sin mirar mayúsculas y con acentos", () => {
    expect(teaserHtml("GRATISIMO y gratis", "GRATIS")).toBe("GRATISIMO y <b>gratis</b>");
    expect(teaserHtml("Lo último", "ÚLTIMO")).toBe("Lo <b>último</b>");
    expect(teaserHtml("Lo ultimo", "ÚLTIMO")).toBe("Lo ultimo");
  });
  it("una palabra del cierre con símbolos se busca ya escapada", () => {
    expect(teaserHtml("Pon R&D ya", "R&D")).toBe("Pon <b>R&amp;D</b> ya");
  });
});

describe("aplicarCambios: anadir y quitar palabras", () => {
  it("añade palabras que existen en el Reel, sin mayúsculas, con acentos, guardadas como en la transcripción", () => {
    const r = bien([{ op: "anadir", clave: "captions.highlight", valores: ["100", "DÓLARES", "último"] }]);
    expect((r.resultado.spec.captions as Record<string, unknown>).highlight).toEqual(["100", "dólares", "Último"]);
  });
  it("una palabra que no está en el Reel (o sin su acento) → error que la nombra", () => {
    expect(mal([{ op: "anadir", clave: "captions.green", valores: ["dolares"] }])[0].motivo).toMatch(/dolares/);
    mal([{ op: "anadir", clave: "captions.green", valores: ["inexistente"] }]);
    mal([{ op: "anadir", clave: "captions.green", valores: [] }]);
  });
  // Prueba real del 14-dic (edición 7): en reelkit el verde es `.hl.g`; una palabra solo en `green` sale en negro.
  it("añadir a green la deja también en highlight (si no, reelkit no la pinta de verde)", () => {
    const r = bien([{ op: "anadir", clave: "captions.green", valores: ["dólares", "último"] }]);
    const caps = r.resultado.spec.captions as Record<string, unknown>;
    expect(caps.green).toEqual(["dólares", "Último"]);
    expect(caps.highlight).toEqual(["dólares", "Último"]);
  });
  it("añadir a green no duplica lo que ya estaba en highlight", () => {
    const b = base();
    (b.spec.captions as Record<string, unknown>).highlight = ["dólares"];
    const r = bien([{ op: "anadir", clave: "captions.green", valores: ["dólares"] }], b);
    expect((r.resultado.spec.captions as Record<string, unknown>).highlight).toEqual(["dólares"]);
  });
  it("quitar de highlight la quita también de green (verde sin resaltar no se ve)", () => {
    const b = base();
    Object.assign(b.spec.captions as Record<string, unknown>, { highlight: ["dólares", "100"], green: ["dólares"] });
    const r = bien([{ op: "quitar", clave: "captions.highlight", valores: ["dólares"] }], b);
    const caps = r.resultado.spec.captions as Record<string, unknown>;
    expect(caps.highlight).toEqual(["100"]);
    expect(caps.green).toEqual([]);
  });
  it("quitar de green deja la palabra resaltada en el color de la marca", () => {
    const b = base();
    Object.assign(b.spec.captions as Record<string, unknown>, { highlight: ["dólares"], green: ["dólares"] });
    const caps = bien([{ op: "quitar", clave: "captions.green", valores: ["dólares"] }], b).resultado.spec.captions as Record<string, unknown>;
    expect(caps.highlight).toEqual(["dólares"]);
    expect(caps.green).toEqual([]);
  });
  it("no duplica y no pasa de 40 por lista", () => {
    const r = bien([
      { op: "anadir", clave: "captions.join_next", valores: ["Hola"] },
      { op: "anadir", clave: "captions.join_next", valores: ["hola"] },
    ]);
    expect((r.resultado.spec.captions as Record<string, unknown>).join_next).toEqual(["Hola"]);
    const b = base();
    (b.spec.captions as Record<string, unknown>).break_before = Array.from({ length: 40 }, (_, k) => `p${k}`);
    mal([{ op: "anadir", clave: "captions.break_before", valores: ["Hola"] }], b);
  });
  it("quitar saca la palabra sin mirar mayúsculas; si no estaba, no pasa nada", () => {
    const b = base();
    (b.spec.captions as Record<string, unknown>).no_break_after = ["comenta", "Hola"];
    const r = bien([{ op: "quitar", clave: "captions.no_break_after", valores: ["hola", "nada"] }], b);
    expect((r.resultado.spec.captions as Record<string, unknown>).no_break_after).toEqual(["comenta"]);
  });
});

describe("aplicarCambios: poner_par y quitar_par", () => {
  it("captions.fix es { de: a }", () => {
    const r = bien([{ op: "poner_par", clave: "captions.fix", de: "100", a: "cien" }]);
    expect((r.resultado.spec.captions as Record<string, unknown>).fix).toEqual({ "100": "cien" });
  });
  it("captions.replace es [[de, a]] y un de repetido se sustituye", () => {
    const r = bien([
      { op: "poner_par", clave: "captions.replace", de: "IA", a: "I.A." },
      { op: "poner_par", clave: "captions.replace", de: "IA", a: "inteligencia" },
    ]);
    expect((r.resultado.spec.captions as Record<string, unknown>).replace).toEqual([["IA", "inteligencia"]]);
  });
  it("quitar_par quita el par; si no existe → error", () => {
    const b = base();
    (b.spec.captions as Record<string, unknown>).fix = { a: "b" };
    (b.spec.captions as Record<string, unknown>).replace = [["x", "y"]];
    const r = bien([{ op: "quitar_par", clave: "captions.fix", de: "a" }, { op: "quitar_par", clave: "captions.replace", de: "x" }], b);
    expect((r.resultado.spec.captions as Record<string, unknown>).fix).toEqual({});
    expect((r.resultado.spec.captions as Record<string, unknown>).replace).toEqual([]);
    mal([{ op: "quitar_par", clave: "captions.fix", de: "zzz" }]);
  });
  it("más de 40 caracteres por lado o vacío → error", () => {
    mal([{ op: "poner_par", clave: "captions.fix", de: "x".repeat(41), a: "y" }]);
    mal([{ op: "poner_par", clave: "captions.fix", de: "", a: "y" }]);
  });
});

describe("aplicarCambios: quitar_tramo y recuperar_tramo", () => {
  it("convierte del reloj del Reel al del clip y da un id nuevo", () => {
    const r = bien([{ op: "quitar_tramo", desde_s: 11.8, hasta_s: 12.4 }]);
    expect(r.resultado.cortes).toEqual([{ id: "c1", desde_clip: 13.8, hasta_clip: 14.4 }]);
  });
  it("cruzando la unión de dos tramos queda un solo corte del primer al último trozo", () => {
    expect(bien([{ op: "quitar_tramo", desde_s: 9.5, hasta_s: 10.5 }]).resultado.cortes).toEqual([{ id: "c1", desde_clip: 9.5, hasta_clip: 12.5 }]);
  });
  it("ids deterministas: el siguiente al mayor", () => {
    const b = base();
    b.cortes = [{ id: "c1", desde_clip: 1, hasta_clip: 2 }, { id: "c3", desde_clip: 3, hasta_clip: 4 }];
    const r = bien([{ op: "quitar_tramo", desde_s: 5, hasta_s: 6 }, { op: "quitar_tramo", desde_s: 7, hasta_s: 8 }], b);
    expect(r.resultado.cortes.map((c) => c.id)).toEqual(["c1", "c3", "c4", "c5"]);
  });
  it("entre 0,1 y 15 s y dentro del Reel", () => {
    mal([{ op: "quitar_tramo", desde_s: 5, hasta_s: 5.05 }]);
    mal([{ op: "quitar_tramo", desde_s: 1, hasta_s: 16.5 }]);
    mal([{ op: "quitar_tramo", desde_s: 19, hasta_s: 21 }]);
    mal([{ op: "quitar_tramo", desde_s: -1, hasta_s: 1 }]);
    mal([{ op: "quitar_tramo", desde_s: 6, hasta_s: 5 }]);
  });
  it("no deja el Reel por debajo de 8 s (contando todos los del lote)", () => {
    mal([{ op: "quitar_tramo", desde_s: 0, hasta_s: 12.5 }]);
    const e = mal([{ op: "quitar_tramo", desde_s: 0, hasta_s: 7 }, { op: "quitar_tramo", desde_s: 8, hasta_s: 14 }]);
    expect(e.map((x) => x.indice)).toEqual([1]);
    expect(e[0].motivo).toMatch(/8 s/);
  });
  it("recuperar_tramo quita un corte que existe; si no existe → error", () => {
    const b = base();
    b.cortes = [{ id: "c1", desde_clip: 1, hasta_clip: 2 }, { id: "c2", desde_clip: 3, hasta_clip: 4 }];
    expect(bien([{ op: "recuperar_tramo", id: "c1" }], b).resultado.cortes).toEqual([{ id: "c2", desde_clip: 3, hasta_clip: 4 }]);
    expect(mal([{ op: "recuperar_tramo", id: "c9" }], b)[0].motivo).toMatch(/c9/);
  });
});

describe("aplicarCambios: recorte", () => {
  it("±10 s respecto al recorte original", () => {
    expect(bien([{ op: "recorte", inicio_s: 25, fin_s: 60 }]).resultado.recorte).toEqual({ inicio_s: 25, fin_s: 60 });
    mal([{ op: "recorte", inicio_s: 19, fin_s: 52 }]);
    mal([{ op: "recorte", inicio_s: 30, fin_s: 62.5 }]);
  });
  it("se mide contra el original aunque la base ya tenga otro recorte", () => {
    const b = base();
    b.recorte = { inicio_s: 21, fin_s: 52 };
    mal([{ op: "recorte", inicio_s: 15, fin_s: 52 }], b);
  });
  it("dentro del bruto", () => {
    const ctx = { ...CTX, recorte_original: { inicio_s: 5, fin_s: 30 }, duracion_bruto_s: 35 };
    mal([{ op: "recorte", inicio_s: -2, fin_s: 30 }], undefined, ctx);
    mal([{ op: "recorte", inicio_s: 5, fin_s: 38 }], undefined, ctx);
  });
  it("entre 8 y 90 s", () => {
    mal([{ op: "recorte", inicio_s: 35, fin_s: 42 }]);
    const ctx = { ...CTX, recorte_original: { inicio_s: 0, fin_s: 85 } };
    mal([{ op: "recorte", inicio_s: 0, fin_s: 95 }], undefined, ctx);
  });
});

describe("aplicarCambios: mínimo de 8 s del Reel con el recorte", () => {
  // Reel de 15 s: tramos [0,5] y [6,16] del clip (clip original 20–40 del bruto) a velocidad 1.
  const CTX15: ContextoCambios = { ...CTX, segments: { speed: 1, segments: [[0, 5], [6, 16]] }, recorte_original: { inicio_s: 20, fin_s: 40 }, duracion_reel_s: 15 };
  const base15 = (): EstadoEdicion => ({ ...base(), recorte: { inicio_s: 20, fin_s: 40 }, velocidad: 1 });
  it("un recorte que deja poca voz más un trozo quitado → error (el recorte cuenta)", () => {
    // Recorte 30–38,5 = clip 10–18,5: solo quedan 6 s de voz (10–16). Quitar 1–2 del Reel no lo arregla.
    const e = mal([{ op: "recorte", inicio_s: 30, fin_s: 38.5 }, { op: "quitar_tramo", desde_s: 1, hasta_s: 2 }], base15(), CTX15);
    expect(e).toHaveLength(1);
    expect(e[0].motivo).toMatch(/8 s/);
  });
  it("el recorte solo también cuenta", () => {
    const e = mal([{ op: "recorte", inicio_s: 30, fin_s: 38.5 }], base15(), CTX15);
    expect(e).toEqual([{ indice: 0, motivo: expect.stringMatching(/8 s/), motivo_en: expect.stringMatching(/8 s/) }]);
  });
  it("un recorte que deja voz de sobra vale; la velocidad también cuenta", () => {
    // Recorte 20–36 = clip 0–16: los 15 s de voz.
    bien([{ op: "recorte", inicio_s: 20, fin_s: 36 }, { op: "quitar_tramo", desde_s: 1, hasta_s: 2 }], base15(), CTX15);
    // Recorte 26–36 = clip 6–16: 10 s de voz; a 1,25 quedan 8 s justos; quitando 1 s más, no.
    bien([{ op: "recorte", inicio_s: 26, fin_s: 36 }, { op: "poner", clave: "velocidad", valor: 1.25 }], base15(), CTX15);
    const e = mal([{ op: "recorte", inicio_s: 26, fin_s: 36 }, { op: "poner", clave: "velocidad", valor: 1.25 }, { op: "quitar_tramo", desde_s: 8, hasta_s: 9 }], base15(), CTX15);
    expect(e[0].motivo).toMatch(/8 s/);
  });
  it("una base que ya era corta admite los cambios que no la acortan", () => {
    const corto: ContextoCambios = { ...CTX15, segments: { speed: 1, segments: [[0, 2], [6, 9]] }, duracion_reel_s: 5 };
    bien([{ op: "poner", clave: "cta.keyword", valor: "OTRA" }], base15(), corto);
    bien([{ op: "recorte", inicio_s: 20, fin_s: 35 }], base15(), corto); // no quita voz
    mal([{ op: "recorte", inicio_s: 21, fin_s: 35 }], base15(), corto); // quita 1 s de voz
  });
  it("con el reloj del clip en otro sitio del bruto (base ampliada): inicio_reloj_s", () => {
    // La base se montó sobre el tramo 15–40 del bruto: el segundo 0 del clip es el 15 del bruto.
    const ctx = { ...CTX15, inicio_reloj_s: 15 };
    bien([{ op: "recorte", inicio_s: 15, fin_s: 31 }], base15(), ctx); // clip 0–16
    mal([{ op: "recorte", inicio_s: 25, fin_s: 33.5 }], base15(), ctx); // clip 10–18,5: 6 s
  });
});

describe("aplicarCambios: lo prohibido", () => {
  it("claves que no se pueden tocar → error que la nombra", () => {
    for (const clave of ["brand.accent", "scenes", "presenter.face", "footage", "segments", "transcript", "audio.music", "audio.sfx_gain", "teaser.html", "captions.size", "hook.texto"]) {
      const e = mal([{ op: "poner", clave, valor: "x" }]);
      expect(e[0].motivo, clave).toContain(clave);
    }
    mal([{ op: "anadir", clave: "captions.fix", valores: ["Hola"] }]);
    mal([{ op: "poner_par", clave: "captions.highlight", de: "a", a: "b" }]);
  });
  it("operaciones que no existen o cambios que no son objetos → error", () => {
    mal([{ op: "borrar", clave: "cta.keyword" }]);
    mal(["poner cta.keyword"]);
    mal([null]);
  });
});

describe("aplicarCambios: todo o nada, sin mutar, cambiado", () => {
  it("si un cambio falla no se aplica ninguno y cada error lleva su índice", () => {
    const r = aplicar([{ op: "poner", clave: "cta.keyword", valor: "REGALO" }, { op: "poner", clave: "brand.accent", valor: "#000000" }, { op: "recuperar_tramo", id: "zz" }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores.map((e) => e.indice)).toEqual([1, 2]);
  });
  it("no muta la base (congelada) y devuelve copias", () => {
    const b = congelar(base());
    const r = bien([
      { op: "poner", clave: "cta.keyword", valor: "REGALO" },
      { op: "anadir", clave: "captions.highlight", valores: ["100"] },
      { op: "poner_par", clave: "captions.fix", de: "a", a: "b" },
      { op: "quitar_tramo", desde_s: 1, hasta_s: 2 },
      { op: "recorte", inicio_s: 28, fin_s: 50 },
      { op: "poner", clave: "velocidad", valor: 1.2 },
    ], b);
    expect(b.spec.cta).toMatchObject({ keyword: "GRATIS" });
    expect(b.cortes).toEqual([]);
    expect(r.resultado.spec).not.toBe(b.spec);
  });
  it("sin cambios o con el mismo valor → cambiado: false", () => {
    expect(bien([]).cambiado).toBe(false);
    expect(bien([{ op: "poner", clave: "cta.keyword", valor: "GRATIS" }]).cambiado).toBe(false);
    expect(bien([{ op: "poner", clave: "velocidad", valor: 1.08 }]).cambiado).toBe(false);
    expect(bien([{ op: "poner", clave: "velocidad", valor: 1.1 }]).cambiado).toBe(true);
  });
});

describe("aplicarCambios: cada motivo va también en inglés (motivo_en)", () => {
  it("todos los motivos llevan motivo_en, en inglés y distinto del español", () => {
    const malos: unknown[] = [
      "no es objeto",
      { op: "inventada" },
      { op: "poner", clave: "cta.keyword" },
      { op: "poner", clave: "brand.accent", valor: "#fff" },
      { op: "poner", clave: "cta.keyword", valor: "" },
      { op: "poner", clave: "cta.label", valor: "x".repeat(61) },
      { op: "poner", clave: "cta.desde_el_final", valor: 99 },
      { op: "poner", clave: "captions.max_words", valor: 9 },
      { op: "poner", clave: "teaser.texto", valor: "" },
      { op: "poner", clave: "velocidad", valor: 2 },
      { op: "anadir", clave: "captions.highlight", valores: [] },
      { op: "anadir", clave: "captions.highlight", valores: ["palabrota"] },
      { op: "anadir", clave: "scenes", valores: ["x"] },
      { op: "poner_par", clave: "captions.fix", de: "", a: "x" },
      { op: "quitar_par", clave: "captions.fix", de: "nada" },
      { op: "quitar_par", clave: "captions.replace", de: "nada" },
      { op: "quitar_tramo", desde_s: 1, hasta_s: 1.01 },
      { op: "quitar_tramo", desde_s: 1, hasta_s: 999 },
      { op: "recuperar_tramo", id: "c99" },
      { op: "recorte", inicio_s: 0, fin_s: 100 },
    ];
    const e = mal(malos);
    expect(e).toHaveLength(malos.length);
    for (const m of e) {
      expect(typeof m.motivo_en, m.motivo).toBe("string");
      expect(m.motivo_en, m.motivo).not.toBe(m.motivo);
      expect(m.motivo_en, m.motivo).not.toMatch(/[«»áéíóúñ]/);
    }
  });
});

// F11 (diseño 2026-12-14 f11-chat-y-musica, parte A): gancho, transiciones, subtítulos, encuadre y efectos de sonido.
describe("aplicarCambios: F11 · claves de réplica", () => {
  const spec = (cambios: unknown[], b?: EstadoEdicion) => bien(cambios, b).resultado.spec as Record<string, any>;
  const conGrupos = () => {
    const b = base();
    b.spec.hook = { words: 5, dur: 2, style: "box" };
    b.spec.transitions = { kinds: ["whip", "flash"], intro: "zoom_blur", every: 2 };
    b.spec.look = { font: "Montserrat", caption: { size: 80, y: 1000 } };
    b.spec.presenter = { face: [500, 560], auto: { every: 2, zoom: 1.1 } };
    b.spec.audio = { sfx_gain: 0.7, sfx: "propios", whoosh: true };
    return b;
  };

  it("leerRespuestaChat admite valor null, true/false y lista de textos en «poner»", () => {
    const r = leerRespuestaChat({
      respuesta: "Hecho.",
      cambios: [
        { op: "poner", clave: "hook", valor: null },
        { op: "poner", clave: "audio.pop", valor: false },
        { op: "poner", clave: "transitions.kinds", valor: ["flash", "whip"] },
      ],
      no_se_puede: [],
    });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(leerRespuestaChat({ respuesta: "x", cambios: [{ op: "poner", clave: "hook", valor: { words: 3 } }], no_se_puede: [] }).ok).toBe(false);
    expect(leerRespuestaChat({ respuesta: "x", cambios: [{ op: "poner", clave: "transitions.kinds", valor: [1] }], no_se_puede: [] }).ok).toBe(false);
  });

  it("hook.words / dur / style: crean el gancho solo con esa clave o cambian la del gancho que hay", () => {
    expect(spec([{ op: "poner", clave: "hook.words", valor: 4 }]).hook).toEqual({ words: 4 });
    expect(spec([{ op: "poner", clave: "hook.dur", valor: 1.5 }, { op: "poner", clave: "hook.style", valor: "caption" }]).hook).toEqual({ dur: 1.5, style: "caption" });
    expect(spec([{ op: "poner", clave: "hook.words", valor: 3 }], conGrupos()).hook).toEqual({ words: 3, dur: 2, style: "box" });
  });
  it("hook: límites del motor (words 2–8 entero, dur 0,8–4, style caption/box/plain)", () => {
    for (const [clave, valor] of [["hook.words", 1], ["hook.words", 9], ["hook.words", 3.5], ["hook.words", "5"], ["hook.dur", 0.5], ["hook.dur", 5], ["hook.style", "grande"], ["hook.style", null]] as const) {
      const e = mal([{ op: "poner", clave, valor }]);
      expect(e[0].motivo, `${clave}=${valor}`).toContain(clave);
    }
  });
  it("hook null quita el gancho; sin gancho no pasa nada", () => {
    expect(spec([{ op: "poner", clave: "hook", valor: null }], conGrupos()).hook).toBeUndefined();
    expect(bien([{ op: "poner", clave: "hook", valor: null }]).cambiado).toBe(false);
    mal([{ op: "poner", clave: "hook", valor: 5 }]);
  });

  it("transitions.kinds: lista de 1 a 4 de las del motor", () => {
    expect(spec([{ op: "poner", clave: "transitions.kinds", valor: ["glitch", "shake"] }]).transitions).toEqual({ kinds: ["glitch", "shake"] });
    for (const valor of [[], ["flash", "whip", "glitch", "shake", "zoom_blur"], ["fundido"], "flash"]) mal([{ op: "poner", clave: "transitions.kinds", valor }]);
  });
  it("transitions.intro sin kinds crea kinds = [la misma]; con kinds solo cambia intro; null quita la del principio", () => {
    expect(spec([{ op: "poner", clave: "transitions.intro", valor: "flash" }]).transitions).toEqual({ kinds: ["flash"], intro: "flash" });
    expect(spec([{ op: "poner", clave: "transitions.intro", valor: "glitch" }], conGrupos()).transitions).toEqual({ kinds: ["whip", "flash"], intro: "glitch", every: 2 });
    expect(spec([{ op: "poner", clave: "transitions.intro", valor: null }], conGrupos()).transitions).toEqual({ kinds: ["whip", "flash"], intro: null, every: 2 });
    // Sin transiciones, «ninguna al principio» no crea nada.
    expect(bien([{ op: "poner", clave: "transitions.intro", valor: null }]).cambiado).toBe(false);
    mal([{ op: "poner", clave: "transitions.intro", valor: "fundido" }]);
  });
  it("transitions.every: entero 1–6; sin kinds en el lote ni en la base → error que pide kinds", () => {
    expect(spec([{ op: "poner", clave: "transitions.every", valor: 3 }], conGrupos()).transitions.every).toBe(3);
    expect(spec([{ op: "poner", clave: "transitions.every", valor: 3 }, { op: "poner", clave: "transitions.kinds", valor: ["whip"] }]).transitions).toEqual({ every: 3, kinds: ["whip"] });
    for (const valor of [0, 7, 2.5]) mal([{ op: "poner", clave: "transitions.every", valor }], conGrupos());
    const e = mal([{ op: "poner", clave: "transitions.every", valor: 2 }]);
    expect(e[0].indice).toBe(0);
    expect(e[0].motivo).toContain("transitions.kinds");
  });
  it("transitions null quita las transiciones", () => {
    expect(spec([{ op: "poner", clave: "transitions", valor: null }], conGrupos()).transitions).toBeUndefined();
  });

  it("look.caption.size / y / anim: dentro de look.caption, sin tocar lo demás del look", () => {
    const s = spec([{ op: "poner", clave: "look.caption.size", valor: 110 }, { op: "poner", clave: "look.caption.anim", valor: "rise" }], conGrupos());
    expect(s.look).toEqual({ font: "Montserrat", caption: { size: 110, y: 1000, anim: "rise" } });
    expect(spec([{ op: "poner", clave: "look.caption.y", valor: 1400 }]).look).toEqual({ caption: { y: 1400 } });
    for (const [clave, valor] of [["look.caption.size", 23], ["look.caption.size", 141], ["look.caption.size", 90.5], ["look.caption.y", 200], ["look.caption.y", 1700], ["look.caption.anim", "baile"]] as const) {
      expect(mal([{ op: "poner", clave, valor }])[0].motivo).toContain(clave);
    }
  });

  it("presenter.face_y: cambia la y de la cara y conserva la x (540 si no había cara)", () => {
    expect(spec([{ op: "poner", clave: "presenter.face_y", valor: 800 }], conGrupos()).presenter).toEqual({ face: [500, 800], auto: { every: 2, zoom: 1.1 } });
    const b = base();
    delete b.spec.presenter;
    expect(spec([{ op: "poner", clave: "presenter.face_y", valor: 400 }], b).presenter).toEqual({ face: [540, 400] });
    for (const valor of [299, 1501, 700.5]) expect(mal([{ op: "poner", clave: "presenter.face_y", valor }])[0].motivo).toContain("presenter.face_y");
  });
  it("presenter.auto.zoom (1–1,35) y presenter.auto.every (entero 1–6)", () => {
    expect(spec([{ op: "poner", clave: "presenter.auto.zoom", valor: 1.25 }]).presenter).toEqual({ face: [540, 560], auto: { zoom: 1.25 } });
    expect(spec([{ op: "poner", clave: "presenter.auto.every", valor: 4 }], conGrupos()).presenter.auto).toEqual({ every: 4, zoom: 1.1 });
    for (const [clave, valor] of [["presenter.auto.zoom", 0.9], ["presenter.auto.zoom", 1.4], ["presenter.auto.every", 0], ["presenter.auto.every", 1.5]] as const) mal([{ op: "poner", clave, valor }]);
  });

  it("audio.sfx: «propios» los enciende; null quita solo sfx (sfx_gain y los interruptores se quedan)", () => {
    expect(spec([{ op: "poner", clave: "audio.sfx", valor: "propios" }]).audio).toEqual({ sfx_gain: 0.7, sfx: "propios" });
    expect(spec([{ op: "poner", clave: "audio.sfx", valor: null }], conGrupos()).audio).toEqual({ sfx_gain: 0.7, whoosh: true });
    mal([{ op: "poner", clave: "audio.sfx", valor: "otros" }]);
  });
  it("audio.whoosh / pop / impact / riser: true o false", () => {
    expect(spec([{ op: "poner", clave: "audio.riser", valor: true }, { op: "poner", clave: "audio.pop", valor: false }]).audio).toEqual({ sfx_gain: 0.7, riser: true, pop: false });
    for (const clave of ["audio.whoosh", "audio.pop", "audio.impact", "audio.riser"]) mal([{ op: "poner", clave, valor: "sí" }]);
  });
  it("sigue sin dejar tocar presenter.face, audio.sfx_gain, brand ni el resto de audio", () => {
    for (const clave of ["presenter.face", "presenter.cuts", "audio.sfx_gain", "audio.music", "look.font", "look.video.contrast", "hook.y"]) {
      expect(mal([{ op: "poner", clave, valor: 1 }])[0].motivo, clave).toContain(clave);
    }
  });
  it("crear un grupo y quitarlo en el mismo lote no deja nada (cambiado: false)", () => {
    expect(bien([{ op: "poner", clave: "hook.words", valor: 4 }, { op: "poner", clave: "hook", valor: null }]).cambiado).toBe(false);
  });
  it("no muta la base (congelada)", () => {
    const b = congelar(conGrupos());
    bien([
      { op: "poner", clave: "hook.words", valor: 3 },
      { op: "poner", clave: "transitions.every", valor: 1 },
      { op: "poner", clave: "look.caption.size", valor: 120 },
      { op: "poner", clave: "presenter.face_y", valor: 700 },
      { op: "poner", clave: "presenter.auto.zoom", valor: 1.3 },
      { op: "poner", clave: "audio.sfx", valor: null },
      { op: "poner", clave: "audio.pop", valor: false },
    ], b);
    expect(b.spec.hook).toEqual({ words: 5, dur: 2, style: "box" });
  });
  it("los motivos nuevos también van en inglés", () => {
    const e = mal([
      { op: "poner", clave: "hook.words", valor: 1 },
      { op: "poner", clave: "transitions.kinds", valor: [] },
      { op: "poner", clave: "look.caption.size", valor: 1 },
      { op: "poner", clave: "presenter.face_y", valor: 1 },
      { op: "poner", clave: "audio.sfx", valor: "x" },
      { op: "poner", clave: "audio.pop", valor: 1 },
      { op: "poner", clave: "hook", valor: 1 },
    ]);
    expect(e).toHaveLength(7);
    for (const m of e) expect(m.motivo_en, m.motivo).not.toMatch(/[«»áéíóúñ]/);
  });
});

// Diseño 2026-12-14 f11-chat-y-musica, parte B (chat): la música de la marca solo cuando se pide.
describe("aplicarCambios: música de la marca", () => {
  const PISTAS = [{ id: "P1", nombre: "Trap suave" }, { id: "P2", nombre: "Lo-fi" }];
  const ctxM: ContextoCambios = { ...CTX, pistas: PISTAS };
  const musica = (r: ReturnType<typeof bien>) => r.resultado.spec.music as Record<string, unknown> | undefined;

  it("poner musica.pista la pone al 20 % por defecto, con el archivo que prepara el motor", () => {
    expect(musica(bien([{ op: "poner", clave: "musica.pista", valor: "P2" }], undefined, ctxM))).toEqual({ pista: "P2", src: "assets/music.m4a", bed: 0.2, intro: 0.2, media_start: 0 });
  });
  it("pista y volumen en el mismo lote, en cualquier orden", () => {
    for (const cambios of [
      [{ op: "poner", clave: "musica.pista", valor: "P1" }, { op: "poner", clave: "musica.volumen", valor: 35 }],
      [{ op: "poner", clave: "musica.volumen", valor: 35 }, { op: "poner", clave: "musica.pista", valor: "P1" }],
    ]) expect(musica(bien(cambios, undefined, ctxM))).toMatchObject({ pista: "P1", bed: 0.35, intro: 0.35 });
  });
  it("cambiar el volumen de la música que ya hay; null la quita", () => {
    const b = base();
    b.spec.music = { pista: "P1", src: "assets/music.m4a", bed: 0.2, intro: 0.2, media_start: 0 };
    expect(musica(bien([{ op: "poner", clave: "musica.volumen", valor: 10 }], b, ctxM))).toMatchObject({ pista: "P1", bed: 0.1, intro: 0.1 });
    expect(musica(bien([{ op: "poner", clave: "musica.pista", valor: null }], b, ctxM))).toBeUndefined();
  });
  it("errores: pista que no es de la marca, sin pistas subidas, volumen fuera de 5–50 o sin música", () => {
    expect(mal([{ op: "poner", clave: "musica.pista", valor: "P9" }], undefined, ctxM)[0].motivo).toMatch(/P9/);
    expect(mal([{ op: "poner", clave: "musica.pista", valor: "P1" }], undefined, { ...CTX, pistas: [] })[0].motivo).toMatch(/Mi marca/);
    mal([{ op: "poner", clave: "musica.volumen", valor: 4 }], undefined, ctxM);
    mal([{ op: "poner", clave: "musica.volumen", valor: 51 }], undefined, ctxM);
    mal([{ op: "poner", clave: "musica.volumen", valor: 20.5 }], undefined, ctxM);
    expect(mal([{ op: "poner", clave: "musica.volumen", valor: 20 }], undefined, ctxM)[0].motivo).toMatch(/música/);
  });
});

// 22-dic: el chat usaba teaser.texto para el título fijo de arriba y el render no salía; ahora tiene su clave.
describe("aplicarCambios: rotulo.texto y cta.logo", () => {
  const conRotulo = () => {
    const b = base();
    b.spec.rotulo = { texto: "gancho", hasta: "cierre", y: 255 };
    return b;
  };
  it("rotulo.texto pone el texto propio y conserva el resto; null vuelve al gancho", () => {
    const r = bien([{ op: "poner", clave: "rotulo.texto", valor: "  HOTEL DE PRUEBA " }], conRotulo()).resultado;
    expect(r.spec.rotulo).toEqual({ texto: "gancho", hasta: "cierre", y: 255, propio: "HOTEL DE PRUEBA" });
    expect(bien([{ op: "poner", clave: "rotulo.texto", valor: null }], r).resultado.spec.rotulo).toEqual(conRotulo().spec.rotulo);
  });
  it("sin rótulo en el estilo lo crea; quitar uno que no existe no cambia nada", () => {
    expect(bien([{ op: "poner", clave: "rotulo.texto", valor: "Hola" }]).resultado.spec.rotulo).toEqual({ propio: "Hola" });
    expect(bien([{ op: "poner", clave: "rotulo.texto", valor: null }]).cambiado).toBe(false);
  });
  it("cta.logo false quita el logo del cierre y true lo devuelve", () => {
    const r = bien([{ op: "poner", clave: "cta.logo", valor: false }]).resultado;
    expect((r.spec.cta as Record<string, unknown>).logo).toBe(false);
    expect(bien([{ op: "poner", clave: "cta.logo", valor: true }], r).resultado.spec.cta).not.toHaveProperty("logo");
  });
  it("lo mal escrito no entra", () => {
    for (const valor of ["", "a\nb", "x".repeat(81), 3]) mal([{ op: "poner", clave: "rotulo.texto", valor }]);
    for (const valor of ["no", null, 0]) mal([{ op: "poner", clave: "cta.logo", valor }]);
  });
});

describe("aplicarCambios: vídeos de apoyo (22-dic)", () => {
  const conPlanos = () => {
    const b = base();
    b.spec.broll_clip = [
      { t: 3, dur: 1.6, archivo: "assets/broll/broll_0.mp4", mov: "in", origen: "/x/broll_0.mp4" },
      { t: 8, dur: 2, archivo: "assets/broll/broll_1.jpg", mov: "out", origen: "/x/broll_1.jpg" },
    ];
    return b;
  };
  const ctx = { ...CTX, brutos: [{ id: "B1", duracion: 30 }] };
  const planos = (r: ReturnType<typeof bien>) => r.resultado.spec.broll_clip as Record<string, unknown>[];

  it("cambiar_apoyo cambia de dónde sale el plano y conserva su momento, su duración y los demás", () => {
    const r = bien([{ op: "cambiar_apoyo", id: "b1", bruto_id: "B1", desde_s: 12.5 }], congelar(conPlanos()), ctx);
    expect(planos(r)).toEqual([(conPlanos().spec.broll_clip as unknown[])[0], { t: 8, dur: 2, archivo: "assets/broll/broll_1.mp4", mov: "out", bruto_id: "B1", desde: 12.5 }]);
  });
  it("el mismo trozo que ya tenía no cambia nada (no se vuelve a cortar)", () => {
    const b = conPlanos();
    (b.spec.broll_clip as Record<string, unknown>[])[0] = { t: 3, dur: 1.6, archivo: "assets/broll/broll_0.mp4", bruto_id: "B1", desde: 4, origen: "/x/n.mp4" };
    expect(bien([{ op: "cambiar_apoyo", id: "b0", bruto_id: "B1", desde_s: 4 }], b, ctx).cambiado).toBe(false);
  });
  it("quitar_apoyo quita solo ese y los ids de los demás no se mueven", () => {
    const r = bien([{ op: "quitar_apoyo", id: "b0" }, { op: "cambiar_apoyo", id: "b1", bruto_id: "B1", desde_s: 0 }], conPlanos(), ctx);
    expect(planos(r)).toHaveLength(1);
    expect(planos(r)[0]).toMatchObject({ t: 8, desde: 0 });
  });
  it("no vale: un plano o un vídeo que no están, un segundo fuera del vídeo, ni buscar_apoyo fuera del chat", () => {
    for (const c of [
      { op: "cambiar_apoyo", id: "b7", bruto_id: "B1", desde_s: 1 },
      { op: "cambiar_apoyo", id: "b0", bruto_id: "AJENO", desde_s: 1 },
      { op: "cambiar_apoyo", id: "b0", bruto_id: "B1", desde_s: 28.5 },
      { op: "cambiar_apoyo", id: "b0", bruto_id: "B1", desde_s: -1 },
      { op: "quitar_apoyo", id: "b7" },
      { op: "buscar_apoyo", pide: "el lago" },
    ]) expect(mal([c], conPlanos(), ctx)).toHaveLength(1);
    expect(mal([{ op: "quitar_apoyo", id: "b0" }])).toHaveLength(1); // sin planos
  });
});

describe("aplicarCambios: vídeos de apoyo nuevos y de stock (23-dic)", () => {
  const ctx: ContextoCambios = { ...CTX, brutos: [{ id: "B1", duracion: 30 }], stock: [{ id: "pixabay:77", duracion: 6 }] };
  const plano = (n: number, resto = {}) => ({ t: n, dur: 1, archivo: `assets/broll/broll_${n}.mp4`, mov: "in", origen: `/x/broll_${n}.mp4`, ...resto });
  const con = (planos: unknown[] | undefined, extra = {}) => {
    const b = base();
    Object.assign(b.spec, extra);
    if (planos) b.spec.broll_clip = planos;
    return congelar(b);
  };
  const planos = (r: ReturnType<typeof bien>) => r.resultado.spec.broll_clip as Record<string, unknown>[];

  it("anadir_apoyo crea la lista si el estilo no la trae y guarda el segundo en el reloj del clip", () => {
    const r = bien([{ op: "anadir_apoyo", t_s: 12, dur_s: 1.5, bruto_id: "B1", desde_s: 4 }, { op: "anadir_apoyo", t_s: 15, dur_s: 2, stock: "pixabay:77" }], con(undefined), ctx);
    expect(planos(r)).toEqual([
      { t: 14, dur: 1.5, archivo: "assets/broll/broll_0.mp4", mov: "in", bruto_id: "B1", desde: 4 },
      { t: 17, dur: 2, archivo: "assets/broll/broll_1.mp4", mov: "out", stock: "pixabay:77", desde: 0.5 },
    ]);
  });
  it("el id sigue al más alto, también si ese se quita en el mismo lote; pasado el 99, el primero libre", () => {
    const nuevo = { op: "anadir_apoyo", t_s: 12, dur_s: 1, bruto_id: "B1", desde_s: 0 };
    expect(planos(bien([{ op: "quitar_apoyo", id: "b5" }, nuevo], con([plano(2), plano(5)]), ctx)).map((p) => p.archivo)).toEqual(["assets/broll/broll_2.mp4", "assets/broll/broll_6.mp4"]);
    expect(planos(bien([nuevo], con([plano(0), plano(99)]), ctx)).at(-1)!.archivo).toBe("assets/broll/broll_1.mp4");
  });
  it("con el B-roll del estilo aún sin planificar, el plano lo dice para no perder los del estilo", () => {
    const sinPlanificar = con(undefined, { broll: { cada_s: 5, fuentes: ["stock"] } });
    const nuevo = { op: "anadir_apoyo", t_s: 12, dur_s: 1, bruto_id: "B1", desde_s: 0 };
    const r = bien([nuevo], sinPlanificar, ctx);
    expect(planos(r)[0].antes_del_estilo).toBe(true);
    expect(bien([{ op: "quitar_apoyo", id: "b0" }], r.resultado, ctx).resultado.spec.broll_clip).toBeUndefined();
    expect(planos(bien([nuevo], con([], { broll: { cada_s: 5, fuentes: ["stock"] } }), ctx))[0].antes_del_estilo).toBeUndefined();
  });
  it("cambiar_apoyo por stock y de vuelta a uno propio no deja restos del anterior", () => {
    const r = bien([{ op: "cambiar_apoyo", id: "b3", stock: "pixabay:77", desde_s: 1 }], con([plano(3, { bruto_id: "B1", desde: 9 })]), ctx);
    expect(planos(r)).toEqual([{ t: 3, dur: 1, archivo: "assets/broll/broll_3.mp4", mov: "in", stock: "pixabay:77", desde: 1 }]);
    const v = bien([{ op: "cambiar_apoyo", id: "b3", bruto_id: "B1", desde_s: 1 }], r.resultado, ctx);
    expect(planos(v)).toEqual([{ t: 3, dur: 1, archivo: "assets/broll/broll_3.mp4", mov: "in", bruto_id: "B1", desde: 1 }]);
  });
  it("no vale: stock mal escrito o sin bajar, una ruta o un enlace, dos fuentes, ninguna, fuera de tiempo o ajeno", () => {
    const a = { op: "anadir_apoyo", t_s: 12, dur_s: 1 };
    for (const c of [
      { ...a, stock: "pixabay:78" },
      ...["pixabay:../77", "pixabay:77\n", "https://pixabay.com/77", "youtube:77", "/etc/passwd", "pixabay:77.mp4", 77].map((stock) => ({ ...a, stock })),
      { ...a, stock: "pixabay:77", bruto_id: "B1", desde_s: 1 },
      a,
      { ...a, stock: "pixabay:77", desde_s: 5.5 },
      { ...a, stock: "pixabay:77", desde_s: "1" },
      { ...a, bruto_id: "AJENO", desde_s: 0 },
      { ...a, dur_s: 0.5, bruto_id: "B1", desde_s: 0 },
      { ...a, dur_s: 4.5, bruto_id: "B1", desde_s: 0 },
      { ...a, t_s: -1, bruto_id: "B1", desde_s: 0 },
      { ...a, t_s: 19.5, bruto_id: "B1", desde_s: 0 },
    ]) expect(mal([c], con([plano(3)]), ctx), JSON.stringify(c)).toHaveLength(1);
  });
  it("como mucho 30 planos", () => {
    const muchos = Array.from({ length: 30 }, (_, i) => plano(i));
    expect(mal([{ op: "anadir_apoyo", t_s: 12, dur_s: 1, bruto_id: "B1", desde_s: 0 }], con(muchos), ctx)[0].motivo).toContain("30");
  });
});
