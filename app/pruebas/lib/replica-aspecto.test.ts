// Fase 7 · R4/R5/R6 (diseño 2026-12-20-replica-fiel): color libre del subtítulo, letras nuevas y piezas nuevas de HyperFrames.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ANIM_SUBTITULO, FUENTES, LETRAS_PARECIDAS, TRANSICIONES, esErrorDeReplica, letraParecida, sanearReplica, validarReplica } from "@/lib/replica";
import { validarSpecCopiado } from "@/lib/spec-reelkit";

const errores = (spec: Record<string, unknown>) => {
  const e: string[] = [];
  validarReplica(spec, e);
  return e;
};

describe("R4: color libre del subtítulo", () => {
  it("admite ink, white y #RRGGBB, y resaltado_color #RRGGBB", () => {
    for (const color of ["ink", "white", "#FFD400", "#1a2b3c"]) expect(errores({ look: { caption: { color } } })).toEqual([]);
    expect(errores({ look: { caption: { color: "#FFFFFF", resaltado_color: "#E11D48" } } })).toEqual([]);
  });

  it("rechaza lo que no es un hex de 6", () => {
    for (const color of ["#FFF", "#FFD4000", "FFD400", "red", "#GG0000", "rgb(0,0,0)", "#FFD400;", 3]) {
      expect(errores({ look: { caption: { color } } })).toEqual([expect.stringMatching(/^«look\.caption\.color» tiene que ser/)]);
    }
    for (const resaltado_color of ["ink", "#fff", "#12345", "</style>"]) {
      expect(errores({ look: { caption: { resaltado_color } } })).toEqual([expect.stringMatching(/^«look\.caption\.resaltado_color» tiene que ser un color #RRGGBB/)]);
    }
  });

  it("sanear quita solo el color que no vale", () => {
    const { spec, quitado } = sanearReplica({ look: { caption: { color: "#ABC", resaltado_color: "#00FF00", size: 80 } } });
    expect(quitado).toEqual(["look.caption.color"]);
    expect(spec.look).toEqual({ caption: { resaltado_color: "#00FF00", size: 80 } });
  });
});

describe("R5: letras nuevas", () => {
  it("las 13 de antes siguen, en su orden, y las nuevas van detrás", () => {
    expect(FUENTES.slice(0, 13)).toEqual(["Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "Poppins", "Roboto", "Open Sans", "Source Sans 3", "Playfair Display", "EB Garamond"]);
    expect(FUENTES.length).toBeGreaterThanOrEqual(30);
    for (const f of ["Bebas Neue", "Anton", "Barlow Condensed", "Kanit", "Bangers", "DM Sans", "TikTok Sans"]) expect(errores({ look: { font: f } })).toEqual([]);
    expect(new Set(FUENTES).size).toBe(FUENTES.length);
  });

  it("la tabla de parecidas solo apunta a letras de la lista y no pisa ninguna", () => {
    for (const [pago, libre] of Object.entries(LETRAS_PARECIDAS)) {
      expect(FUENTES).toContain(libre);
      expect(FUENTES as readonly string[]).not.toContain(pago);
    }
    expect(letraParecida("Proxima Nova")).toBe("Montserrat");
    expect(letraParecida("  the bold font ")).toBe("Anton");
    expect(letraParecida("bebas neue")).toBe("Bebas Neue"); // una de la lista vale tal cual
    expect(letraParecida("Comic Sans")).toBeNull();
  });
});

describe("R6: piezas nuevas", () => {
  it("animaciones y transiciones nuevas, sin perder las de antes", () => {
    for (const a of ["pop", "rise", "type", "none", "barrido", "golpe", "pildora", "resalte", "maquina", "crece", "rebote", "enfoque"]) {
      expect(ANIM_SUBTITULO).toContain(a);
      expect(errores({ look: { caption: { anim: a } } })).toEqual([]);
    }
    for (const t of ["zoom_blur", "flash", "whip", "glitch", "shake", "wipe", "whip_pan", "zoom_through", "zoom_punch", "flash_blanco", "desenfoque_mov"]) {
      expect(TRANSICIONES).toContain(t);
      expect(errores({ transitions: { kinds: [t], intro: t } })).toEqual([]);
    }
    expect(errores({ look: { caption: { anim: "bailar" } } })).toHaveLength(1);
  });

  it("un spec válido de antes sigue igual al sanear", () => {
    const viejo = { look: { font: "Oswald", caption: { color: "white", anim: "golpe", size: 90 } }, transitions: { kinds: ["wipe", "flash"], every: 2 } };
    expect(errores(viejo)).toEqual([]);
    expect(sanearReplica(viejo)).toEqual({ spec: viejo, quitado: [] });
  });
});

describe("Contrato Fase 7: ritmo, audio.sfx_eventos y audio.musica (los escriben el análisis y los sonidos)", () => {
  const RITMO = { plano_medio_s: 1.8, zoom_cada_s: 4, cortes_al_ritmo: false, tipos_corte: { duro: 0.7, zoom: 0.2, barrido: 0.05, fundido: 0.05 } };
  const EVENTOS = [{ tipo: "whoosh", en: "corte", frecuencia: 0.8, ganancia_db: -12 }, { tipo: "pop", en: "palabra_resaltada", frecuencia: 1 }];
  const MUSICA = { bpm: 120, energia: "alta", claridad: 0.7, fase_s: 0.31 };
  // Sobre el estilo de serie, como en spec-reelkit.test.ts (su audio ya trae claves; se le suman las nuevas).
  const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
  const validar = (cambios: Record<string, any>) => {
    const spec = { ...DE_SERIE, ...cambios, audio: { ...DE_SERIE.audio, ...cambios.audio } };
    const r = validarSpecCopiado(spec);
    return r.ok ? [] : r.errores;
  };

  it("un spec con los tres pasa el validador de estilos copiados y el de réplica", () => {
    const spec = { ritmo: RITMO, audio: { sfx: "propios", sfx_eventos: EVENTOS, musica: MUSICA } };
    expect(errores(spec)).toEqual([]);
    expect(validar(spec)).toEqual([]);
    expect(validar({ audio: { musica: { bpm: 90, energia: "baja" } } })).toEqual([]);
  });

  it.each([
    [{ ritmo: { plano_medio_s: 0 } }, "«ritmo.plano_medio_s»"],
    [{ ritmo: { zoom_cada_s: "4" } }, "«ritmo.zoom_cada_s»"],
    [{ ritmo: { cortes_al_ritmo: 1 } }, "«ritmo.cortes_al_ritmo»"],
    [{ ritmo: { tipos_corte: { duro: 1.2 } } }, "«ritmo.tipos_corte»"],
    [{ ritmo: { tipos_corte: { salto: 0.5 } } }, "«ritmo.tipos_corte»"],
    [{ ritmo: { tempo: 3 } }, "«ritmo.tempo»"],
    [{ ritmo: [] }, "«ritmo»"],
    [{ audio: { sfx_eventos: [{ tipo: "boom", en: "corte", frecuencia: 1 }] } }, "«audio.sfx_eventos»"],
    [{ audio: { sfx_eventos: [{ tipo: "pop", en: "nunca", frecuencia: 1 }] } }, "«audio.sfx_eventos»"],
    [{ audio: { sfx_eventos: [{ tipo: "pop", en: "corte", frecuencia: 1.5 }] } }, "«audio.sfx_eventos»"],
    [{ audio: { sfx_eventos: [{ tipo: "pop", en: "corte", frecuencia: 1, ganancia_db: 20 }] } }, "«audio.sfx_eventos»"],
    [{ audio: { sfx_eventos: [{ tipo: "pop", en: "corte", frecuencia: 1, archivo: "x.wav" }] } }, "«audio.sfx_eventos»"],
    [{ audio: { sfx_eventos: "pop" } }, "«audio.sfx_eventos»"],
    [{ audio: { musica: { bpm: 500, energia: "alta" } } }, "«audio.musica.bpm»"],
    [{ audio: { musica: { bpm: 120, energia: "fuerte" } } }, "«audio.musica.energia»"],
    [{ audio: { musica: { bpm: 120, energia: "media", fase_s: "0" } } }, "«audio.musica.fase_s»"],
    [{ audio: { musica: { bpm: 120, energia: "media", src: "https://x" } } }, "«audio.musica.src»"],
  ])("rechaza %j", (spec, prefijo) => {
    const e = errores(spec as Record<string, unknown>);
    expect(e.length).toBeGreaterThan(0);
    expect(e.every((x) => x.startsWith(prefijo))).toBe(true);
    expect(e.every(esErrorDeReplica)).toBe(true);
  });

  it("sanear quita solo lo que no vale", () => {
    const { spec, quitado } = sanearReplica({
      ritmo: { ...RITMO, plano_medio_s: -1 },
      audio: { sfx: "propios", sfx_eventos: [EVENTOS[0], { tipo: "boom", en: "corte", frecuencia: 1 }], musica: { bpm: 120, energia: "x" } },
    });
    expect(quitado).toEqual(["ritmo.plano_medio_s", "audio.sfx_eventos", "audio.musica"]);
    expect(spec).toEqual({ ritmo: { zoom_cada_s: 4, cortes_al_ritmo: false, tipos_corte: RITMO.tipos_corte }, audio: { sfx: "propios", sfx_eventos: [EVENTOS[0]] } });
  });
});
