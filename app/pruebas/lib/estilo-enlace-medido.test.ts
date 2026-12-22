// Fase 7 · réplica fiel, agente A (diseño 2026-12-20-replica-fiel-design.md): lo que mide el motor analisis_reel entra
// en el spec según el contrato (ritmo, audio.sfx_eventos, audio.musica; manda lo medido), en el prompt y en analisis.json.
import { describe, it, expect } from "vitest";
import { fusionarMedido, fusionarMedidoValido, letraLibre, medidoEnAnalisis, promptEnlace, type Medido, type Analisis } from "@/lib/estilo-enlace";
import { ANIM_SUBTITULO, EJEMPLO_REPLICA, LETRAS_PARECIDAS, TRANSICIONES, validarReplica } from "@/lib/replica";

const MEDIDO: Medido = {
  duracion_s: 12,
  cortes: [
    { t: 2, tipo: "duro", dur_s: 0.033, flash: false },
    { t: 6.07, tipo: "zoom", dur_s: 0.1, flash: false },
    { t: 9.12, tipo: "barrido", dur_s: 0.2, flash: true },
  ],
  zooms: [{ t: 4, escala: 1.3 }],
  flashes: [7.5],
  ritmo: { plano_medio_s: 3, zoom_cada_s: 12, cortes_al_ritmo: false, tipos_corte: { barrido: 0.33, duro: 0.33, zoom: 0.33 }, cortes_en_pulso: 0.33 },
  audio: {
    referencia_db: -23.5,
    golpes: [
      { t: 2.07, tipo: "whoosh", forma: "ascendente", dur_s: 0.37, nivel_db: -20.8, en: "corte" },
      { t: 7, tipo: "click", dur_s: 0.003, nivel_db: -22, en: "palabra_resaltada" },
      { t: 9.8, tipo: "riser", dur_s: 0.53, nivel_db: -21.6, en: null },
    ],
    sfx_eventos: [
      { tipo: "click", en: "palabra_resaltada", frecuencia: 0.67, ganancia_db: 2 },
      { tipo: "whoosh", en: "corte", frecuencia: 0.33, ganancia_db: 3 },
    ],
    musica: { bpm: 120.1, energia: "alta", claridad: 0.73 },
  },
  rafagas: [
    { archivo: "tira_00_2.00s_corte.jpg", t: 2, motivo: "corte", tiempos: [1.833, 1.917, 2, 2.083, 2.167] },
    { archivo: "tira_01_7.00s_subtitulo.jpg", t: 7, motivo: "subtitulo", tiempos: [6.833, 6.917, 7, 7.083, 7.167] },
  ],
};
const SPEC = { brand: { accent: "#FFD400" }, audio: { sfx_gain: 0.8, sfx: "propios", whoosh: false, riser: true } };
const VACIO: Analisis = { copiado: [], aproximado: [], no_copiado: [] };

describe("fusionarMedido", () => {
  it("pone ritmo, sfx_eventos y musica medidos; los tipos de sonido según lo que se oyó (manda lo medido)", () => {
    const s = fusionarMedido(SPEC, MEDIDO);
    expect(s.ritmo).toEqual({ plano_medio_s: 3, zoom_cada_s: 12, cortes_al_ritmo: false, tipos_corte: { barrido: 0.33, duro: 0.33, zoom: 0.33 } });
    expect(s.audio).toEqual({
      sfx_gain: 0.8,
      sfx: "propios",
      sfx_eventos: MEDIDO.audio!.sfx_eventos,
      whoosh: true,
      pop: true, // el click suena con el pop propio
      impact: false,
      riser: false, // Claude lo creía, pero no cae en ningún momento medido
      musica: { bpm: 120.1, energia: "alta", claridad: 0.73 },
    });
    expect(s.brand).toEqual(SPEC.brand);
    expect(SPEC.audio.whoosh).toBe(false); // no toca el spec de entrada
  });

  it("sin golpes ni música deja el audio de Claude; sin audio no crea la clave; sin medida, el spec igual", () => {
    const sinNada: Medido = { ...MEDIDO, audio: { ...MEDIDO.audio!, sfx_eventos: [], musica: null } };
    expect(fusionarMedido(SPEC, sinNada).audio).toEqual(SPEC.audio);
    expect(fusionarMedido({ brand: {} }, { ...MEDIDO, audio: null })).toEqual({ brand: {}, ritmo: expect.any(Object) });
    expect(fusionarMedido(SPEC, null)).toBe(SPEC);
  });
});

