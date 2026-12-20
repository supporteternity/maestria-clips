// Mejoras de la plataforma (diseño 2026-12-19 §Publicar): tipo por defecto, ?cuenta=/?tipo=, hashtags y programadas.
import { describe, it, expect } from "vitest";
import { tipoInicial, contarHashtags, MAX_HASHTAGS, programadaPara } from "@/lib/publicar-ui";

describe("Publicar: tipo por defecto", () => {
  it("manda ?tipo= de la URL; si no, el último de la cuenta; si no, normal con < 200 seguidores y trial en otro caso", () => {
    expect(tipoInicial({ url: "normal", ultimo: "trial", seguidores: 5000 })).toBe("normal");
    expect(tipoInicial({ url: "trial", ultimo: "normal", seguidores: 10 })).toBe("trial");
    expect(tipoInicial({ url: "otro", ultimo: "normal" })).toBe("normal");
    expect(tipoInicial({ url: null, ultimo: "trial", seguidores: 10 })).toBe("trial");
    expect(tipoInicial({ url: null, ultimo: null, seguidores: 199 })).toBe("normal");
    expect(tipoInicial({ url: null, ultimo: null, seguidores: 200 })).toBe("trial");
    expect(tipoInicial({ url: null, ultimo: undefined, seguidores: null })).toBe("trial");
  });
});

describe("Publicar: caption", () => {
  it("cuenta los hashtags (Instagram admite 30)", () => {
    expect(MAX_HASHTAGS).toBe(30);
    expect(contarHashtags("")).toBe(0);
    expect(contarHashtags("hola #uno #dos_2 y #ñandú, # suelto")).toBe(3);
    expect(contarHashtags(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" "))).toBe(31);
  });
});

describe("Publicar: programadas en recientes", () => {
  it("una pendiente con hora y sin error es programada; la dudosa o la enviada ya, no", () => {
    expect(programadaPara({ estado: "pendiente", publicada_en: "2026-12-25T10:00:00Z", reintentable: false })).toBe("2026-12-25T10:00:00Z");
    expect(programadaPara({ estado: "pendiente", publicada_en: null, reintentable: false })).toBeNull();
    expect(programadaPara({ estado: "pendiente", publicada_en: "2026-12-25T10:00:00Z", reintentable: true })).toBeNull();
    expect(programadaPara({ estado: "publicada", publicada_en: "2026-12-25T10:00:00Z", reintentable: false })).toBeNull();
  });
});
