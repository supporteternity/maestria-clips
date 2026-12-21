// Diseño 2026-12-13 estilo-desde-enlace §3: validador del spec que escribe Claude al copiar un Reel. Vocabulario de
// reelkit (spec.md) y solo lo que sirve para CUALQUIER clip: sin escenas, cortes ni música con tiempos de otro vídeo.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { validarGraficosEstilo } from "@/lib/graficos-reglas";
import { EJEMPLO_REPLICA, esErrorDeReplica, sanearReplica } from "@/lib/replica";
import { origenDeEstilo, promptEnlace } from "@/lib/estilo-enlace";

const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const base = () => JSON.parse(JSON.stringify(DE_SERIE)) as Record<string, any>;
const errores = (s: unknown) => {
  const r = validarSpecCopiado(s);
  return r.ok ? [] : r.errores;
};

describe("validarSpecCopiado", () => {
  it("el spec de serie vale y la app pone footage, segments y transcript de prep", () => {
    const s = base();
    delete s.footage;
    s.segments = "otro.json";
    const r = validarSpecCopiado(s);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(r.spec).toMatchObject({ footage: "assets/talk_tight.mp4", segments: "segments.json", transcript: "transcript.json" });
  });

  // Front fácil R4: un estilo copiado nace «Idéntico al reel» salvo que diga otra cosa; un modo raro no vale.
  it("modo: por defecto identico; marca se respeta; otro valor no vale", () => {
    const r = validarSpecCopiado(base());
    expect(r.ok && r.spec.modo).toBe("identico");
    const m = validarSpecCopiado({ ...base(), modo: "marca" });
    expect(m.ok && m.spec.modo).toBe("marca");
    expect(errores({ ...base(), modo: "rosa" }).join(" ")).toMatch(/modo/);
  });

  // D3 (20-dic): el panel de ajustes puede guardar limpiar_audio; tiene que ser true o false.
  it("limpiar_audio: true o false vale; otro valor no", () => {
    expect(errores({ ...base(), limpiar_audio: true })).toEqual([]);
    expect(errores({ ...base(), limpiar_audio: false })).toEqual([]);
    expect(errores({ ...base(), limpiar_audio: "sí" }).join(" ")).toMatch(/limpiar_audio/);
  });

  // D6 (20-dic): trazo de los gráficos, «limpio» o «mano».
  it("trazo: limpio o mano vale; otro valor no", () => {
    expect(errores({ ...base(), trazo: "mano" })).toEqual([]);
    expect(errores({ ...base(), trazo: "limpio" })).toEqual([]);
    expect(errores({ ...base(), trazo: "rotulador" }).join(" ")).toMatch(/trazo/);
  });

  // D4 (20-dic): montaje = {variar, efectos_cortes, adelanto_ms}, con valores cerrados.
  it("montaje: lo permitido vale; claves o valores raros no", () => {
    expect(errores({ ...base(), montaje: { variar: true, efectos_cortes: "algunos", adelanto_ms: 80 } })).toEqual([]);
    expect(errores({ ...base(), montaje: {} })).toEqual([]);
    expect(errores({ ...base(), montaje: { variar: "sí" } }).join(" ")).toMatch(/montaje/);
    expect(errores({ ...base(), montaje: { efectos_cortes: "pocos" } }).join(" ")).toMatch(/montaje/);
    expect(errores({ ...base(), montaje: { adelanto_ms: 60 } }).join(" ")).toMatch(/montaje/);
    expect(errores({ ...base(), montaje: { otra: 1 } }).join(" ")).toMatch(/montaje/);
    expect(errores({ ...base(), montaje: [] }).join(" ")).toMatch(/montaje/);
  });

  it("un spec que no es objeto no vale", () => {
    expect(errores([])).not.toEqual([]);
    expect(errores(null)).not.toEqual([]);
  });

  it("claves desconocidas arriba no valen", () => {
    expect(errores({ ...base(), transiciones: "glitch" }).join(" ")).toMatch(/transiciones/);
  });

  it("brand necesita los cuatro colores #rrggbb", () => {
    const s = base();
    s.brand.good = "verde";
    expect(errores(s).join(" ")).toMatch(/brand\.good/);
    const t = base();
    delete t.brand.ink;
    expect(errores(t).join(" ")).toMatch(/brand\.ink/);
  });

  it("captions: max_words entero de 1 a 6 y listas de palabras", () => {
    const s = base();
    s.captions.max_words = 9;
    expect(errores(s).join(" ")).toMatch(/max_words/);
    const t = base();
    t.captions.highlight = [1, 2];
    expect(errores(t).join(" ")).toMatch(/highlight/);
    const u = base();
    u.captions.fix = { hola: 3 };
    expect(errores(u).join(" ")).toMatch(/fix/);
    const v = base();
    v.captions.color = "amarillo";
    expect(errores(v).join(" ")).toMatch(/captions\.color/);
  });

  it("presenter: face dentro de 1080×1920 y sin cuts (son tiempos de otro vídeo)", () => {
    const s = base();
    s.presenter.face = [2000, 10];
    expect(errores(s).join(" ")).toMatch(/face/);
    const t = base();
    t.presenter.cuts = [[1, 1.2]];
    expect(errores(t).join(" ")).toMatch(/cuts/);
  });

  it("scenes tiene que ir vacío", () => {
    const s = base();
    s.scenes = [{ id: "a", start: 0, end: 2, layers: [{ type: "counter", to: 5 }] }];
    expect(errores(s).join(" ")).toMatch(/scenes/);
  });

  it("cta: keyword PALABRA y desde_el_final de 1 a 15", () => {
    const s = base();
    s.cta.keyword = "GUIA";
    expect(errores(s).join(" ")).toMatch(/keyword/);
    const t = base();
    t.cta.desde_el_final = 40;
    expect(errores(t).join(" ")).toMatch(/desde_el_final/);
    const u = base();
    u.cta.box_at = -1;
    expect(errores(u).join(" ")).toMatch(/box_at/);
  });

  it("sin music ni audio.extra; sfx_gain de 0 a 1,5", () => {
    expect(errores({ ...base(), music: { src: "a.mp3" } }).join(" ")).toMatch(/music/);
    const s = base();
    s.audio = { sfx_gain: 0.5, extra: [[1, "x.mp3", 1]] };
    expect(errores(s).join(" ")).toMatch(/audio\.extra/);
    const t = base();
    t.audio.sfx_gain = 3;
    expect(errores(t).join(" ")).toMatch(/sfx_gain/);
  });

  it("teaser: html corto y from número", () => {
    const s = { ...base(), teaser: { html: "Comenta <b>PALABRA</b> ↓", from: 1 } };
    expect(errores(s)).toEqual([]);
    expect(errores({ ...base(), teaser: { html: "x".repeat(301), from: 1 } }).join(" ")).toMatch(/teaser/);
  });

  it("devuelve todos los errores juntos, para el reintento con Claude", () => {
    const s = base();
    s.brand.good = "verde";
    s.captions.max_words = 0;
    expect(errores(s).length).toBeGreaterThanOrEqual(2);
  });

  // Diseño 2026-12-14 estilo-replica: vocabulario para replicar la edición (spec.md, «Replicating a copied style»).
  const REPLICA = {
    look: {
      font: "Montserrat",
      caption: { size: 78, weight: 900, upper: false, color: "white", hl: "text", stroke: 0, shadow: "soft", y: 900, lines: 2, anim: "pop" },
      video: { contrast: 1.08, saturation: 1.1, brightness: 1, gradient: 0.6, vignette: 0.3, grain: 0.25 },
    },
    transitions: { kinds: ["zoom_blur", "flash"], intro: "zoom_blur", every: 2 },
    hook: { words: 5, dur: 2, style: "box", y: 380 },
  };

  it("acepta el vocabulario de réplica y quita la cara del original (no sirve para otro clip)", () => {
    const s: Record<string, any> = { ...base(), ...REPLICA };
    s.presenter = { face: [840, 780], auto: { every: 2, zoom: 1.15 } };
    s.audio = { sfx_gain: 0.7, sfx: "propios", whoosh: true, pop: true, riser: false, impact: true };
    const r = validarSpecCopiado(s);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) {
      expect(r.spec).toMatchObject(REPLICA);
      expect(r.spec.presenter).toEqual({ auto: { every: 2, zoom: 1.15 } });
      expect(r.spec.audio).toMatchObject({ sfx: "propios", riser: false });
    }
  });

  it("rechaza letras, valores y claves fuera de las listas, con el motivo", () => {
    const s: Record<string, any> = { ...base(), ...JSON.parse(JSON.stringify(REPLICA)) };
    s.look.font = "Comic Sans";
    s.look.caption.size = 400;
    s.look.caption.anim = "boom";
    s.look.caption.sombra = true;
    s.look.video.grain = 2;
    s.transitions.kinds = ["flash", "estrellas"];
    s.hook.words = 20;
    s.presenter = { auto: { every: 0 } };
    s.audio = { sfx: "otros" };
    const e = errores(s).join(" ");
    for (const x of ["look.font", "look.caption.size", "look.caption.anim", "look.caption.sombra", "look.video.grain", "transitions.kinds", "hook.words", "presenter.auto.every", "audio.sfx"]) expect(e).toContain(x);
  });
});