describe("fusionarMedido: claridad y fase_s de la música", () => {
  it("copia claridad y fase_s si vienen; sin ellas, solo bpm y energía", () => {
    const conFase: Medido = { ...MEDIDO, audio: { ...MEDIDO.audio!, musica: { bpm: 100, energia: "media", claridad: 0.5, fase_s: 0.21 } } };
    expect((fusionarMedido(SPEC, conFase).audio as Record<string, unknown>).musica).toEqual({ bpm: 100, energia: "media", claridad: 0.5, fase_s: 0.21 });
    const sinNada = { ...MEDIDO, audio: { ...MEDIDO.audio!, musica: { bpm: 100, energia: "media" } } } as unknown as Medido;
    expect((fusionarMedido(SPEC, sinNada).audio as Record<string, unknown>).musica).toEqual({ bpm: 100, energia: "media" });
    const e: string[] = [];
    validarReplica(fusionarMedido(SPEC, conFase), e);
    expect(e).toEqual([]);
  });
});

describe("fusionarMedido: imagen medida sin contar dos veces el marco ni los planos en blanco y negro (revisión A3)", () => {
  const imagen = { brillo: 0.165, contraste: 0.45, saturacion: 0.0275 };
  const video = (spec: Record<string, unknown>) => ((fusionarMedido(spec, { ...MEDIDO, imagen }).look as Record<string, unknown>).video);
  it("sin marco ni planos en b/n, el ratio con la imagen neutra", () => {
    expect(video({})).toEqual({ brightness: 0.5, contrast: 1, saturation: 0.5 });
  });
  it("con franjas negras, brillo y saturación son los de la zona del vídeo (el motor ya dibuja las franjas)", () => {
    expect(video({ marco: { tipo: "franjas", alto: 0.5, color: "#000000" } })).toEqual({ brightness: 1, contrast: 1, saturation: 1 });
    // Franjas blancas: su luz no cuenta como luz del vídeo.
    const blancas = { brillo: 0.33 * 0.5 + 0.5, contraste: 0.45, saturacion: 0.0275 };
    expect((fusionarMedido({ marco: { tipo: "franjas", alto: 0.5, color: "#FFFFFF" } }, { ...MEDIDO, imagen: blancas }).look as Record<string, Record<string, number>>).video.brightness).toBe(1);
  });
  it("con planos en blanco y negro, la saturación medida no manda (se queda la de Claude)", () => {
    expect(video({ look: { planos_bn: 0.5, video: { saturation: 1.2 } } })).toEqual({ brightness: 0.5, contrast: 1, saturation: 1.2 });
  });
});

describe("letraLibre (R5: letra de pago → la libre de la tabla)", () => {
  const resp = (font: unknown) => ({ spec: { look: { font } }, analisis: { copiado: [], aproximado: [], no_copiado: [] } });

  it("una letra de la tabla se cambia por su libre y se apunta en aproximado", () => {
    const r = letraLibre(resp("Proxima Nova"));
    expect(r.spec).toEqual({ look: { font: "Montserrat" } });
    expect((r.analisis as Analisis).aproximado).toEqual([{ que: "Letra Proxima Nova → Montserrat", como: "la del Reel es de pago o de sistema; se usa la libre más parecida", tiempo_s: null }]);
  });

  it("la letra de titulares (font_titulo, P8) también se cambia y se avisa (revisión A2)", () => {
    const r = letraLibre({ spec: { look: { font: "Proxima Nova", font_titulo: "Times New Roman" } }, analisis: { copiado: [], aproximado: [], no_copiado: [] } });
    expect(r.spec).toEqual({ look: { font: "Montserrat", font_titulo: "Tinos" } });
    expect((r.analisis as Analisis).aproximado.map((x) => x.que)).toEqual(["Letra Proxima Nova → Montserrat", "Letra Times New Roman → Tinos"]);
    expect(letraLibre({ spec: { look: { font_titulo: "Times New Roman" } } }).spec).toEqual({ look: { font_titulo: "Tinos" } });
  });

  it("una de la lista, una desconocida o sin letra: igual que llegó", () => {
    for (const f of ["Anton", "Comic Papyrus", undefined, 3]) expect(letraLibre(resp(f))).toEqual(resp(f));
    expect(letraLibre({ spec: null })).toEqual({ spec: null });
  });
});

