// Revisión del 14-dic (F11): alargar el gancho desde el chat no puede tapar los gráficos ni el B-roll ya elegidos. El motor
// descarta lo que empieza antes de que acabe el gancho (engine/graficos.py y broll.py); la app lo mueve justo detrás.
import { describe, it, expect } from "vitest";
import { apartarDelGancho, montajeDeLaHija } from "@/lib/cambiar-edicion";

// Voz seguida de 0 a 10 s (una palabra por segundo): a x1,08, un gancho de 3 s acaba con la palabra que termina en 4 s.
const PALABRAS = Array.from({ length: 10 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 1 }));

describe("apartarDelGancho", () => {
  it("sin gancho, o sin gráficos ni B-roll, no cambia nada", () => {
    const s = { graficos_clip: [{ tipo: "nota", t: 0.5, dur: 2 }] };
    expect(apartarDelGancho(s, PALABRAS)).toEqual(s);
    expect(apartarDelGancho({ hook: { dur: 3 } }, PALABRAS)).toEqual({ hook: { dur: 3 } });
  });
  it("lo que empieza dentro del gancho pasa a justo después (fin del gancho + 0,3 s); lo de después no se toca", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2, dur: 2 }, { tipo: "dato", t: 8, dur: 1.5 }] }, PALABRAS);
    expect(r.graficos_clip).toEqual([{ tipo: "nota", t: 4.3, dur: 2 }, { tipo: "dato", t: 8, dur: 1.5 }]);
  });
  it("si varios caen dentro, solo se mueve el último (el más cerca del final del gancho); y se quita si pisa al siguiente", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, broll_clip: [{ t: 1, dur: 2, archivo: "a" }, { t: 3, dur: 2, archivo: "b" }, { t: 9, dur: 1, archivo: "c" }] }, PALABRAS);
    expect(r.broll_clip).toEqual([{ t: 4.3, dur: 2, archivo: "b" }, { t: 9, dur: 1, archivo: "c" }]);
    const pisa = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 1, dur: 2 }, { tipo: "dato", t: 5, dur: 2 }] }, PALABRAS);
    expect(pisa.graficos_clip).toEqual([{ tipo: "dato", t: 5, dur: 2 }]);
  });
  it("no muta la entrada", () => {
    const s = Object.freeze({ hook: Object.freeze({ dur: 3 }), graficos_clip: Object.freeze([Object.freeze({ tipo: "nota", t: 2, dur: 2 })]) });
    expect(() => apartarDelGancho(s as never, PALABRAS)).not.toThrow();
    expect(s.graficos_clip[0].t).toBe(2);
  });
  // Revisión: el motor mide el gancho en el reloj del Reel con el montaje real (velocidad, cortes y recorte de la hija).
  it("con el montaje, el fin del gancho sale de su velocidad (x1,5: fin 3,05 s de Reel, +0,3 = 3,35 s = 5,025 s de clip)", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2, dur: 2 }] }, PALABRAS, { speed: 1.5, segments: [[0, 10]] });
    expect(r.graficos_clip).toEqual([{ tipo: "nota", t: 5.025, dur: 2 }]);
  });
  it("con el montaje, un corte alarga el gancho en el reloj del clip", () => {
    const r = apartarDelGancho({ hook: { dur: 2 }, graficos_clip: [{ tipo: "nota", t: 0.5, dur: 1 }] }, PALABRAS, { speed: 1, segments: [[0, 1], [3, 10]] });
    expect(r.graficos_clip).toEqual([{ tipo: "nota", t: 4.35, dur: 1 }]);
  });
  it("con el montaje, el recorte decide la primera palabra (el gancho empieza donde empieza el Reel)", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, broll_clip: [{ t: 3, dur: 1, archivo: "a" }] }, PALABRAS, { speed: 1, segments: [[2, 10]] });
    expect(r.broll_clip).toEqual([{ t: 5.35, dur: 1, archivo: "a" }]);
  });
  it("el B-roll movido no cae sobre un gráfico a pantalla completa (lista o golpe) que también se movió", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "lista", t: 2, dur: 2 }], broll_clip: [{ t: 3, dur: 1, archivo: "a" }] }, PALABRAS);
    expect(r.graficos_clip).toEqual([{ tipo: "lista", t: 4.3, dur: 2 }]);
    expect(r.broll_clip).toEqual([{ t: 6.6, dur: 1, archivo: "a" }]);
  });
});