describe("sanearReplica", () => {
  it("quita solo lo que no vale de las claves de réplica y dice qué ha quitado", () => {
    const r = sanearReplica({
      captions: { max_words: 9 },
      look: { font: "Comic", caption: { size: 70, hl: "accent", nuevo: 1 }, video: "x", otra: 1 },
      presenter: { face: [1, 1], auto: { every: 2, zoom: 9 } },
      transitions: { kinds: ["estrellas"], intro: "nada", every: 3, between: [] },
      hook: { words: 4, style: "grande" },
      audio: { sfx_gain: 0.7, sfx: { mode: "propios" }, whoosh: "si", pop: true },
    });
    expect(r.spec).toEqual({
      captions: { max_words: 9 }, // no es de réplica: no se toca
      look: { caption: { size: 70 } },
      presenter: { face: [1, 1], auto: { every: 2 } },
      audio: { sfx_gain: 0.7, pop: true },
    });
    expect(r.quitado.sort()).toEqual(["audio.sfx", "audio.whoosh", "hook", "look.caption.hl", "look.caption.nuevo", "look.font", "look.otra", "look.video", "presenter.auto.zoom", "transitions"].sort());
  });

  it("un gancho con algo que no vale se quita entero; un auto vacío también", () => {
    const r = sanearReplica({ hook: { words: 0, dur: 0, style: "none", y: 0 }, presenter: { auto: { zoom: 9 } } });
    expect(r.spec).toEqual({ presenter: {} });
    expect(r.quitado.sort()).toEqual(["hook", "presenter.auto.zoom"]);
  });

  it("look.caption.activa (palabra activa por estilo, reelkit): booleana opcional; se valida y se sanea como las demás", () => {
    for (const activa of [true, false]) {
      const s = base();
      s.look = { caption: { activa } };
      expect(errores(s).filter((x) => x.includes("activa"))).toEqual([]);
      expect(sanearReplica({ look: { caption: { activa } } })).toEqual({ spec: { look: { caption: { activa } } }, quitado: [] });
    }
    const s = base();
    s.look = { caption: { activa: "no" } };
    expect(errores(s)).toContain("«look.caption.activa» tiene que ser true o false.");
    expect(sanearReplica({ look: { caption: { activa: 1 } } })).toEqual({ spec: { look: { caption: {} } }, quitado: ["look.caption.activa"] });
  });

  it("los errores de réplica se reconocen por su clave", () => {
    expect(esErrorDeReplica("«look.caption.hl» tiene que ser uno de: \"box\", \"text\".")).toBe(true);
    expect(esErrorDeReplica("«audio.sfx» solo puede ser \"propios\" (nuestros efectos de sonido).")).toBe(true);
    expect(esErrorDeReplica("«captions.max_words» tiene que ser un entero de 1 a 6.")).toBe(false);
    expect(esErrorDeReplica("«audio.extra» no se admite")).toBe(false);
  });
});

