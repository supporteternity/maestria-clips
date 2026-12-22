// Plan Versiones v2 F5 (carril D), diseño 2026-12-13 versiones-chat §5.3: el spec de una edición se valida con el
// validador de los estilos copiados (lib/spec-reelkit.ts, sin tocarlo) sobre una copia normalizada, más reglas propias.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { validarSpecEdicion } from "@/lib/spec-edicion";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { aplicarCambios, teaserHtml } from "@/lib/edicion-cambios";

const leer = (rel: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit", rel), "utf8"));
const DE_SERIE = leer("estilos/maestria/spec.json");
const PLANTILLA = leer("kit/examples/spec.template.json"); // estilo CON escenas, música y tiempos del vídeo original

function serie(): Record<string, any> {
  const s = JSON.parse(JSON.stringify(DE_SERIE));
  s.cta.keyword = "GRATIS";
  return s;
}
function conEscenas(): Record<string, any> {
  const s = JSON.parse(JSON.stringify(PLANTILLA));
  s.cta.keyword = "GRATIS";
  s.teaser.html = "Comenta <b>GRATIS</b> ↓";
  return s;
}
const SIN = { estiloTieneEscenas: false };
const CON = { estiloTieneEscenas: true };
const errores = (s: unknown, o: Parameters<typeof validarSpecEdicion>[1] = SIN) => {
  const r = validarSpecEdicion(s, o);
  expect(r.ok).toBe(r.errores.length === 0);
  return r.errores;
};

describe("validarSpecEdicion: estilo de serie (sin escenas)", () => {
  it("el spec de serie con la palabra puesta vale", () => {
    expect(errores(serie())).toEqual([]);
  });
  it("sin la palabra real (relleno PALABRA, vacía, larga o en dos líneas) no vale", () => {
    for (const k of ["PALABRA", "", "  ", "x".repeat(31), "A\nB", 3]) {
      const s = serie();
      s.cta.keyword = k;
      expect(errores(s).join(" "), String(k)).toMatch(/cta\.keyword/);
    }
    const s = serie();
    delete s.cta.keyword;
    expect(errores(s).join(" ")).toMatch(/cta\.keyword/);
  });
  it("hereda las reglas del validador de los estilos copiados: brand, max_words, claves desconocidas", () => {
    const a = serie();
    a.brand.accent = "azul";
    expect(errores(a).join(" ")).toMatch(/brand\.accent/);
    const b = serie();
    b.captions.max_words = 9;
    expect(errores(b).join(" ")).toMatch(/max_words/);
    expect(errores({ ...serie(), transiciones: "glitch" }).join(" ")).toMatch(/transiciones/);
    const c = serie();
    c.cta.desde_el_final = 20;
    expect(errores(c).join(" ")).toMatch(/desde_el_final/);
  });
  it("un estilo sin escenas no puede salir con escenas", () => {
    const s = serie();
    s.scenes = [{ id: "x", start: 0, end: 2, layers: [] }];
    expect(errores(s).join(" ")).toMatch(/scenes/);
  });
  it("teaser.html que arma la app vale; con otras etiquetas o con el relleno PALABRA, no", () => {
    const s = serie();
    s.teaser = { html: teaserHtml("Comenta gratis <ya> & listo", "GRATIS"), from: 0 };
    expect(errores(s)).toEqual([]);
    const t = serie();
    t.teaser = { html: 'Hola <img src=x onerror="alert(1)">', from: 0 };
    expect(errores(t).join(" ")).toMatch(/teaser\.html/);
    const u = serie();
    u.teaser = { html: "Comenta <b>PALABRA</b> ↓", from: 0 };
    expect(errores(u).join(" ")).toMatch(/teaser\.html/);
    const v = serie();
    v.teaser = { html: "Tom &amp Jerry &copy;", from: 0 };
    expect(errores(v).join(" ")).toMatch(/teaser\.html/);
  });
  it("footage, segments y transcript solo pueden ser los de prep", () => {
    const s = serie();
    s.footage = "../../secreto.mp4";
    expect(errores(s).join(" ")).toMatch(/footage/);
  });
  it("no es un objeto → error", () => {
    expect(errores(null).length).toBeGreaterThan(0);
    expect(errores([]).length).toBeGreaterThan(0);
  });
  it("no muta el spec", () => {
    const s = Object.freeze(serie());
    const antes = JSON.stringify(s);
    validarSpecEdicion(s, SIN);
    expect(JSON.stringify(s)).toBe(antes);
  });
  it("lo que sale de aplicarCambios sobre el spec de serie vale", () => {
    const base = { spec: serie(), cortes: [], recorte: { inicio_s: 0, fin_s: 30 }, velocidad: 1.08 };
    const r = aplicarCambios(
      base,
      [
        { op: "poner", clave: "cta.keyword", valor: "REGALO" },
        { op: "poner", clave: "teaser.texto", valor: "Comenta REGALO y te lo mando" },
        { op: "anadir", clave: "captions.highlight", valores: ["100"] },
        { op: "poner_par", clave: "captions.replace", de: "IA", a: "I.A." },
        { op: "poner", clave: "captions.max_words", valor: 2 },
      ],
      { segments: { speed: 1, segments: [[0, 30]] }, palabras: [{ w: "100" }], recorte_original: { inicio_s: 0, fin_s: 30 }, duracion_bruto_s: 60, duracion_reel_s: 30 },
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(errores(r.resultado.spec)).toEqual([]);
  });
});

describe("validarSpecEdicion: spec sin cierre (cta)", () => {
  const sinCta = () => {
    const s = serie();
    delete s.cta;
    delete s.teaser;
    return s;
  };
  it("sin cta en el spec ni en la base, no se exige la palabra", () => {
    expect(errores(sinCta())).toEqual([]);
    expect(errores(sinCta(), { ...SIN, specBase: sinCta() })).toEqual([]);
  });
  it("un cambio que no toca el cierre sobre un spec sin cta vale", () => {
    const b = sinCta();
    const r = aplicarCambios(
      { spec: b, cortes: [], recorte: { inicio_s: 0, fin_s: 30 }, velocidad: 1.08 },
      [{ op: "poner", clave: "captions.max_words", valor: 2 }],
      { segments: { speed: 1, segments: [[0, 30]] }, palabras: [], recorte_original: { inicio_s: 0, fin_s: 30 }, duracion_bruto_s: 60, duracion_reel_s: 30 },
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(errores(r.resultado.spec, { ...SIN, specBase: b })).toEqual([]);
  });
  it("si el cambio toca cta.* (aparece cta) se exige la palabra", () => {
    const s = sinCta();
    s.cta = { label: "Comenta:" };
    expect(errores(s, { ...SIN, specBase: sinCta() }).join(" ")).toMatch(/cta\.keyword/);
  });
  it("si la base tenía cta, se sigue exigiendo", () => {
    expect(errores(sinCta(), { ...SIN, specBase: serie() }).join(" ")).toMatch(/cta\.keyword/);
  });
});

describe("validarSpecEdicion: estilo con escenas", () => {
  it("la plantilla con escenas, música y tiempos del original vale si el estilo tiene escenas", () => {
    expect(errores(conEscenas(), CON)).toEqual([]);
  });
  it("la misma plantilla no vale si el estilo no tenía escenas", () => {
    expect(errores(conEscenas(), SIN).join(" ")).toMatch(/scenes/);
  });
  it("con el spec base: escenas, presenter, música y brand tienen que seguir igual", () => {
    const base = conEscenas();
    expect(errores(conEscenas(), { ...CON, specBase: base })).toEqual([]);
    const a = conEscenas();
    a.scenes[0].end = 9;
    expect(errores(a, { ...CON, specBase: base }).join(" ")).toMatch(/scenes/);
    const b = conEscenas();
    b.brand.accent = "#000000";
    expect(errores(b, { ...CON, specBase: base }).join(" ")).toMatch(/brand/);
    const c = conEscenas();
    c.music.bed = 0.4;
    expect(errores(c, { ...CON, specBase: base }).join(" ")).toMatch(/music/);
    // Revisión del 14-dic: quitarla («quita la música», musica.pista null) sí vale: el motor ya la quita sin pista.
    const d = conEscenas();
    delete d.music;
    expect(errores(d, { ...CON, specBase: base })).toEqual([]);
  });
  it("las reglas propias siguen valiendo con escenas (palabra real)", () => {
    const s = conEscenas();
    s.cta.keyword = "PALABRA";
    expect(errores(s, CON).join(" ")).toMatch(/cta\.keyword/);
  });
});

describe("validarSpecEdicion: errores_en", () => {
  it("cada error lleva su versión en inglés, en el mismo orden", () => {
    const s = serie();
    s.cta.keyword = "PALABRA";
    s.teaser = { html: "<i>x</i> PALABRA", from: 0 };
    const r = validarSpecEdicion({ ...s, transiciones: "glitch" }, { ...SIN, specBase: { ...serie(), brand: { accent: "#000000" } } });
    expect(r.errores.length).toBeGreaterThan(2);
    expect(r.errores_en).toHaveLength(r.errores.length);
    for (const en of r.errores_en) expect(en).not.toMatch(/[«»áéíóúñ]/);
  });
});

// F11 (diseño 2026-12-14 f11-chat-y-musica, parte A): presenter y audio dejan de ser intocables; se validan con las
// reglas de réplica (lib/replica.ts) y lo que el chat no toca de ellos sigue igual que en la base.
describe("validarSpecEdicion: F11 · presenter, audio, gancho y transiciones", () => {
  it("con el spec base: cambiar la cara, el zoom automático y los efectos propios vale", () => {
    const base = serie();
    const s = serie();
    s.presenter = { face: [540, 800], auto: { every: 2, zoom: 1.2 } };
    s.audio = { ...s.audio, sfx: "propios", whoosh: true, riser: false };
    s.hook = { words: 4 };
    s.transitions = { kinds: ["flash"], intro: "flash" };
    s.look = { caption: { size: 110, y: 1200, anim: "rise" } };
    expect(errores(s, { ...SIN, specBase: base })).toEqual([]);
  });
  it("lo demás de presenter y audio sigue intocable (sfx_gain, otras claves)", () => {
    const base = serie();
    const a = serie();
    a.audio = { ...a.audio, sfx_gain: 1.2 };
    expect(errores(a, { ...SIN, specBase: base }).join(" ")).toMatch(/audio/);
    const b = conEscenas();
    b.presenter = { ...b.presenter, cuts: [[1, 2]] };
    expect(errores(b, { ...CON, specBase: conEscenas() }).join(" ")).toMatch(/presenter/);
  });
  it("valores fuera de las reglas de réplica → error", () => {
    const s = serie();
    s.presenter = { face: [540, 560], auto: { zoom: 2 } };
    expect(errores(s, { ...SIN, specBase: serie() }).join(" ")).toMatch(/presenter\.auto\.zoom/);
    const t = serie();
    t.audio = { ...t.audio, sfx: "otros" };
    expect(errores(t, { ...SIN, specBase: serie() }).join(" ")).toMatch(/audio\.sfx/);
    const u = serie();
    u.hook = { words: 20 };
    expect(errores(u).join(" ")).toMatch(/hook\.words/);
  });
  it("estilo con escenas: el zoom automático y los efectos propios se validan y se admiten", () => {
    const base = conEscenas();
    const s = conEscenas();
    s.presenter = { ...s.presenter, auto: { every: 3, zoom: 1.1 } };
    s.audio = { ...s.audio, sfx: "propios" };
    expect(errores(s, { ...CON, specBase: base })).toEqual([]);
    const m = conEscenas();
    m.presenter = { ...m.presenter, auto: { zoom: 3 } };
    expect(errores(m, { ...CON, specBase: base }).join(" ")).toMatch(/presenter\.auto\.zoom/);
  });
  it("lo que sale de aplicarCambios con claves de F11 vale", () => {
    const b = serie();
    const r = aplicarCambios(
      { spec: b, cortes: [], recorte: { inicio_s: 0, fin_s: 30 }, velocidad: 1.08 },
      [
        { op: "poner", clave: "hook.words", valor: 5 },
        { op: "poner", clave: "transitions.intro", valor: "zoom_blur" },
        { op: "poner", clave: "look.caption.size", valor: 100 },
        { op: "poner", clave: "presenter.face_y", valor: 700 },
        { op: "poner", clave: "presenter.auto.zoom", valor: 1.2 },
        { op: "poner", clave: "audio.sfx", valor: "propios" },
        { op: "poner", clave: "audio.riser", valor: true },
      ],
      { segments: { speed: 1, segments: [[0, 30]] }, palabras: [], recorte_original: { inicio_s: 0, fin_s: 30 }, duracion_bruto_s: 60, duracion_reel_s: 30 },
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(errores(r.resultado.spec, { ...SIN, specBase: b })).toEqual([]);
  });
});


describe("validarSpecEdicion: música de la marca (diseño 2026-12-14, parte B)", () => {
  const M = { pista: "P1", src: "assets/music.m4a", bed: 0.2, intro: 0.2, media_start: 0 };
  it("la música con la forma que arma la app vale, aunque la base no la tuviera", () => {
    const s = serie();
    s.music = M;
    expect(errores(s, { ...SIN, specBase: serie() })).toEqual([]);
  });
  it("otra forma no vale: otro archivo, volumen fuera de 0,05–0,5, claves de más o sin pista", () => {
    for (const malo of [{ ...M, src: "/etc/x.mp3" }, { ...M, bed: 0.9 }, { ...M, intro: 0.01 }, { ...M, fade_out: 2 }, { ...M, pista: "" }, "musica"]) {
      const s = serie();
      s.music = malo;
      expect(errores(s).join(" ")).toMatch(/music/);
    }
  });
});

// T7d (plan Competencia 18-dic): un estilo con piezas de hyperframes-registry se puede editar con el chat.
describe("validarSpecEdicion: T7d · piezas de hyperframes-registry", () => {
  const conPiezas = (s: Record<string, any>) => {
    s.transitions = { kinds: ["wipe", "whip_pan", "zoom_through"], intro: "zoom_through" };
    s.look = { caption: { anim: "golpe" } };
    s.hook = { words: 4, anim: "desenfoque" };
    s.presenter = { ...s.presenter, auto: { every: 2, zoom: 1.2 }, camara: "punch_in" };
    return s;
  };
  it("sin y con escenas, las claves nuevas valen y presenter.camara se puede cambiar", () => {
    const b = conPiezas(serie());
    const s = conPiezas(serie());
    s.presenter.camara = "paneo";
    expect(errores(s, { ...SIN, specBase: b })).toEqual([]);
    const bc = conPiezas(conEscenas());
    const c = conPiezas(conEscenas());
    c.presenter.camara = "paneo";
    expect(errores(c, { ...CON, specBase: bc })).toEqual([]);
  });
  it("una cámara desconocida da error también en un estilo con escenas", () => {
    for (const [s, o] of [[conPiezas(serie()), SIN], [conPiezas(conEscenas()), CON]] as const) {
      s.presenter.camara = "dron";
      expect(errores(s, o).join(" ")).toMatch(/presenter\.camara/);
    }
  });
});

// Revisión adversarial (22-dic, A1): con cta.activo false no hay cierre; el relleno «PALABRA» no bloquea la edición.
describe("validarSpecEdicion: sin cierre (cta.activo false)", () => {
  it("la palabra del cierre y el teaser con «PALABRA» no se exigen; el HTML del teaser se sigue mirando", () => {
    const s = serie();
    s.cta = { ...s.cta, keyword: "PALABRA", activo: false };
    s.teaser = { html: "Comenta <b>PALABRA</b> ↓", from: 0 };
    expect(errores(s)).toEqual([]);
    expect(errores(s, { ...SIN, specBase: s })).toEqual([]);
    const t = serie();
    t.cta = { ...t.cta, activo: false };
    t.teaser = { html: 'Hola <img src=x onerror="alert(1)">', from: 0 };
    expect(errores(t).join(" ")).toMatch(/teaser\.html/);
  });
});

it("22-dic: rotulo.propio y cta.logo valen en una edición y no en un estilo copiado", () => {
  const s = serie();
  s.rotulo = { texto: "gancho", propio: "HOTEL DE PRUEBA" };
  s.cta.logo = false;
  expect(errores(s)).toEqual([]);
  expect(errores({ ...s, rotulo: { propio: "a\nb" } }).join(" ")).toMatch(/rotulo\.propio/);
  expect(errores({ ...s, cta: { ...s.cta, logo: "x.png" } }).join(" ")).toMatch(/cta\.logo/);
  const copiado = validarSpecCopiado({ ...s, cta: { ...s.cta, keyword: "PALABRA" } });
  expect(copiado.ok ? "" : copiado.errores.join(" ")).toMatch(/rotulo\.propio[\s\S]*cta\.logo|cta\.logo[\s\S]*rotulo\.propio/);
});