// Segunda revisión: todo se compara en el reloj del Reel, como el motor (dur va en segundos de Reel).
describe("apartarDelGancho en el reloj del Reel", () => {
  const VOZ = Array.from({ length: 20 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 1 }));
  const X125 = { speed: 1.25, segments: [[0, 20]] as [number, number][] };
  it("el movido no cabe si en el Reel no le quedan 1,2 s antes del siguiente (x1,25): se quita y el siguiente se queda", () => {
    // Movido a 3,35 de Reel; el siguiente en 5,6 de clip = 4,48 de Reel < 3,35 + 1,2 + 0,3.
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2, dur: 3 }, { tipo: "dato", t: 5.6, dur: 2 }] }, VOZ, X125);
    expect(r.graficos_clip).toEqual([{ tipo: "dato", t: 5.6, dur: 2 }]);
  });
  it("el B-roll movido empieza tras el gráfico lleno movido, contado en el Reel", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "lista", t: 2, dur: 2 }], broll_clip: [{ t: 3, dur: 1, archivo: "a" }] }, VOZ, X125);
    // Fin del gancho 3,05 de Reel; la lista va a 3,35–5,35 de Reel; el B-roll a 5,65 de Reel = 7,062 de clip (a milésimas, como el motor).
    expect(r.graficos_clip).toEqual([{ tipo: "lista", t: 4.188, dur: 2 }]);
    expect(r.broll_clip).toEqual([{ t: 7.062, dur: 1, archivo: "a" }]);
  });
  it("un gráfico lleno no se mueve encima de un B-roll que ya se veía", () => {
    const s = { hook: { dur: 3 }, graficos_clip: [{ tipo: "lista", t: 2, dur: 2 }], broll_clip: [{ t: 5, dur: 1, archivo: "a" }] };
    const r = apartarDelGancho(s, VOZ, { speed: 1, segments: [[0, 20]] });
    expect(r.graficos_clip).toEqual([]);
    expect(r.broll_clip).toEqual([{ t: 5, dur: 1, archivo: "a" }]);
  });
  it("mueve el de t mayor aunque la lista no venga en orden", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2.5, dur: 1 }, { tipo: "dato", t: 1, dur: 1 }] }, VOZ, { speed: 1, segments: [[0, 20]] });
    expect(r.graficos_clip).toEqual([{ tipo: "nota", t: 3.35, dur: 1 }]);
  });
  it("solo toca lo que el motor quitaría: lo que empieza justo tras el gancho (antes de +0,3) se queda", () => {
    const s = { hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 3.2, dur: 1 }] };
    expect(apartarDelGancho(s, VOZ, { speed: 1, segments: [[0, 20]] })).toEqual(s);
  });
  it("sin palabras en el Reel el motor no pone gancho: no se toca nada", () => {
    const s = { hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 0.5, dur: 1 }] };
    expect(apartarDelGancho(s, VOZ, { speed: 1, segments: [[20.5, 21]] }).graficos_clip).toEqual([{ tipo: "nota", t: 0.5, dur: 1 }]);
  });
});

describe("montajeDeLaHija", () => {
  it("quita los cortes nuevos del montaje de la base y pone la velocidad de la hija", () => {
    expect(montajeDeLaHija({ speed: 1, segments: [[0, 5], [6, 16]] }, [[0, 1], [8, 9], [15, 16]], 1.2)).toEqual({ speed: 1.2, segments: [[1, 5], [6, 8], [9, 15]] });
  });
});

