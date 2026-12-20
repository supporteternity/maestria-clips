// R3-11 (12-dic): Instagram rechaza los Trial Reels en cuentas con menos de 200 seguidores. Publicar deja elegir
// «Trial Reel» o «Reel normal» (la API ya aceptaba `tipo: "normal"`); el cuerpo de la vista previa lleva el tipo elegido.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cuerpoVistaPrevia, clavePedido } from "@/lib/publicar-ui";
import { TEXTOS } from "@/i18n/textos";

const base = { version_id: " v1 ", cuenta_social_id: "c1", texto: "", programada_para: "" };

describe("tipo de publicación en Publicar", () => {
  it("el cuerpo de la vista previa lleva el tipo elegido", () => {
    expect(cuerpoVistaPrevia({ ...base, tipo: "normal" })).toEqual({ version_id: "v1", cuenta_social_id: "c1", tipo: "normal" });
    expect(cuerpoVistaPrevia({ ...base, tipo: "trial" }).tipo).toBe("trial");
  });
  it("añade el texto y la hora solo si hay", () => {
    const c = cuerpoVistaPrevia({ ...base, tipo: "normal", texto: "  Comenta  ", programada_para: "2026-12-13T10:00:00.000Z" });
    expect(c.texto).toBe("Comenta");
    expect(c.programada_para).toBe("2026-12-13T10:00:00.000Z");
  });
  it("cambiar el tipo invalida la vista previa (otra clave de pedido)", () => {
    expect(clavePedido({ ...base, tipo: "trial" })).not.toBe(clavePedido({ ...base, tipo: "normal" }));
  });
  it("CPublicar ya no fija el tipo a «trial» y ofrece los dos (control segmentado, mejoras 19-dic)", () => {
    const src = readFileSync(join(__dirname, "../../src/componentes/CPublicar.tsx"), "utf8");
    expect(src).not.toMatch(/tipo: "trial"/);
    expect(src).toContain('(["trial", "normal"] as const)');
    expect(src).toContain("aria-pressed");
  });
  it("explica en es y en que el Trial Reel pide 200 seguidores", () => {
    expect(TEXTOS.es["c.pub_tipo_ayuda"]).toMatch(/200/);
    expect(TEXTOS.en["c.pub_tipo_ayuda"]).toMatch(/200/);
  });
});
