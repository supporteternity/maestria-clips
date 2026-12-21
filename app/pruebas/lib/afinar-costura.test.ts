// Fase 7 · costura D (Afinar) con A (analisis_reel) y C (contrato del spec): un spec hecho con lo que de verdad escribe
// motores/analisis_reel (pasado por fusionarMedido) recibe cambios de Afinar, y lo que entra lo acepta validarSpecCopiado.
import { describe, it, expect } from "vitest";
import { aplicarCambios, promptAfinar, RUTAS_POR_ASPECTO } from "@/lib/afinar-estilo";
import { fusionarMedido, type Medido } from "@/lib/estilo-enlace";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { ASPECTOS, type Aspecto, type Parecido } from "@/lib/parecido";

const BASE = {
  brand: { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" },
  captions: { max_words: 3 },
  scenes: [],
  cta: { keyword: "PALABRA", label: "Comenta:", desde_el_final: 3 },
  look: { caption: { size: 80, y: 1500 } },
  audio: { sfx_gain: 0.7 },
  modo: "identico",
};

// La forma de datos de motores/analisis_reel/ejecutar.py (ritmo(), sfx_eventos(), musica).
const medido = (ritmo: Medido["ritmo"]): Medido => ({
  duracion_s: 30,
  cortes: [{ t: 2, tipo: "duro", dur_s: 0, flash: false }],
  zooms: [{ t: 5, escala: 1.12 }],
  flashes: [],
  ritmo,
  audio: {
    referencia_db: -20,
    golpes: [{ t: 2, tipo: "whoosh", dur_s: 0.3, nivel_db: -24, en: "corte" }],
    sfx_eventos: [{ tipo: "whoosh", en: "corte", frecuencia: 0.8, ganancia_db: -4 }, { tipo: "click", en: "palabra_resaltada", frecuencia: 0.3, ganancia_db: -10 }],
    musica: { bpm: 122.5, energia: "alta", claridad: 0.7 },
  },
  rafagas: [],
});
const MEDIDO = medido({ plano_medio_s: 1.8, zoom_cada_s: 6, cortes_al_ritmo: true, tipos_corte: { duro: 0.7, zoom: 0.3 }, cortes_en_pulso: 0.8 });
const SPEC = fusionarMedido(BASE, MEDIDO);

const errores = (s: unknown) => {
  const r = validarSpecCopiado(s);
  return r.ok ? [] : r.errores;
};

/** Un valor que C acepta en cada ruta de RUTAS_POR_ASPECTO. */
const VALIDO: Record<string, unknown> = {
  "ritmo.cortes_al_ritmo": false,
  "ritmo.plano_medio_s": 1.2,
  "ritmo.zoom_cada_s": 4,
  "ritmo.tipos_corte": { duro: 0.8, barrido: 0.2 },
  transitions: { kinds: ["whip"], intro: null, every: 2 },
  "look.caption": { size: 90, y: 1200, color: "#FFCC00" },
  "look.font": "Anton",
  "captions.max_words": 2,
  "look.video": { contrast: 1.1 },
  "look.caption.color": "#FFCC00",
  audio: { sfx_gain: 0.7, sfx: "propios", sfx_eventos: [{ tipo: "pop", en: "zoom", frecuencia: 0.5 }], musica: { bpm: 120, energia: "media" } },
  "presenter.auto": { every: 2, zoom: 1.2 },
  "presenter.camara": "punch_in",
};

describe("Afinar sobre un spec medido por analisis_reel", () => {
  it("el spec de partida (analisis_reel → fusionarMedido) ya lo acepta el contrato", () => {
    expect(errores(SPEC)).toEqual([]);
  });

  it.each(ASPECTOS)("cada ruta del aspecto %s admite un valor que C acepta", (aspecto) => {
    for (const ruta of RUTAS_POR_ASPECTO[aspecto]) {
      expect(VALIDO[ruta], ruta).toBeDefined();
      const r = aplicarCambios(SPEC, { [ruta]: VALIDO[ruta] }, [aspecto]);
      expect(r.cambiados, ruta).toEqual([ruta]);
      expect(errores(r.spec)).toEqual([]);
    }
  });

  it("sonidos: audio.sfx_eventos y audio.musica válidos entran; los que C rechaza, no", () => {
    const r = aplicarCambios(SPEC, {
      "audio.sfx_eventos": [{ tipo: "impact", en: "gancho", frecuencia: 1, ganancia_db: 0 }],
      "audio.musica": { bpm: 95, energia: "baja" },
    }, ["sonidos"]);
    expect(r.cambiados).toEqual(["audio.sfx_eventos", "audio.musica"]);
    const malos = aplicarCambios(SPEC, {
      "audio.sfx_eventos": [{ tipo: "boom", en: "corte", frecuencia: 0.5 }],
      "audio.musica": { bpm: 300, energia: "alta" },
      "audio.sfx_gain": 3,
    }, ["sonidos"]);
    expect(malos.cambiados).toEqual([]);
    expect(malos.spec).toEqual(SPEC);
  });

  it("un valor roto que ya traía el spec se puede arreglar, y no da paso a otro roto", () => {
    // Un reel de 60 s sin cortes: analisis_reel escribe plano_medio_s = 60 (C admite hasta 30).
    const roto = fusionarMedido(BASE, medido({ plano_medio_s: 60, cortes_al_ritmo: false }));
    expect(errores(roto).length).toBe(1);
    const r = aplicarCambios(roto, { "ritmo.plano_medio_s": 20, "ritmo.cortes_al_ritmo": "si", "ritmo.zoom_cada_s": 99 }, ["ritmo"]);
    expect(r.cambiados).toEqual(["ritmo.plano_medio_s"]);
    expect(r.descartados).toEqual(["ritmo.cortes_al_ritmo", "ritmo.zoom_cada_s"]);
    expect(errores(r.spec)).toEqual([]);
    const bien = aplicarCambios(roto, { "ritmo.cortes_al_ritmo": true }, ["ritmo"]);
    expect(bien.cambiados).toEqual(["ritmo.cortes_al_ritmo"]);
  });

  it("el prompt de sonidos y de ritmo dice las claves y valores del contrato de la Fase 7", () => {
    const parecido = (a: Aspecto) => ({
      nota: 50, por_aspecto: { ritmo: 90, subtitulos: 90, color: 90, sonidos: 90, zooms: 90, [a]: 30 }, afinable: [a], cuenta_color: true,
      medidas: { referencia: { duracion_s: 30 }, render: { duracion_s: 30 } }, desde: "video", calculado_en: "2026-12-20T10:00:00Z",
    }) as unknown as Parecido;
    const sonidos = promptAfinar(BASE, parecido("sonidos")) // sin nada medido: el prompt tiene que decir el vocabulario;
    for (const t of ["sfx_eventos", "whoosh", "click", "palabra_resaltada", "frecuencia", "ganancia_db", "musica", "bpm", "energia"]) expect(sonidos).toContain(t);
    const ritmo = promptAfinar(BASE, parecido("ritmo"));
    expect(ritmo).toContain("cortes_al_ritmo");
    const ofrece = (p: string) => p.split("\n").find((l) => l.startsWith("Cambia SOLO"))!;
    expect(ofrece(ritmo)).toBe("Cambia SOLO estas rutas (o claves dentro de ellas): ritmo.cortes_al_ritmo, ritmo.plano_medio_s, ritmo.zoom_cada_s, ritmo.tipos_corte, transitions.");
    expect(ritmo).toMatch(/plano_medio_s \(/);
    expect(ritmo).toMatch(/zoom_cada_s \(/);
    expect(ritmo).toMatch(/tipos_corte: \{ duro, zoom, barrido, fundido \}/);
    const zooms = promptAfinar(BASE, parecido("zooms"));
    expect(ofrece(zooms)).toBe("Cambia SOLO estas rutas (o claves dentro de ellas): presenter.auto, presenter.camara.");
    expect(zooms).not.toContain("zoom_cada_s:");
  });
});