// Duraciones como el motor (graficos.py 1,2–5 s, 3 si falta; broll.py 0,8–4 s, 1,5 si falta).
describe("apartarDelGancho: duraciones como el motor", () => {
  const VOZ = Array.from({ length: 20 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 1 }));
  const M = { speed: 1, segments: [[0, 20]] as [number, number][] };
  it("un golpe sin dur ocupa 3 s: no se mueve encima de un B-roll que se ve 1 s después", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "golpe", t: 2 }], broll_clip: [{ t: 4.35, dur: 1, archivo: "a" }] }, VOZ, M);
    expect(r.graficos_clip).toEqual([]);
  });
  it("una dur fuera de los límites del motor se acota (un gráfico de 0,2 s ocupa 1,2 s)", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2, dur: 0.2 }, { tipo: "dato", t: 4.6, dur: 2 }] }, VOZ, M);
    expect(r.graficos_clip).toEqual([{ tipo: "dato", t: 4.6, dur: 2 }]);
  });
});

// Revisión: el motor (graficos.py) acorta el gráfico anterior si choca con el siguiente, mientras le queden 1,2 s.
describe("apartarDelGancho: el motor acorta el gráfico movido antes de quitarlo", () => {
  const VOZ = Array.from({ length: 20 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 1 }));
  const M = { speed: 1, segments: [[0, 20]] as [number, number][] };
  it("sin dur (3 s) y con otro gráfico a 1,65 s: cabe acortado (el motor lo deja en 1,35 s)", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2 }, { tipo: "dato", t: 5, dur: 2 }] }, VOZ, M);
    expect(r.graficos_clip).toEqual([{ tipo: "nota", t: 3.35 }, { tipo: "dato", t: 5, dur: 2 }]);
  });
  it("un lleno acortado solo ocupa hasta el siguiente: el B-roll movido va justo detrás", () => {
    const r = apartarDelGancho({ hook: { dur: 3 }, graficos_clip: [{ tipo: "lista", t: 2, dur: 4 }, { tipo: "nota", t: 5.2, dur: 1.2 }], broll_clip: [{ t: 2.5, dur: 1, archivo: "a" }] }, VOZ, M);
    expect(r.graficos_clip).toEqual([{ tipo: "lista", t: 3.35, dur: 4 }, { tipo: "nota", t: 5.2, dur: 1.2 }]);
    expect(r.broll_clip).toEqual([{ t: 5.2, dur: 1, archivo: "a" }]);
  });
});

// Menores F11 aparcados (32 §10), hechos el 14-dic noche.
describe("apartarDelGancho sin montaje (F10): estimación con la velocidad de la edición", () => {
  it("a x1,5 el gancho de 3 s acaba con la palabra que termina en 5 s (a x1,08, en 4 s): el gráfico pasa a 5,3", () => {
    const s = { hook: { dur: 3 }, graficos_clip: [{ tipo: "nota", t: 2, dur: 2 }] };
    expect(apartarDelGancho(s, PALABRAS, null, 1.5).graficos_clip).toEqual([{ tipo: "nota", t: 5.3, dur: 2 }]);
    expect(apartarDelGancho(s, PALABRAS, null).graficos_clip).toEqual([{ tipo: "nota", t: 4.3, dur: 2 }]);
  });
});

