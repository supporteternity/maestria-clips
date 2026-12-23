// Trozo 1 de docs/superpowers/specs/2026-12-23-chat-lo-que-faltaba-design.md: color y letra de los subtítulos, letra del
// título y alejar el vídeo. Campos «propios» que solo pone una edición.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { aplicarCambios, type ContextoCambios, type EstadoEdicion } from "@/lib/edicion-cambios";
import { editableDe } from "@/lib/cambiar-edicion";
import { validarSpecEdicion } from "@/lib/spec-edicion";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { specParaEstilo } from "@/lib/guardar-estilo";
import { describirCambio } from "@/lib/estudio-vista";
import { aplicarBranding } from "@/lib/branding";

type Spec = Record<string, any>;
const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const base = (extra: Spec = {}): EstadoEdicion => {
  const spec = { ...structuredClone(DE_SERIE), ...extra };
  spec.cta.keyword = "GRATIS";
  return { spec, cortes: [], recorte: { inicio_s: 0, fin_s: 20 }, velocidad: 1 };
};
const CTX: ContextoCambios = { segments: { speed: 1, segments: [[0, 20]] }, palabras: [], recorte_original: { inicio_s: 0, fin_s: 20 }, duracion_bruto_s: 60, duracion_reel_s: 20 };
const poner = (pares: [string, unknown][], b = base()) => aplicarCambios(b, pares.map(([clave, valor]) => ({ op: "poner", clave, valor })), CTX);
const bien = (pares: [string, unknown][], b = base()) => {
  const r = poner(pares, b);
  if (!r.ok) throw new Error(JSON.stringify(r.errores));
  return r;
};
const TODO: [string, unknown][] = [["captions.color", "#FFD400"], ["captions.color_resaltado", "#E01020"], ["captions.letra", "Poppins"], ["rotulo.letra", "Bangers"], ["presenter.alejar", 0.7]];

describe("aplicarCambios y editableDe", () => {
  it("cada clave va a su campo propio y null la quita sin dejar grupos vacíos", () => {
    const r = bien(TODO).resultado;
    expect(r.spec.look).toEqual({ caption: { color_propio: "#FFD400", resaltado_propio: "#E01020" }, font_propia: "Poppins", titular_propia: "Bangers" });
    expect(r.spec.presenter).toEqual({ face: [540, 560], alejar: 0.7 });
    expect(r.spec.brand).toEqual(DE_SERIE.brand);
    expect(editableDe(r.spec, 1)).toMatchObject(Object.fromEntries(TODO));
    expect(bien(TODO.map(([k]) => [k, null]), r).resultado.spec).toEqual(base().spec);
    expect(bien(TODO.map(([k]) => [k, null])).cambiado).toBe(false);
  });
  it("conserva lo que tuviera el estilo", () => {
    const look = { font: "Anton", caption: { size: 80, color: "white" } };
    const r = bien([["captions.color", "#FFD400"]], base({ look })).resultado;
    expect(r.spec.look).toEqual({ font: "Anton", caption: { size: 80, color: "white", color_propio: "#FFD400" } });
    expect(bien([["captions.color", null]], r).resultado.spec.look).toEqual(look);
  });
  it("lo que no vale se rechaza con motivo en los dos idiomas; una letra parecida se propone", () => {
    const malos: [string, unknown][] = [["captions.color", "amarillo"], ["captions.color", "#FFF"], ["captions.color_resaltado", "#12345G"], ["captions.letra", "Comic Sans"], ["rotulo.letra", 3], ["presenter.alejar", 0.4], ["presenter.alejar", 1], ["presenter.alejar", "0.7"]];
    for (const [clave, valor] of malos) {
      const r = poner([[clave, valor]]);
      if (r.ok) throw new Error(`${clave} ${valor}`);
      expect(r.errores[0].motivo).toContain(clave);
      expect(r.errores[0].motivo_en).toContain(clave);
    }
    const r = poner([["captions.letra", "Proxima Nova"]]);
    expect(r.ok ? "" : r.errores[0].motivo).toContain("Montserrat");
  });
});

