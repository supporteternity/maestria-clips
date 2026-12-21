// Mejoras 19-dic (música, decisión 5 del dueño): la tarjeta del estilo enseña la canción del original y elige su pista;
// el estudio de una edición elige la pista sin Claude con el mismo cambio que el chat (musica.pista). Textos ES/EN.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { TEXTOS } from "@/i18n/textos";

const fuente = (n: string) => fs.readFileSync(path.resolve(__dirname, "../../src/componentes", n), "utf8");

describe("textos de la música del estilo y del estudio", () => {
  it("en español y en inglés, con el aviso de derechos y la canción", () => {
    const es = TEXTOS.es as Record<string, string>, en = TEXTOS.en as Record<string, string>;
    expect(es["e.mus_ayuda"]).toBe("Por derechos no copiamos el audio del reel: sube esa canción en Mi marca → Música y elígela aquí.");
    expect(es["e.mus_original"]).toBe("Canción del original: {cancion}");
    expect(en["e.mus_original"]).toContain("{cancion}");
    for (const k of ["e.mus_et", "e.mus_sin", "e.mus_ayuda", "e.mus_ir", "e.mus_guardada", "a5.act.estilo_musica_elegir", "v2.est.musica_et", "v2.est.musica_sin"]) {
      expect(es[k], `es ${k}`).toBeTruthy();
      expect(en[k], `en ${k}`).toBeTruthy();
    }
  });
});

describe("pantallas", () => {
  it("la ficha de cada estilo lleva EMusicaEstilo con las pistas de la marca", () => {
    expect(fuente("EEstilos.tsx")).toContain('llamar<{ pistas: { id: string; nombre: string; bpm?: number | null }[] }>("/api/marca/musica")');
    expect(fuente("EEstilos.tsx")).toMatch(/<EDetalleEstilo[^>]*pistas=\{pistas\}/);
    const s = fuente("EDetalleEstilo.tsx");
    expect(s).toMatch(/<EMusicaEstilo [^>]*pistaId=\{e\.pista_id \?\? null\} cancion=\{e\.cancion_original \?\? null\} pistas=\{pistas\}/);
  });
  it("EMusicaEstilo: «Sin música» + pistas, PUT /api/estilos/:id/musica y enlace a Mi marca → Música", () => {
    const s = fuente("EMusicaEstilo.tsx");
    expect(s).toContain('<option value="">{t("e.mus_sin")}</option>');
    expect(s).toContain("`/api/estilos/${estiloId}/musica`, { metodo: \"PUT\", cuerpo: { pista_id: valor || null } }");
    expect(s).toContain('href="/marca#marca-musica"');
    expect(fuente("GMusicaMarca.tsx")).toContain('id="marca-musica"');
  });
  it("el estudio elige la pista con el cambio musica.pista (el mismo del chat), «Sin música» = null", () => {
    expect(fuente("VChat.tsx")).toContain('alCambios([{ op: "poner", clave: "musica.pista", valor: e.target.value || null }])');
    expect(fuente("VEstudio.tsx")).toMatch(/musica=\{det \? \(typeof det\.editable\["musica\.pista"\]/);
  });
});