it("el ejemplo del prompt vale tal cual", () => {
  const r = validarSpecCopiado({ ...base(), ...JSON.parse(JSON.stringify(EJEMPLO_REPLICA)) });
  expect(r.ok, JSON.stringify(r)).toBe(true);
});

it("completa los tiempos del cierre que falten (sin t, el motor se rompía: prueba real 14-dic)", () => {
  const s = base();
  s.cta = { keyword: "PALABRA", label: "Link en mi perfil", desde_el_final: 7, type_at: 1.5, dm_at: 4 };
  const r = validarSpecCopiado(s);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  if (r.ok) expect(r.spec.cta).toEqual({ keyword: "PALABRA", label: "Link en mi perfil", desde_el_final: 7, t: 0, box_at: 0.4, type_at: 1.5, dm_at: 4 });
});

it("14-dic tarde: quita el aviso (traía frases del Reel), admite look.progress, hook caption y cta.style", () => {
  const s: Record<string, any> = { ...base(), teaser: { html: "Hay dos maneras de jugar… y solo una es <b>PALABRA</b>", from: 3 }, look: { progress: false }, hook: { words: 5, style: "caption" } };
  s.cta = { ...s.cta, style: "texto" };
  const r = validarSpecCopiado(s);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  if (r.ok) {
    expect(r.spec.teaser).toBeUndefined();
    expect(r.spec.cta).toMatchObject({ style: "texto" });
  }
  expect(errores({ ...base(), cta: { ...base().cta, style: "burbuja" } }).join(" ")).toMatch(/cta\.style/);
  expect(errores({ ...base(), look: { progress: "no" } }).join(" ")).toMatch(/look\.progress/);
});