describe("validadores", () => {
  it("valen en una edición (con marca y en idéntico) y no en un estilo copiado", () => {
    const spec = bien(TODO).resultado.spec;
    const conMarca = aplicarBranding(spec, { accent: "#112233", good: "#16A34A", bad: "#E5322D", ink: "#111111", letra: "Oswald" });
    expect(conMarca.look).toEqual(spec.look);
    expect(validarSpecEdicion(spec, { estiloTieneEscenas: false, specBase: base().spec }).errores).toEqual([]);
    const copiado = validarSpecCopiado({ ...spec, cta: { ...(spec.cta as Spec), keyword: "PALABRA" } });
    const e = copiado.ok ? "" : copiado.errores.join(" ");
    for (const k of ["font_propia", "titular_propia", "color_propio", "resaltado_propio", "alejar"]) expect(e).toContain(k);
  });
  it("mal escritos en el spec de una edición, no pasan", () => {
    const s = base({ look: { font_propia: "x;}", caption: { color_propio: "red" } }, presenter: { face: [540, 560], alejar: 2 } }).spec;
    const r = validarSpecEdicion(s, { estiloTieneEscenas: false });
    for (const k of ["look.font_propia", "look.caption.color_propio", "presenter.alejar"]) {
      expect(r.errores.join(" ")).toContain(k);
      expect(r.errores_en.join(" ")).toContain(k);
    }
  });
});

describe("guardar como estilo", () => {
  const PROPIO = /_propi[oa]|alejar/;
  const vale = (s: Spec) => {
    const r = validarSpecCopiado({ ...s, cta: { ...s.cta, keyword: "PALABRA" } });
    expect(r.ok ? [] : r.errores).toEqual([]);
  };
  it("color y letra pasan a las claves del estilo; alejar se queda en ese vídeo", () => {
    const antes = bien(TODO, base({ look: { font: "Anton", caption: { size: 80, mezcla: "diferencia" } } })).resultado.spec;
    const copia = structuredClone(antes);
    const s = specParaEstilo(antes) as Spec;
    expect(antes).toEqual(copia);
    expect(JSON.stringify(s)).not.toMatch(PROPIO);
    expect(s.look).toEqual({ font: "Poppins", font_titulo: "Bangers", caption: { size: 80, color: "#FFD400", resaltado_color: "#E01020", hl: "text", activa: false } });
    vale(s);
  });
  it("sin look en el estilo, lo que el motor hace de serie se escribe para que solo cambie el color", () => {
    const s = specParaEstilo(bien([["captions.color", "#FFD400"]]).resultado.spec) as Spec;
    expect(s.look).toEqual({ progress: true, caption: { shadow: "hard", y: 1227, color: "#FFD400" } });
    vale(s);
  });
  it("la letra del subtítulo no arrastra la del título, y la de la marca no se queda pegada", () => {
    const s = specParaEstilo(bien([["captions.letra", "Poppins"]], base({ brand: { ...DE_SERIE.brand, font: "Oswald" } })).resultado.spec) as Spec;
    expect(s.look).toEqual({ progress: true, font: "Poppins", font_titulo: "Oswald" });
    expect(s.brand).toEqual(DE_SERIE.brand);
  });
  it("sin campos propios no toca nada; uno mal escrito se pierde", () => {
    expect(specParaEstilo(base().spec)).toEqual(base().spec);
    expect(specParaEstilo(base({ look: { caption: { color_propio: "red" } } }).spec)).toEqual(base().spec);
  });
});

it("la lista de cambios los dice en palabras", () => {
  const ver = (clave: string, valor: unknown, idioma: "es" | "en" = "es") => describirCambio({ op: "poner", clave, valor } as never, idioma).valor;
  expect(ver("captions.color", "#FFD400")).toBe("#FFD400");
  expect(ver("captions.letra", null)).toBe("como en el estilo");
  expect(ver("captions.color", null, "en")).toBe("as in the style");
  expect(ver("presenter.alejar", 0.7)).toBe("70 %");
  expect(ver("presenter.alejar", 0.7, "en")).toBe("70%");
  expect(ver("presenter.alejar", null)).toBe("fuera");
});
