// C7: Publicar con ?carrusel=<id> publica ese carrusel cerrado en lugar de una versión (lógica pura de la pantalla).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cuerpoVistaPrevia, clavePedido, seleccionInicial, enlacePublicarCarrusel } from "@/lib/publicar-ui";
import { TEXTOS } from "@/i18n/textos";

const base = { version_id: "", carrusel_id: " K1 ", cuenta_social_id: "c1", tipo: "normal", texto: "", programada_para: "" };

describe("C7 · Publicar un carrusel", () => {
  it("?carrusel= llega a la selección inicial (vacío si no viene)", () => {
    expect(seleccionInicial(new URLSearchParams("carrusel=K%201"))).toEqual({ versionId: "", clipId: "", carruselId: "K 1" });
    expect(seleccionInicial(new URLSearchParams("version=V")).carruselId).toBe("");
  });

  it("el enlace desde Carruseles lleva el id codificado", () => {
    expect(enlacePublicarCarrusel("a b&c")).toBe("/publicar?carrusel=a%20b%26c");
  });

  it("con carrusel, el cuerpo lleva carrusel_id (y nunca version_id) y el tipo normal", () => {
    expect(cuerpoVistaPrevia(base)).toEqual({ carrusel_id: "K1", cuenta_social_id: "c1", tipo: "normal" });
    expect(cuerpoVistaPrevia({ ...base, carrusel_id: "", version_id: "V" })).toEqual({ version_id: "V", cuenta_social_id: "c1", tipo: "normal" });
    // Sin carrusel_id en el pedido (pedidos de antes), igual que siempre.
    expect(cuerpoVistaPrevia({ version_id: "V", cuenta_social_id: "c1", tipo: "trial", texto: "", programada_para: "" })).toEqual({ version_id: "V", cuenta_social_id: "c1", tipo: "trial" });
  });

  it("tanda 3 §16: usar_jugo va solo con versión y sin texto escrito, y cambia la clave", () => {
    const v = { version_id: "V", cuenta_social_id: "c1", tipo: "normal", texto: "", programada_para: "" };
    expect(cuerpoVistaPrevia({ ...v, usar_jugo: true })).toEqual({ version_id: "V", cuenta_social_id: "c1", tipo: "normal", usar_jugo: "1" });
    expect(cuerpoVistaPrevia({ ...v, usar_jugo: true, texto: "mío" })).not.toHaveProperty("usar_jugo");
    expect(cuerpoVistaPrevia({ ...base, usar_jugo: true })).not.toHaveProperty("usar_jugo");
    expect(clavePedido({ ...v, usar_jugo: true })).not.toBe(clavePedido(v));
  });

  it("cambiar de carrusel invalida la vista previa", () => {
    expect(clavePedido(base)).not.toBe(clavePedido({ ...base, carrusel_id: "K2" }));
    expect(clavePedido({ ...base, carrusel_id: "K1" })).toBe(clavePedido(base));
  });

  it("los textos del carrusel están en español y en inglés, en su bloque propio", () => {
    for (const k of ["c7.pub_carrusel", "c7.pub_carrusel_ayuda", "c7.pub_quitar_carrusel", "c7.pub_tipo_carrusel", "c7.pub_tipo_solo_normal"] as const) {
      expect(TEXTOS.es[k], k).toBeTruthy();
      expect(TEXTOS.en[k], k).toBeTruthy();
      expect(TEXTOS.en[k]).not.toBe(TEXTOS.es[k]);
    }
    const fuente = readFileSync(join(__dirname, "../../src/componentes/CPublicar.tsx"), "utf8");
    expect(fuente).toContain("c7.pub_carrusel");
    expect(fuente).toContain("carruselId");
  });
});