// Tope del cierre, como el motor (graficos.py: fuera si empieza después de t_cta − 0,2 − 1,2; broll.py: fuera si acaba
// después de t_cta − 0,2). t_cta = m(cta.t); con cta.desde_el_final, fin de la voz − desde, o lo más tarde que lo pondría
// «comenta» (Q5: fin de la voz − 1,4 − lo que dura el cierre). Gancho de 3 s sobre voz desde 0: lo movido va a 3,35.
describe("apartarDelGancho: el tope del cierre", () => {
  const VOZ = Array.from({ length: 20 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 1 }));
  const M = { speed: 1, segments: [[0, 20]] as [number, number][] };
  const nota = [{ tipo: "nota", t: 2, dur: 2 }];
  it("un gráfico que caería a menos de 1,4 s del cierre se quita (el motor lo quitaría); con sitio, se mueve", () => {
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 4.7 }, graficos_clip: nota }, VOZ, M).graficos_clip).toEqual([]);
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 4.8 }, graficos_clip: nota }, VOZ, M).graficos_clip).toEqual([{ tipo: "nota", t: 3.35, dur: 2 }]);
  });
  it("un B-roll que acabaría a menos de 0,2 s del cierre se quita", () => {
    const b = [{ t: 2, dur: 1.5, archivo: "a" }];
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 5 }, broll_clip: b }, VOZ, M).broll_clip).toEqual([]);
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 5.1 }, broll_clip: b }, VOZ, M).broll_clip).toEqual([{ t: 3.35, dur: 1.5, archivo: "a" }]);
  });
  it("el gráfico lleno acortado por el cierre solo ocupa hasta él: el B-roll movido no cabe detrás", () => {
    const s = { hook: { dur: 3 }, cta: { t: 6 }, graficos_clip: [{ tipo: "lista", t: 2, dur: 4 }], broll_clip: [{ t: 2.5, dur: 1, archivo: "a" }] };
    const r = apartarDelGancho(s, VOZ, M);
    expect(r.graficos_clip).toEqual([{ tipo: "lista", t: 3.35, dur: 4 }]);
    expect(r.broll_clip).toEqual([]);
  });
  it("con desde_el_final cuenta lo más tarde que el motor podría ponerlo (Q5 con «comenta»)", () => {
    // Fin de la voz 20: desde_el_final 17 → 3; Q5 → 20 − 1,4 − 2 = 16,6. Vale 16,6: el gráfico se mueve.
    const tarde = { hook: { dur: 3 }, cta: { t: 0, desde_el_final: 17, dm_at: 2 }, graficos_clip: nota };
    expect(apartarDelGancho(tarde, VOZ, M).graficos_clip).toEqual([{ tipo: "nota", t: 3.35, dur: 2 }]);
    // Con un cierre largo (16 s), Q5 no pasa de 2,6 y desde_el_final da 3: no cabe.
    const pronto = { hook: { dur: 3 }, cta: { t: 0, desde_el_final: 17, dm_at: 16 }, graficos_clip: nota };
    expect(apartarDelGancho(pronto, VOZ, M).graficos_clip).toEqual([]);
  });
  // Sin montaje (F10), en el reloj del clip y por arriba: el fin de la voz es el de la última palabra del tramo (10 aquí).
  it("sin montaje (F10) también mira el cierre: con cta.t, tal cual", () => {
    // Gancho de 3 s a x1,08: acaba en 4; lo movido va a 4,3 y necesita 1,2 s antes de t_cta − 0,2.
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 4 }, graficos_clip: nota }, PALABRAS).graficos_clip).toEqual([]);
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 6 }, graficos_clip: nota }, PALABRAS).graficos_clip).toEqual([{ tipo: "nota", t: 4.3, dur: 2 }]);
  });
  it("sin montaje (F10), con desde_el_final cuenta desde la última palabra (y Q5 por arriba)", () => {
    // Fin de la voz 10: desde_el_final 6 → 4; Q5 → 10 − 1,4 − 0 = 8,6. Vale 8,6: se mueve.
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 0, desde_el_final: 6, dm_at: 0 }, graficos_clip: nota }, PALABRAS).graficos_clip).toEqual([{ tipo: "nota", t: 4.3, dur: 2 }]);
    // Con un cierre de 5 s, Q5 da 3,6 y desde_el_final 4: no cabe.
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 0, desde_el_final: 6, dm_at: 5 }, graficos_clip: nota }, PALABRAS).graficos_clip).toEqual([]);
  });
});


describe("apartarDelGancho: sin cierre (revisión adversarial A5)", () => {
  const VOZ = Array.from({ length: 20 }, (_, i) => ({ texto: `p${i}`, inicio: i, fin: i + 1 }));
  const M = { speed: 1, segments: [[0, 20]] as [number, number][] };
  it("con cta.activo false, cta.t no es tope: el gráfico movido se queda", () => {
    const nota = [{ tipo: "nota", t: 2, dur: 2 }];
    expect(apartarDelGancho({ hook: { dur: 3 }, cta: { t: 4.7, activo: false }, graficos_clip: nota }, VOZ, M).graficos_clip).toEqual([{ tipo: "nota", t: 3.35, dur: 2 }]);
  });
});
