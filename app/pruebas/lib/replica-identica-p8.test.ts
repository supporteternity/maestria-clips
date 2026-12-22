// Réplica idéntica P8 (diseño 2026-12-22-replica-identica, «Fidelidad visual»): grosores, tamaño, letra de titulares,
// imagen medida, caja/contorno/sombra de rótulo y gancho, peso de la clave, mezcla, fundido, zooms puntuales y sin acento.
// Mismas listas y rangos que motores/reelkit/kit/engine/estilo.py (leer_fidelidad); test_replica_identica_p8 las compara.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ANIM_SUBTITULO, EJEMPLO_REPLICA, FUENTES, LETRAS_PARECIDAS, PESOS, esErrorDeReplica, letraParecida, sanearReplica, validarReplica, videoMedido } from "@/lib/replica";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { fusionarMedido, medidoEnAnalisis, promptEnlace, type Medido } from "@/lib/estilo-enlace";

const errores = (spec: Record<string, unknown>) => {
  const e: string[] = [];
  validarReplica(spec, e);
  return e;
};
const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));

const BUENO = {
  look: {
    font: "Inter", font_titulo: "Crimson Pro",
    caption: { size: 24, weight: 500, weight_clave: 900, mezcla: "diferencia", anim: "fundido", fundido_s: 0.05 },
    video: { brightness: 0.5, contrast: 1.6, saturation: 1.8 },
  },
  hook: { style: "box", fondo_color: "#FF0055", contorno: 12, contorno_color: "#000000", sombra: "ninguna" },
  rotulo: { size: 24, fondo: "caja", fondo_color: "#111111", contorno: 0, contorno_color: "#FFFFFF", sombra: "ninguna" },
  presenter: { zooms: [{ en_frac: 0, zoom: 1 }, { en_frac: 1, zoom: 1.5 }] },
};

describe("P8 en validarReplica", () => {
  it("acepta lo bueno, en los bordes de cada rango", () => {
    expect(PESOS).toEqual([400, 500, 600, 700, 800, 900]);
    expect(ANIM_SUBTITULO).toContain("fundido");
    expect(errores(BUENO)).toEqual([]);
  });

  it("rechaza lo malo, clave a clave, y todo se puede quitar", () => {
    const e = errores({
      look: { font_titulo: "Helvetica", caption: { size: 23, weight: 550, weight_clave: 1000, mezcla: "multiply", fundido_s: 0.5 }, video: { brightness: 1.4, contrast: 0.5, saturation: 1.9 } },
      hook: { fondo_color: "rojo", contorno: 13, contorno_color: 1, sombra: "x" },
      rotulo: { size: 121, fondo_color: "#12345", contorno: 1.5 },
      presenter: { zooms: [{ en_frac: 1.2, zoom: 1.3 }] },
    });
    for (const k of ["look.font_titulo", "look.caption.size", "look.caption.weight", "look.caption.weight_clave", "look.caption.mezcla", "look.caption.fundido_s", "look.video.brightness", "look.video.contrast", "look.video.saturation", "hook.fondo_color", "hook.contorno", "hook.contorno_color", "hook.sombra", "rotulo.size", "rotulo.fondo_color", "rotulo.contorno", "presenter.zooms"]) {
      expect(e.join("\n")).toContain(`«${k}»`);
    }
    expect(e.every(esErrorDeReplica)).toBe(true);
    for (const z of [[], [{ en_frac: 0.5 }], [{ en_frac: 0.5, zoom: 1.2, x: 1 }], Array.from({ length: 9 }, () => ({ en_frac: 0.5, zoom: 1.2 })), "x"]) {
      expect(errores({ presenter: { zooms: z } }), JSON.stringify(z)).toHaveLength(1);
    }
  });

  it("la mezcla «diferencia» no va con pildora ni resalte, que pintan su palabra dicha (revisión H1)", () => {
    for (const anim of ANIM_SUBTITULO) {
      const spec = { look: { caption: { anim, mezcla: "diferencia" } } };
      const conPalabraPropia = anim === "pildora" || anim === "resalte";
      expect(errores(spec).join("\n").includes("«look.caption.mezcla»"), anim).toBe(conPalabraPropia);
      const s = sanearReplica(spec);
      expect(s.quitado, anim).toEqual(conPalabraPropia ? ["look.caption.mezcla"] : []);
      expect((s.spec.look as { caption: Record<string, unknown> }).caption.mezcla, anim).toBe(conPalabraPropia ? undefined : "diferencia");
    }
  });

  it("sanear quita solo lo que no vale", () => {
    const { spec, quitado } = sanearReplica({ look: { font_titulo: "Comic Sans", caption: { weight: 500, mezcla: "x" } }, presenter: { auto: { every: 2 }, zooms: [{ en_frac: 2, zoom: 1 }] } });
    expect(quitado.sort()).toEqual(["look.caption.mezcla", "look.font_titulo", "presenter.zooms"]);
    expect(spec).toEqual({ look: { caption: { weight: 500 } }, presenter: { auto: { every: 2 } } });
  });
});