describe("fusionarMedidoValido (costura análisis → contrato)", () => {
  it("lo medido de un motor bueno cumple el contrato tal cual", () => {
    const r = fusionarMedidoValido(SPEC, MEDIDO);
    const e: string[] = [];
    validarReplica(r.spec, e);
    expect(e).toEqual([]);
    expect(r).toEqual({ spec: fusionarMedido(SPEC, MEDIDO), quitado: [] });
  });

  it("lo medido fuera de rango no entra y se dice qué se quitó; lo de Claude se queda", () => {
    const malo: Medido = {
      ...MEDIDO,
      ritmo: { plano_medio_s: 45, zoom_cada_s: 90, cortes_al_ritmo: false },
      audio: { ...MEDIDO.audio!, musica: { bpm: 300, energia: "alta", claridad: 0.5 } },
    };
    const r = fusionarMedidoValido(SPEC, malo);
    const e: string[] = [];
    validarReplica(r.spec, e);
    expect(e).toEqual([]);
    expect(r.spec.ritmo).toEqual({ cortes_al_ritmo: false });
    expect(r.spec.audio).toEqual(expect.objectContaining({ sfx_gain: 0.8, sfx: "propios", sfx_eventos: MEDIDO.audio!.sfx_eventos }));
    expect((r.spec.audio as Record<string, unknown>).musica).toBeUndefined();
    expect(r.quitado).toEqual(["ritmo.plano_medio_s", "ritmo.zoom_cada_s", "audio.musica"]);
  });
});

