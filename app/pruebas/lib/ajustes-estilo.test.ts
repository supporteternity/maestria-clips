// Panel de ajustes de un estilo copiado (14-dic): lo que el dueño pedía cambiar a mano (tamaño de subtítulos, cuántos
// gráficos, más 3D, cuánto B-roll) con los límites del motor. Se leen del spec y se aplican sin tocar lo demás.
import { describe, it, expect } from "vitest";
import { aplicarAjustes, cuerpoDeAjustes, leerAjustes } from "@/lib/ajustes-estilo";

const SPEC = {
  look: { caption: { size: 84, lines: 2 } },
  graficos: { cada_s: 8, tipos: ["objeto3d", "nota"] },
  broll: { cada_s: 10, fuentes: ["stock", "bruto"] },
  cta: { keyword: "PALABRA" },
};

describe("leerAjustes", () => {
  it("saca lo que se puede ajustar", () => {
    expect(leerAjustes(SPEC)).toEqual({ tam_subtitulos: 84, graficos: true, graficos_cada_s: 8, tipos: ["objeto3d", "nota"], destacar: null, broll: true, broll_cada_s: 10, modo: "marca", limpiar_audio: false, variar_transiciones: false, efectos_cortes: "todos", adelanto_ms: 40, trazo: "limpio", anim_subtitulo: "pop", cierre: "box", con_cierre: true, gancho: null, versus: "tarjetas", musica_desde: "fuerte" });
  });
  it("modo: sin él, «marca» (los estilos de antes no cambian); con él, el suyo", () => {
    expect(leerAjustes({ modo: "identico" }).modo).toBe("identico");
    expect(leerAjustes({ modo: "raro" }).modo).toBe("marca");
  });
  it("un estilo sin gráficos ni B-roll: apagados con valores por defecto", () => {
    expect(leerAjustes({ look: { caption: {} } })).toMatchObject({ tam_subtitulos: 86, graficos: false, broll: false, graficos_cada_s: 6, broll_cada_s: 5 });
  });
});

