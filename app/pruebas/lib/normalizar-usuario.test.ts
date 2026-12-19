// T4 (diseño 2026-12-18 §1.2 y §5): normalizarUsuario acepta enlaces de perfil y usuarioValido mira la regla de su red.
import { describe, it, expect } from "vitest";
import { normalizarUsuario, usuarioValido } from "@/lib/pantallas-b";

describe("normalizarUsuario con enlaces de perfil", () => {
  it.each([
    ["https://www.instagram.com/rival_uno/?hl=es", "rival_uno"],
    ["instagram.com/Rival_Uno", "rival_uno"],
    ["http://m.instagram.com/rival_uno#x", "rival_uno"],
    ["tiktok.com/@Rival.Uno", "rival.uno"],
    ["https://www.tiktok.com/@rival.uno/?lang=es", "rival.uno"],
    ["@Rival", "rival"],
    [" @Maestria.Mx ", "maestria.mx"],
  ])("%s → %s", (texto, usuario) => {
    expect(normalizarUsuario(texto)).toBe(usuario);
  });

  it("un enlace que no es de perfil no da un usuario válido", () => {
    for (const t of ["instagram.com/p/ABC/", "https://www.instagram.com/reel/ABC/", "https://www.tiktok.com/@rival/video/123", "https://www.instagram.com/reels/", "instagram.com/explore/", "instagram.com/p", "instagram.com/stories/"]) {
      expect(usuarioValido(t), t).toBe(false);
      expect(usuarioValido(t, "tiktok"), t).toBe(false);
    }
  });
});

describe("usuarioValido por red", () => {
  it("un enlace de perfil solo vale en su red", () => {
    expect(usuarioValido("tiktok.com/@rival", "instagram")).toBe(false);
    expect(usuarioValido("instagram.com/rival", "tiktok")).toBe(false);
    expect(usuarioValido("tiktok.com/@rival", "tiktok")).toBe(true);
    expect(usuarioValido("instagram.com/rival")).toBe(true);
  });

  it("Instagram por defecto: 1–30 de letras, números, punto o guion bajo", () => {
    expect(usuarioValido("x")).toBe(true);
    expect(usuarioValido("a".repeat(30))).toBe(true);
    expect(usuarioValido("a".repeat(31))).toBe(false);
    expect(usuarioValido("con espacio")).toBe(false);
  });

  it("TikTok: 2–24", () => {
    expect(usuarioValido("x", "tiktok")).toBe(false);
    expect(usuarioValido("tiktok.com/@ab", "tiktok")).toBe(true);
    expect(usuarioValido("a".repeat(24), "tiktok")).toBe(true);
    expect(usuarioValido("a".repeat(25), "tiktok")).toBe(false);
  });

  it("el dominio solo, sin perfil, no es un usuario", () => {
    for (const t of ["instagram.com", "www.instagram.com", "https://instagram.com/", "m.tiktok.com"]) {
      expect(usuarioValido(t)).toBe(false);
      expect(usuarioValido(t, "tiktok")).toBe(false);
    }
  });
});