describe("P8 en el spec copiado", () => {
  it("brand.accent null vale (el reel sin acento); los demás colores siguen siendo #rrggbb", () => {
    const ok = validarSpecCopiado({ ...DE_SERIE, ...BUENO, brand: { ...DE_SERIE.brand, accent: null } });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const mal = validarSpecCopiado({ ...DE_SERIE, brand: { ...DE_SERIE.brand, accent: null, good: null } });
    expect(mal.ok).toBe(false);
    expect(mal.ok ? [] : mal.errores).toEqual(["«brand.good» tiene que ser un color #rrggbb."]);
  });

  it("presenter.zooms entra en el spec copiado (face se va)", () => {
    const r = validarSpecCopiado({ ...DE_SERIE, presenter: { face: [540, 600], zooms: [{ en_frac: 0.5, zoom: 1.2 }] } });
    expect(r.ok && r.spec.presenter).toEqual({ zooms: [{ en_frac: 0.5, zoom: 1.2 }] });
  });
});

describe("P8 letras", () => {
  it("Times, Crimson y SF Pro Display van a sus libres; TikTok Sans está en la lista", () => {
    expect(letraParecida("Times")).toBe("Tinos");
    expect(letraParecida("Crimson Text")).toBe("Crimson Pro");
    expect(letraParecida("SF Pro Display")).toBe("Inter Tight");
    expect(letraParecida("tiktok sans")).toBe("TikTok Sans");
    expect(Object.values(LETRAS_PARECIDAS).every((f) => (FUENTES as readonly string[]).includes(f))).toBe(true);
  });

  it("el prompt y spec.md dan la lista entera (antes spec.md solo las 13 primeras: TikTok Sans acababa en Inter)", () => {
    const p = promptEnlace({ url: "https://www.instagram.com/reel/X/", duracion: 12, cambios: [], silencios: [], palabras: [], fotogramas: [], carpetaFotogramas: "/r/fotogramas" });
    expect(p).toContain(`una de ${FUENTES.join(", ")}.`);
    const md = fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/kit/skill/reel-maestria/references/spec.md"), "utf8");
    const linea = md.split("\n").find((l) => l.startsWith("| `look.font` |")) ?? "";
    for (const f of FUENTES) expect(linea, f).toContain(f);
  });
});

describe("P8 el análisis sabe cuándo ponerlas", () => {
  it("el ejemplo lleva una de cada y el prompt dice cuándo", () => {
    expect(errores(EJEMPLO_REPLICA as unknown as Record<string, unknown>)).toEqual([]);
    expect(EJEMPLO_REPLICA).toMatchObject({ look: { font_titulo: expect.any(String), caption: { weight_clave: 900, mezcla: "diferencia", anim: "fundido", fundido_s: expect.any(Number) } }, presenter: { zooms: [expect.any(Object)] }, hook: { fondo_color: expect.any(String), sombra: "ninguna" }, rotulo: { fondo_color: expect.any(String), contorno: expect.any(Number) } });
    const p = promptEnlace({ url: "https://www.instagram.com/reel/X/", duracion: 12, cambios: [], silencios: [], palabras: [], fotogramas: [], carpetaFotogramas: "/r/fotogramas" });
    for (const k of ["look.font_titulo", "look.caption.weight", "look.caption.mezcla", 'look.caption.anim "fundido"', "rotulo y hook: fondo_color", "presenter.zooms", "brand.accent: null"]) expect(p).toContain(`- ${k}`);
  });
});

describe("P8 imagen medida", () => {
  const MEDIDO: Medido = { duracion_s: 4, cortes: [], zooms: [], flashes: [], ritmo: { plano_medio_s: 2, cortes_al_ritmo: false }, audio: null, rafagas: [], imagen: { brillo: 0.165, contraste: 0.9, saturacion: 0 } };

  it("videoMedido: la mediana de los reels da 1 y lo de fuera se queda en el rango", () => {
    expect(videoMedido({ brillo: 0.33, contraste: 0.45, saturacion: 0.055 })).toEqual({ brightness: 1, contrast: 1, saturation: 1 });
    expect(videoMedido({ brillo: 0.165, contraste: 0.9, saturacion: 0 })).toEqual({ brightness: 0.5, contrast: 1.6, saturation: 0 });
    expect(videoMedido({ brillo: 1, contraste: 0, saturacion: 1 })).toEqual({ brightness: 1.3, contrast: 0.6, saturation: 1.8 });
  });

  it("lo medido manda en brightness, contrast y saturation; degradado, viñeta y grano son de Claude", () => {
    const s = fusionarMedido({ look: { video: { brightness: 1, gradient: 0.4, grain: 0.2 } } }, MEDIDO);
    expect((s.look as Record<string, unknown>).video).toEqual({ brightness: 0.5, contrast: 1.6, saturation: 0, gradient: 0.4, grain: 0.2 });
    expect(errores(s)).toEqual([]);
    expect(fusionarMedido({}, { ...MEDIDO, imagen: null })).not.toHaveProperty("look");
    const a = medidoEnAnalisis(MEDIDO, null, { copiado: [], aproximado: [], no_copiado: [] });
    expect(a.copiado.map((x) => x.que)).toContain("Imagen medida: brillo 0.5, contraste 1.6 y saturación 0 (look.video)");
    const p = promptEnlace({ url: "https://www.instagram.com/reel/X/", duracion: 4, cambios: [], silencios: null, palabras: [], fotogramas: [], carpetaFotogramas: "/r/f", medido: MEDIDO, carpetaRafagas: "/r/r" });
    expect(p).toContain("Imagen (media de los fotogramas, ffmpeg signalstats): brillo 0.165, contraste 0.9, saturación 0");
  });
});