describe("aplicarAjustes", () => {
  it("modo identico o marca se guarda en el spec; otro valor no vale", () => {
    const r = aplicarAjustes(SPEC, { modo: "identico" });
    expect(r.ok && r.spec.modo).toBe("identico");
    const m = aplicarAjustes({ ...SPEC, modo: "identico" }, { modo: "marca" });
    expect(m.ok && m.spec.modo).toBe("marca");
    const mal = aplicarAjustes(SPEC, { modo: "rosa" });
    expect(!mal.ok && mal.errores[0].campo).toBe("modo");
  });

  it("cambia solo lo pedido y no toca el resto del spec", () => {
    const r = aplicarAjustes(SPEC, { tam_subtitulos: 120, graficos_cada_s: 4, destacar: "objeto3d", broll_cada_s: 3.5 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.look).toEqual({ caption: { size: 120, lines: 2 } });
    expect(r.spec.graficos).toEqual({ cada_s: 4, tipos: ["objeto3d", "nota"], destacar: "objeto3d" });
    expect(r.spec.broll).toEqual({ cada_s: 3.5, fuentes: ["stock", "bruto"] });
    expect(r.spec.cta).toEqual({ keyword: "PALABRA" });
    expect(SPEC.look.caption.size).toBe(84); // no cambia el original
  });

  it("apagar y encender gráficos y B-roll; destacar null lo quita", () => {
    const r = aplicarAjustes({ ...SPEC, graficos: { ...SPEC.graficos, destacar: "nota" } }, { graficos: false, broll: false });
    expect(r.ok && r.spec.graficos).toBeUndefined();
    expect(r.ok && r.spec.broll).toBeUndefined();
    const s = aplicarAjustes({ look: {} }, { graficos: true, broll: true });
    expect(s.ok && s.spec.graficos).toEqual({ cada_s: 6, tipos: ["objeto3d", "nota", "versus", "golpe", "icono"] });
    expect(s.ok && s.spec.broll).toEqual({ cada_s: 5, fuentes: ["stock", "bruto", "captura"] });
    const q = aplicarAjustes({ ...SPEC, graficos: { ...SPEC.graficos, destacar: "nota" } }, { destacar: null });
    expect(q.ok && (q.spec.graficos as Record<string, unknown>).destacar).toBeUndefined();
  });

  it("un estilo copiado con subtítulos de 24 (P8) se lee y se guarda sin tocar el tamaño (revisión A1)", () => {
    const spec = { look: { caption: { size: 24 } } };
    expect(aplicarAjustes(spec, cuerpoDeAjustes(leerAjustes(spec))).ok).toBe(true);
    expect(aplicarAjustes(spec, { tam_subtitulos: 23 }).ok).toBe(false);
  });

  it("fuera de límites o campos de más: errores con su campo", () => {
    const r = aplicarAjustes(SPEC, { tam_subtitulos: 300, graficos_cada_s: 1, broll_cada_s: 50, destacar: "dato", otro: 1 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errores.map((e) => e.campo).sort()).toEqual(["broll_cada_s", "destacar", "graficos_cada_s", "otro", "tam_subtitulos"]);
  });
});

// D3 (20-dic): «Limpiar ruido de fondo» (afftdn en el motor reelkit), apagado por defecto.
describe("limpiar_audio", () => {
  it("se lee del spec y solo vale true si el spec lo dice", () => {
    expect(leerAjustes({ limpiar_audio: true }).limpiar_audio).toBe(true);
    expect(leerAjustes({}).limpiar_audio).toBe(false);
    expect(leerAjustes({ limpiar_audio: "sí" }).limpiar_audio).toBe(false);
  });
  it("encenderlo lo guarda en el spec; apagarlo lo quita; algo que no es sí o no da error", () => {
    const r = aplicarAjustes(SPEC, { limpiar_audio: true });
    expect(r.ok && r.spec.limpiar_audio).toBe(true);
    const q = aplicarAjustes({ ...SPEC, limpiar_audio: true }, { limpiar_audio: false });
    expect(q.ok && "limpiar_audio" in q.spec).toBe(false);
    const mal = aplicarAjustes(SPEC, { limpiar_audio: 1 });
    expect(!mal.ok && mal.errores[0].campo).toBe("limpiar_audio");
  });
});

// D4 (20-dic): montaje menos mecánico (spec.montaje). Sin él, lo de siempre.
describe("montaje", () => {
  it("se lee de spec.montaje; lo que no vale cuenta como lo de siempre", () => {
    expect(leerAjustes({ montaje: { variar: true, efectos_cortes: "algunos", adelanto_ms: 80 } })).toMatchObject({ variar_transiciones: true, efectos_cortes: "algunos", adelanto_ms: 80 });
    expect(leerAjustes({ montaje: { variar: "sí", efectos_cortes: "pocos", adelanto_ms: 60 } })).toMatchObject({ variar_transiciones: false, efectos_cortes: "todos", adelanto_ms: 40 });
  });
  it("se guarda en spec.montaje sin tocar lo demás", () => {
    const r = aplicarAjustes(SPEC, { variar_transiciones: true, efectos_cortes: "ninguno", adelanto_ms: 120 });
    expect(r.ok && r.spec.montaje).toEqual({ variar: true, efectos_cortes: "ninguno", adelanto_ms: 120 });
    expect(r.ok && r.spec.cta).toEqual({ keyword: "PALABRA" });
    const q = aplicarAjustes({ ...SPEC, montaje: { variar: true } }, { adelanto_ms: 0 });
    expect(q.ok && q.spec.montaje).toEqual({ variar: true, adelanto_ms: 0 });
  });
  it("valores fuera de lo permitido dan error con su campo", () => {
    const r = aplicarAjustes(SPEC, { variar_transiciones: 1, efectos_cortes: "pocos", adelanto_ms: 60 });
    expect(!r.ok && r.errores.map((x) => x.campo).sort()).toEqual(["adelanto_ms", "efectos_cortes", "variar_transiciones"]);
  });
});

// D6 (20-dic): gráficos «a mano» (spec.trazo). Sin él, los limpios de siempre.
describe("trazo", () => {
  it("se lee de spec.trazo; lo que no vale cuenta como limpio", () => {
    expect(leerAjustes({ trazo: "mano" }).trazo).toBe("mano");
    expect(leerAjustes({}).trazo).toBe("limpio");
    expect(leerAjustes({ trazo: "rotulador" }).trazo).toBe("limpio");
  });
  it("«mano» se guarda y «limpio» lo quita del spec", () => {
    const r = aplicarAjustes(SPEC, { trazo: "mano" });
    expect(r.ok && r.spec.trazo).toBe("mano");
    const q = aplicarAjustes({ ...SPEC, trazo: "mano" }, { trazo: "limpio" });
    expect(q.ok && "trazo" in q.spec).toBe(false);
    const mal = aplicarAjustes(SPEC, { trazo: "rotulador" });
    expect(!mal.ok && mal.errores[0].campo).toBe("trazo");
  });
});

// D9 (20-dic): el panel pide una vista previa nueva cuando cambia lo que mandaría al guardar (cuerpoDeAjustes).
describe("cuerpoDeAjustes", () => {
  it("es lo que manda Guardar; cambiar un ajuste lo cambia (y pide otra vista previa), cambiar los tipos no", () => {
    const a = leerAjustes(SPEC);
    const cuerpo = cuerpoDeAjustes(a);
    expect(Object.keys(cuerpo).sort()).toEqual(["adelanto_ms", "anim_subtitulo", "broll", "broll_cada_s", "cierre", "con_cierre", "destacar", "efectos_cortes", "graficos", "graficos_cada_s", "limpiar_audio", "musica_desde", "tam_subtitulos", "trazo", "variar_transiciones", "versus"]); // sin gancho en el estilo, sin «gancho»
    expect(aplicarAjustes(SPEC, cuerpo).ok).toBe(true);
    expect(JSON.stringify(cuerpoDeAjustes({ ...a, tam_subtitulos: 100 }))).not.toBe(JSON.stringify(cuerpo));
    expect(JSON.stringify(cuerpoDeAjustes({ ...a, trazo: "mano" }))).not.toBe(JSON.stringify(cuerpo));
    expect(JSON.stringify(cuerpoDeAjustes({ ...a, tipos: ["nota"] }))).toBe(JSON.stringify(cuerpo));
  });
});

// A4 (21-dic): piezas de HyperFrames elegibles en el panel (subtítulo, cierre «sting», gancho «prisma», pantalla partida).
describe("A4: piezas del estilo", () => {
  const CON = { ...SPEC, hook: { words: 4 }, cta: { keyword: "PALABRA", style: "texto" }, look: { caption: { size: 84, anim: "pildora" } } };
  it("se leen del spec; sin gancho, gancho null", () => {
    expect(leerAjustes(CON)).toMatchObject({ anim_subtitulo: "pildora", cierre: "texto", gancho: "ninguna", versus: "tarjetas" });
    expect(leerAjustes({ hook: { anim: "prisma" }, graficos: { versus: "partida" } })).toMatchObject({ gancho: "prisma", versus: "partida" });
  });
  it("se aplican: sting, prisma, partida y barrido; volver a lo de serie quita la clave", () => {
    const r = aplicarAjustes(CON, { cierre: "sting", gancho: "prisma", versus: "partida", anim_subtitulo: "barrido" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.cta).toEqual({ keyword: "PALABRA", style: "sting" });
    expect(r.spec.hook).toEqual({ words: 4, anim: "prisma" });
    expect(r.spec.graficos).toEqual({ cada_s: 8, tipos: ["objeto3d", "nota"], versus: "partida" });
    expect(r.spec.look).toEqual({ caption: { size: 84, anim: "barrido" } });
    const q = aplicarAjustes(r.spec, { gancho: "ninguna", versus: "tarjetas" });
    expect(q.ok && q.spec.hook).toEqual({ words: 4 });
    expect(q.ok && q.spec.graficos).toEqual({ cada_s: 8, tipos: ["objeto3d", "nota"] });
  });
  it("sin cambiar nada no escribe claves nuevas (el reel sale igual)", () => {
    const r = aplicarAjustes(SPEC, cuerpoDeAjustes(leerAjustes(SPEC)));
    expect(r.ok && r.spec.cta).toEqual({ keyword: "PALABRA" });
    expect(r.ok && r.spec.look).toEqual(SPEC.look);
  });
  it("valores raros, o gancho sin gancho en el estilo, no valen", () => {
    const r = aplicarAjustes(SPEC, { cierre: "burbuja", gancho: "prisma", versus: "x", anim_subtitulo: "boom" });
    expect(!r.ok && r.errores.map((e) => e.campo).sort()).toEqual(["anim_subtitulo", "cierre", "gancho", "versus"]);
  });
});

// Auditoría 22-dic (C1): pildora y resalte pintan su propia palabra; con la mezcla «diferencia» saldrían invertidos.
describe("aplicarAjustes con la mezcla", () => {
  it("al pasar a pildora o resalte quita look.caption.mezcla", () => {
    for (const anim of ["pildora", "resalte"]) {
      const r = aplicarAjustes({ ...SPEC, look: { caption: { anim: "pop", mezcla: "diferencia" } } }, { anim_subtitulo: anim });
      expect(r.ok && (r.spec.look as { caption: Record<string, unknown> }).caption).toEqual({ anim });
    }
  });
  it("con otra anim la mezcla se queda", () => {
    const r = aplicarAjustes({ ...SPEC, look: { caption: { anim: "pop", mezcla: "diferencia" } } }, { anim_subtitulo: "fundido" });
    expect(r.ok && (r.spec.look as { caption: Record<string, unknown> }).caption).toEqual({ anim: "fundido", mezcla: "diferencia" });
  });
});

// Auditoría 22-dic (C6): cada opción de los desplegables del panel tiene su texto en es y en en (si no, sale la clave).
describe("textos de los desplegables", () => {
  it("anim, cierre, gancho y versus, en los dos idiomas", async () => {
    const { TEXTOS } = await import("@/i18n/textos");
    const { ANIM_SUBTITULO, ESTILOS_CIERRE, GANCHOS, VERSUS } = await import("@/lib/ajustes-estilo");
    const claves = [...ANIM_SUBTITULO.map((x) => `aj.anim.${x}`), ...ESTILOS_CIERRE.map((x) => `aj.cierre.${x}`), ...GANCHOS.map((x) => `aj.gancho.${x}`), ...VERSUS.map((x) => `aj.versus.${x}`)];
    for (const idioma of ["es", "en"] as const) expect(claves.filter((k) => !(k in TEXTOS[idioma])), idioma).toEqual([]);
  });
});
