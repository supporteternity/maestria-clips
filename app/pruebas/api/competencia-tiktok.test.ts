// T4 (diseño 2026-12-18 §5 y §8): POST /api/competencia acepta TikTok y enlaces de perfil.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as competencia from "@/app/api/competencia/route";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const crear = (cuerpo: object) => competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo }));

describe("POST /api/competencia con TikTok y enlaces", () => {
  it("un enlace de perfil de Instagram crea la cuenta con su usuario; sin red es Instagram", async () => {
    const r = await crear({ usuario: "https://www.instagram.com/Rival_Uno/?hl=es" });
    expect(r.status).toBe(201);
    expect((await r.json()).cuenta).toMatchObject({ red: "instagram", usuario: "rival_uno" });
  });

  it("crea una cuenta de TikTok desde su enlace", async () => {
    const r = await crear({ red: "tiktok", usuario: "tiktok.com/@Rival.Uno" });
    expect(r.status).toBe(201);
    expect((await r.json()).cuenta).toMatchObject({ red: "tiktok", usuario: "rival.uno" });
    expect(db.prepare("SELECT red FROM cuenta_competencia").get()).toEqual({ red: "tiktok" });
  });

  it("el mismo usuario vale en las dos redes, pero no dos veces en la misma", async () => {
    expect((await crear({ red: "instagram", usuario: "rival" })).status).toBe(201);
    expect((await crear({ red: "tiktok", usuario: "@rival" })).status).toBe(201);
    const repetida = await crear({ red: "tiktok", usuario: "tiktok.com/@RIVAL" });
    expect(repetida.status).toBe(409);
    expect((await repetida.json()).error).toMatchObject({ codigo: "ya_existe", mensaje_en: expect.stringContaining("@rival") });
  });

  it("otra red, un enlace que no es de perfil o un usuario fuera de la regla de TikTok → 400", async () => {
    for (const cuerpo of [
      { red: "facebook", usuario: "rival" },
      { red: "instagram", usuario: "instagram.com/p/ABC/" },
      { red: "tiktok", usuario: "x" },
      { red: "tiktok", usuario: "a".repeat(25) },
    ]) {
      const r = await crear(cuerpo);
      expect(r.status, JSON.stringify(cuerpo)).toBe(400);
      const { error } = await r.json();
      expect(error.mensaje_en, JSON.stringify(cuerpo)).toBeTruthy();
      // diseño §8: un usuario o enlace que no vale es «usuario_invalido»; una red que no existe, «datos_invalidos».
      expect(error.codigo, JSON.stringify(cuerpo)).toBe(cuerpo.red === "facebook" ? "datos_invalidos" : "usuario_invalido");
    }
    expect(db.prepare("SELECT COUNT(*) n FROM cuenta_competencia").get()).toEqual({ n: 0 });
  });
});
