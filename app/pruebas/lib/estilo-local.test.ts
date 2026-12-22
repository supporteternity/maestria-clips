// B2 · CLIP-17 (21-dic): la ficha del motor estilo_local (un vídeo propio, sin créditos) pasa a un spec de reelkit sobre
// el estilo de serie, y de ahí a los ajustes del panel del estilo.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { fichaAEstilo, validarReplica, type FichaLocal } from "@/lib/replica";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { leerAjustes } from "@/lib/ajustes-estilo";

const SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8")) as Record<string, unknown>;

const FICHA: FichaLocal = {
  duracion_s: 12,
  fps: 30,
  cortes: [
    { t: 2, tipo: "duro", dur_s: 0.033, flash: false },
    { t: 5, tipo: "barrido", dur_s: 0.2, flash: false },
    { t: 8, tipo: "zoom", dur_s: 0.2, flash: false },
    { t: 10, tipo: "duro", dur_s: 0.033, flash: false },
  ],
  zooms: [{ t: 4, escala: 1.2 }],
  flashes: [7.5],
  ritmo: { plano_medio_s: 2.4, zoom_cada_s: 12, cortes_al_ritmo: false, tipos_corte: { barrido: 0.25, duro: 0.5, zoom: 0.25 } },
  color: { brillo: 0.5, saturacion: 0.6, contraste: 0.3, calidez: 0.1 },
  encuadre: { ancho: 1080, alto: 1920, vertical: true },
};

describe("fichaAEstilo: de la ficha medida al spec del estilo", () => {
  it("el spec vale para reelkit y para la réplica", () => {
    const { spec } = fichaAEstilo(SERIE, FICHA);
    expect(validarSpecCopiado(spec)).toMatchObject({ ok: true });
    const e: string[] = [];
    validarReplica(spec, e);
    expect(e).toEqual([]);
  });

  it("el ritmo medido entra tal cual y las transiciones salen de los tipos de corte", () => {
    const { spec } = fichaAEstilo(SERIE, FICHA);
    expect(spec.ritmo).toEqual(FICHA.ritmo);
    // Mitad de cortes secos: transición en uno de cada 2; barrido → whip_pan, zoom → zoom_through.
    expect(spec.transitions).toEqual({ kinds: ["whip_pan", "zoom_through"], intro: null, every: 2 });
  });

  it("el color medido va a look.video dentro de los límites del editor", () => {
    const v = (fichaAEstilo(SERIE, FICHA).spec.look as { video: Record<string, number> }).video;
    expect(v.saturation).toBeGreaterThan(1);
    expect(v.contrast).toBeGreaterThan(1);
    expect(v.brightness).toBeGreaterThan(1);
    const apagado = (fichaAEstilo(SERIE, { ...FICHA, color: { brillo: 0.05, saturacion: 0, contraste: 0.01, calidez: 0 } }).spec.look as { video: Record<string, number> }).video;
    expect(apagado).toEqual({ contrast: 0.85, saturation: 0.7, brightness: 0.9 });
  });

  it("llega a los ajustes del panel: varias transiciones distintas → variar; sin cortes de transición, sin transitions", () => {
    expect(leerAjustes(fichaAEstilo(SERIE, FICHA).spec).variar_transiciones).toBe(true);
    const secos = fichaAEstilo(SERIE, { ...FICHA, ritmo: { plano_medio_s: 3, cortes_al_ritmo: false, tipos_corte: { duro: 1 } } });
    expect(secos.spec.transitions).toBeUndefined();
    expect(leerAjustes(secos.spec).variar_transiciones).toBe(false);
  });

  it("lo que no se puede copiar se apunta: calidez, fundidos y vídeo horizontal", () => {
    const r = fichaAEstilo(SERIE, { ...FICHA, ritmo: { ...FICHA.ritmo, tipos_corte: { fundido: 1 } }, encuadre: { ancho: 1920, alto: 1080, vertical: false } });
    expect((r.spec.transitions as { kinds: string[] }).kinds).toEqual(["desenfoque_mov"]);
    expect(r.aproximado.join(" ")).toMatch(/fundido/i);
    expect(r.aproximado.join(" ")).toMatch(/horizontal/i);
    expect(r.aproximado.join(" ")).toMatch(/cálido/i);
  });

  it("no cambia el spec de serie", () => {
    const antes = JSON.stringify(SERIE);
    fichaAEstilo(SERIE, FICHA);
    expect(JSON.stringify(SERIE)).toBe(antes);
  });
});