it("gráficos: el estilo guarda la gramática (graficos) y nunca los de un clip (graficos_clip)", () => {
  const s: Record<string, any> = { ...base(), graficos: { cada_s: 6, tipos: ["icono", "nota", "versus"] }, graficos_clip: [{ tipo: "nota", t: 1 }] };
  const r = validarSpecCopiado(s);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  if (r.ok) {
    expect(r.spec.graficos).toEqual({ cada_s: 6, tipos: ["icono", "nota", "versus"] });
    expect(r.spec.graficos_clip).toBeUndefined();
  }
  expect(errores({ ...base(), graficos: { cada_s: 1, tipos: ["cohete"] } }).join(" ")).toMatch(/graficos\.cada_s/);
  expect(esErrorDeReplica("«graficos.tipos» tiene que ser una lista de: nota")).toBe(true);
  expect(sanearReplica({ graficos: { cada_s: 1, tipos: [] } })).toEqual({ spec: {}, quitado: ["graficos"] });
});

it("B-roll: el estilo guarda la gramática (broll) y nunca los planos de un clip (broll_clip)", () => {
  const s: Record<string, any> = { ...base(), broll: { cada_s: 5, fuentes: ["stock", "bruto"] }, broll_clip: [{ t: 1 }] };
  const r = validarSpecCopiado(s);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  if (r.ok) {
    expect(r.spec.broll).toEqual({ cada_s: 5, fuentes: ["stock", "bruto"] });
    expect(r.spec.broll_clip).toBeUndefined();
  }
  expect(errores({ ...base(), broll: { cada_s: 1, fuentes: ["tiktok"] } }).join(" ")).toMatch(/broll\.cada_s/);
  expect(esErrorDeReplica("«broll.fuentes» tiene que ser una lista de: bruto")).toBe(true);
  expect(sanearReplica({ broll: { cada_s: 1 } })).toEqual({ spec: {}, quitado: ["broll"] });
});

it("loop (cierre en bucle, diseño 2026-12-18 §2): booleano opcional que se guarda tal cual", () => {
  for (const loop of [true, false]) {
    const r = validarSpecCopiado({ ...base(), loop });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (r.ok) expect(r.spec.loop).toBe(loop);
  }
  expect(errores({ ...base(), loop: "sí" }).join(" ")).toMatch(/loop/);
});