describe("vocabulario nuevo en el prompt (R4–R6)", () => {
  const p = promptEnlace({ url: "https://www.instagram.com/reel/X/", duracion: 12, cambios: [], silencios: [], palabras: [], fotogramas: [], carpetaFotogramas: "/r/fotogramas" });
  it("nombra todas las animaciones de subtítulo y transiciones que acepta el editor", () => {
    for (const a of ANIM_SUBTITULO) expect(p).toContain(a);
    for (const t of TRANSICIONES) expect(p).toContain(t);
  });
  it("el color del subtítulo y el de resaltado pueden ser #RRGGBB, y el ejemplo lo enseña", () => {
    expect(p).toMatch(/resaltado_color/);
    expect(EJEMPLO_REPLICA.look.caption.color).toMatch(/^#[0-9A-F]{6}$/);
    expect(EJEMPLO_REPLICA.look.caption.resaltado_color).toMatch(/^#[0-9A-F]{6}$/);
  });
});

describe("medidoEnAnalisis", () => {
  it("lo medido va a copiado y la música (que no se copia) a aproximado con su bpm", () => {
    const a = medidoEnAnalisis(MEDIDO, null, VACIO);
    expect(a.copiado.map((p) => p.que)).toEqual([
      "Ritmo medido: un plano cada 3 s (1 duro, 1 zoom, 1 barrido), un zoom cada 12 s",
      "Efectos de sonido medidos: 1 whoosh, 1 click, en los mismos tipos de momento (con sonidos propios de licencia libre)",
    ]);
    expect(a.aproximado).toEqual([expect.objectContaining({ que: "Música: 120.1 bpm, energía alta", como: expect.stringMatching(/no se copia/) })]);
  });

  it("lo que no se pudo medir queda en aproximado con cómo se suple", () => {
    expect(medidoEnAnalisis(null, "El motor se cerró", VACIO).aproximado[0]).toMatchObject({ que: "Ritmo, sonidos y música sin medir (El motor se cerró)", como: expect.any(String) });
    expect(medidoEnAnalisis({ ...MEDIDO, audio: null }, null, VACIO).aproximado[0].que).toMatch(/no tiene audio/);
    const sinPulso = medidoEnAnalisis({ ...MEDIDO, audio: { ...MEDIDO.audio!, musica: null, golpes: [] } }, null, VACIO);
    expect(sinPulso.aproximado.map((p) => p.que)).toEqual(["Efectos de sonido: no se oyó ninguno claro", "Música: sin pulso claro que medir"]);
  });

  it("nunca pasa de 30 puntos por lista (si no, origenDeEstilo daría el análisis por roto)", () => {
    const lleno: Analisis = { ...VACIO, copiado: Array.from({ length: 30 }, (_, i) => ({ que: `p${i}`, tiempo_s: null })) };
    expect(medidoEnAnalisis(MEDIDO, null, lleno).copiado).toHaveLength(30);
  });
});

describe("promptEnlace con lo medido", () => {
  const datos = { url: "https://www.instagram.com/reel/X/", duracion: 12, cambios: [2, 6.07, 9.12], silencios: [], palabras: [], fotogramas: [], carpetaFotogramas: "/r/fotogramas" };

  it("da cortes con su tipo, flashes, zooms, golpes con su momento, música y las tiras de ráfaga", () => {
    const p = promptEnlace({ ...datos, medido: MEDIDO, carpetaRafagas: "/r/rafagas" });
    expect(p).toContain("Cortes (segundo y tipo): 2.00 duro, 6.07 zoom, 9.12 barrido con flash");
    expect(p).toContain("Flashes que NO son cortes: 7.50");
    expect(p).toContain("Zooms dentro del mismo plano: 4.00 (×1.3)");
    expect(p).toContain("2.07 whoosh ascendente (corte), 7.00 click (palabra_resaltada), 9.80 riser");
    expect(p).toContain("Música: 120.1 bpm, energía alta");
    expect(p).toContain("Ráfagas en /r/rafagas");
    expect(p).toContain("tira_01_7.00s_subtitulo.jpg — cambio de subtítulo en 7.00 s (6.83–7.17 s)");
    expect(p).toContain("Ritmo: un plano cada 3 s, un zoom cada 12 s, tipos de corte: barrido 33 %, duro 33 %, zoom 33 %;");
    expect(p).toMatch(/ritmo, audio\.sfx_eventos y audio\.musica los pone la app/);
    expect(p).not.toContain("posibles whooshes");
  });

  it("no se contradice con look.video: lo medido lo pone la app y Claude, solo sin imagen medida (revisión A5)", () => {
    expect(promptEnlace({ ...datos, medido: { ...MEDIDO, imagen: { brillo: 0.33, contraste: 0.45, saturacion: 0.055 } } })).toContain("la app pone look.video brightness, contrast y saturation");
    const p = promptEnlace(datos);
    expect(p).toContain("video (degradado, viñeta, grano; contraste, saturación y brillo solo si no hay imagen medida)");
    expect(p).not.toContain("video (contraste, saturación, degradado, viñeta, grano)");
  });

  it("lleva la tabla de letras parecidas y pide apuntar «letra X → Y» en aproximado", () => {
    const p = promptEnlace(datos);
    for (const [pago, libre] of Object.entries(LETRAS_PARECIDAS)) expect(p).toContain(`${pago} → ${libre}`);
    expect(p).toMatch(/aproximado.*«letra X → Y»/);
  });

  it("sin medida sigue como antes", () => {
    const p = promptEnlace({ ...datos, golpes: [2] });
    expect(p).toContain("posibles whooshes): 2.00");
    expect(p).not.toContain("Ráfagas");
    expect(p).not.toMatch(/los pone la app/);
  });
});

describe("contrato común: caption.resaltado_frecuencia", () => {
  const errores = (spec: Record<string, unknown>) => {
    const e: string[] = [];
    validarReplica(spec, e);
    return e;
  };

  it("fusionarMedido copia resaltado_frecuencia al mismo objeto que resaltado_color; null o sin medir, no toca nada", () => {
    const conCaption = { ...SPEC, look: { font: "Anton", caption: { resaltado_color: "#FFD400" } } };
    const s = fusionarMedido(conCaption, { ...MEDIDO, resaltado_frecuencia: 0.25 });
    expect(s.look).toEqual({ font: "Anton", caption: { resaltado_color: "#FFD400", resaltado_frecuencia: 0.25 } });
    expect(conCaption.look.caption).toEqual({ resaltado_color: "#FFD400" }); // no toca el de entrada
    expect(fusionarMedido(SPEC, { ...MEDIDO, resaltado_frecuencia: 0 }).look).toEqual({ caption: { resaltado_frecuencia: 0 } });
    expect(fusionarMedido(conCaption, { ...MEDIDO, resaltado_frecuencia: null }).look).toEqual(conCaption.look);
    expect(fusionarMedido(SPEC, MEDIDO).look).toBeUndefined();
  });

  it("resaltado_frecuencia: número de 0 a 1; fuera de rango no vale y fusionarMedidoValido lo quita", () => {
    expect(errores({ look: { caption: { resaltado_frecuencia: 0.4 } } })).toEqual([]);
    for (const v of [1.2, -0.1, "0.4"]) expect(errores({ look: { caption: { resaltado_frecuencia: v } } }).join(" ")).toContain("look.caption.resaltado_frecuencia");
    const r = fusionarMedidoValido({ ...SPEC, look: { caption: { size: 80 } } }, { ...MEDIDO, resaltado_frecuencia: 3 });
    expect(r.quitado).toContain("look.caption.resaltado_frecuencia");
    expect(r.spec.look).toEqual({ caption: { size: 80 } });
  });
});
