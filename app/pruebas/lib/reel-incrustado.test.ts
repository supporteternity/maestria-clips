// Mejoras 19-dic (Competencia): de la URL guardada del reel sale el reproductor incrustado de Instagram o TikTok.
import { describe, it, expect } from "vitest";
import { urlIncrustada } from "@/lib/pantallas-b";

describe("urlIncrustada", () => {
  it("Instagram: /reel/ y /p/ dan el embed del reel con su shortcode", () => {
    expect(urlIncrustada("instagram", "https://www.instagram.com/reel/C1a_b-2XyZ/")).toBe("https://www.instagram.com/reel/C1a_b-2XyZ/embed");
    expect(urlIncrustada("instagram", "https://instagram.com/p/AbC123?igsh=x")).toBe("https://www.instagram.com/reel/AbC123/embed");
    expect(urlIncrustada("instagram", "https://www.instagram.com/usuario/reel/XyZ9/")).toBe("https://www.instagram.com/reel/XyZ9/embed");
  });
  it("TikTok: /video/<id> da embed/v2/<id>", () => {
    expect(urlIncrustada("tiktok", "https://www.tiktok.com/@ana/video/7312345678901234567?lang=es")).toBe("https://www.tiktok.com/embed/v2/7312345678901234567");
  });
  it("sin código, otra web o red cruzada: null (se queda la imagen y el enlace)", () => {
    expect(urlIncrustada("instagram", "https://www.instagram.com/usuario/")).toBeNull();
    expect(urlIncrustada("instagram", "https://evil.com/reel/AbC123/")).toBeNull();
    expect(urlIncrustada("tiktok", "https://www.instagram.com/reel/AbC/")).toBeNull();
    expect(urlIncrustada("tiktok", "https://www.tiktok.com/@ana")).toBeNull();
    expect(urlIncrustada("instagram", "no es una url")).toBeNull();
  });
});