// T7d (plan Competencia 18-dic, diseño §7.4): piezas de hyperframes-registry en el vocabulario cerrado.
describe("T7d: animaciones de hyperframes-registry", () => {
  const PIEZAS = {
    transitions: { kinds: ["wipe", "whip_pan", "zoom_through"], intro: "whip_pan", every: 1 },
    look: { caption: { anim: "barrido" } },
    hook: { words: 4, anim: "desenfoque" },
    presenter: { face: [540, 600], auto: { every: 2, zoom: 1.2 }, camara: "paneo" },
  };

  it("validarSpecCopiado acepta cada clave nueva (y quita la cara, como siempre)", () => {
    for (const anim of ["barrido", "golpe"]) for (const camara of ["punch_in", "paneo"]) {
      const s = { ...base(), ...JSON.parse(JSON.stringify(PIEZAS)) };
      s.look.caption.anim = anim;
      s.presenter.camara = camara;
      const r = validarSpecCopiado(s);
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (r.ok) {
        expect(r.spec.presenter).toEqual({ auto: { every: 2, zoom: 1.2 }, camara });
        expect(r.spec.transitions).toEqual(PIEZAS.transitions);
        expect(r.spec.hook).toEqual(PIEZAS.hook);
      }
    }
  });

  it("lo desconocido no vale, con el motivo", () => {
    const s = { ...base(), ...JSON.parse(JSON.stringify(PIEZAS)) };
    s.hook.anim = "letras3d";
    s.presenter.camara = "dron";
    s.look.caption.anim = "explosion";
    s.transitions.kinds = ["wipe", "cortinilla"];
    const e = errores(s).join(" ");
    for (const x of ["hook.anim", "presenter.camara", "look.caption.anim", "transitions.kinds"]) expect(e).toContain(x);
    expect(esErrorDeReplica("«presenter.camara» tiene que ser uno de: \"punch_in\", \"paneo\".")).toBe(true);
  });

  it("sanearReplica guarda las piezas buenas y quita las desconocidas", () => {
    const r = sanearReplica({ transitions: { kinds: ["whip_pan", "cortinilla"] }, presenter: { camara: "dron", auto: { every: 2 } }, look: { caption: { anim: "golpe" } } });
    expect(r.spec).toEqual({ transitions: { kinds: ["whip_pan"] }, presenter: { auto: { every: 2 } }, look: { caption: { anim: "golpe" } } });
    expect(r.quitado.sort()).toEqual(["presenter.camara", "transitions.kinds"]);
    const g = sanearReplica({ hook: { words: 3, anim: "letras3d" }, presenter: { camara: "punch_in" } });
    expect(g.spec).toEqual({ presenter: { camara: "punch_in" } }); // un gancho con algo que no vale se quita entero
  });

  it("el prompt de análisis nombra las piezas nuevas", () => {
    const p = promptEnlace({ url: "https://www.instagram.com/reel/X/", duracion: 10, cambios: [], silencios: null, palabras: [], fotogramas: [], carpetaFotogramas: "/tmp" });
    const reglas = p.slice(p.indexOf("Reglas:")); // no basta con que salgan en spec.md (que también va en el prompt)
    for (const x of ["wipe", "whip_pan", "zoom_through", "barrido", "golpe", "desenfoque", "presenter.camara", "punch_in", "paneo"]) expect(reglas).toContain(x);
  });

  it("una pieza nueva pedida por el análisis simulado pasa sin sanear y EOrigenEstilo la lista en copiado", () => {
    // Lo que devolvería Claude (simulado): el spec con whip_pan y el punto en «copiado».
    const respuesta = {
      spec: { ...base(), ...JSON.parse(JSON.stringify(PIEZAS)) },
      analisis: { copiado: [{ que: "Paneo rápido con desenfoque entre planos (whip_pan)", tiempo_s: 3 }], aproximado: [], no_copiado: [] },
    };
    expect(validarSpecCopiado(respuesta.spec).ok).toBe(true); // no hace falta sanearReplica: no va a «aproximado»
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "t7d-"));
    fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, url: "https://www.instagram.com/reel/DLDXI0fylTC/", ...respuesta.analisis }));
    const origen = origenDeEstilo(dir); // lo que GET /api/estilos pasa a EOrigenEstilo
    expect(origen?.copiado.map((p) => p.que)).toEqual(["Paneo rápido con desenfoque entre planos (whip_pan)"]);
    expect(origen?.aproximado).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

// A4 (21-dic): cierre «sting», gancho «prisma» y versus en pantalla partida (piezas de HyperFrames).
it("A4: cta.style sting, hook.anim prisma y graficos.versus partida valen; otros valores no", () => {
  const s: Record<string, any> = { ...base(), hook: { words: 4, anim: "prisma" } };
  s.cta = { ...s.cta, style: "sting" };
  const r = validarSpecCopiado(s);
  expect(r.ok, JSON.stringify(r)).toBe(true);
  expect(errores({ ...base(), hook: { anim: "arcoiris" } }).join(" ")).toMatch(/hook\.anim/);
  const g: string[] = [];
  validarGraficosEstilo({ cada_s: 6, tipos: ["versus"], versus: "partida" }, g);
  expect(g).toEqual([]);
  validarGraficosEstilo({ cada_s: 6, tipos: ["versus"], versus: "mitad" }, g);
  expect(g.join(" ")).toMatch(/graficos\.versus/);
});
