// R3 · «Unirme a un servidor» (V2-FR-094): leer el enlace de invitación (o URL + anon) en lib/central/config.ts.
// El código lo hace la Edge Function `invitar` (central/supabase/functions/invitar/manejador.ts); CODIGO_FIJO es el mismo
// que fija su prueba de Deno: así la app y la función no se desacompasan.
import { describe, it, expect } from "vitest";
import { leerEnlaceUnirme, validarServidorUnirme } from "@/lib/central/config";
import { ErrorApiLocal } from "@/lib/api";

const URL_LOCAL = "http://127.0.0.1:54321";
const ANON = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.firma";
const CODIGO_FIJO = "eyJ1cmwiOiJodHRwOi8vMTI3LjAuMC4xOjU0MzIxIiwiYW5vbiI6ImV5SmhiR2NpT2lKSVV6STFOaUo5LmV5SnliMnhsSWpvaVlXNXZiaUo5LmZpcm1hIn0";
const LOCAL = { url: URL_LOCAL, anon: ANON, ref: null };
const VUELTA = `http://127.0.0.1:4317/bienvenida?unirme=${CODIGO_FIJO}`;
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const SERVICIO_JWT = `${b64({ alg: "HS256" })}.${b64({ role: "service_role" })}.firma`;

describe("leerEnlaceUnirme", () => {
  it("lee el enlace al que vuelve el email (…/bienvenida?unirme=…)", () => {
    expect(leerEnlaceUnirme(VUELTA)).toEqual(LOCAL);
  });

  it("lee el enlace del email tal cual (el de Auth, con redirect_to dentro)", () => {
    const delEmail = `${URL_LOCAL}/auth/v1/verify?token=abc123&type=invite&redirect_to=${encodeURIComponent(VUELTA)}`;
    expect(leerEnlaceUnirme(`  ${delEmail}\n`)).toEqual(LOCAL);
  });

  it("lee el código solo, y el enlace con los tokens de Auth detrás (#access_token=…)", () => {
    expect(leerEnlaceUnirme(CODIGO_FIJO)).toEqual(LOCAL);
    expect(leerEnlaceUnirme(`${VUELTA}#access_token=x&refresh_token=y&type=invite`)).toEqual(LOCAL);
  });

  it("null si no es un enlace de invitación o el código no vale", () => {
    for (const malo of ["", "hola", "https://example.com/", `${VUELTA.slice(0, -10)}`, `http://127.0.0.1:4317/bienvenida?unirme=${b64({ url: "ftp://x", anon: ANON })}`]) {
      expect(leerEnlaceUnirme(malo)).toBeNull();
    }
  });

  it("nunca acepta una clave de servicio dentro del enlace", () => {
    expect(leerEnlaceUnirme(b64({ url: URL_LOCAL, anon: SERVICIO_JWT }))).toBeNull();
    expect(leerEnlaceUnirme(b64({ url: URL_LOCAL, anon: "sb_secret_abc" }))).toBeNull();
  });
});

describe("validarServidorUnirme (URL + anon pegadas a mano)", () => {
  it("quita espacios y la barra final, y saca el ref de un proyecto de Supabase", () => {
    expect(validarServidorUnirme(" https://abcdefghijklmnopqrst.supabase.co/ ", ` ${ANON} `)).toEqual({ url: "https://abcdefghijklmnopqrst.supabase.co", anon: ANON, ref: "abcdefghijklmnopqrst" });
    expect(validarServidorUnirme(URL_LOCAL, "sb_publishable_xyz")).toEqual({ url: URL_LOCAL, anon: "sb_publishable_xyz", ref: null });
  });

  it("400 datos_invalidos si la URL no es http(s) o falta la anon", () => {
    for (const [url, anon, campo] of [["ftp://x", ANON, "url"], ["", ANON, "url"], [URL_LOCAL, "", "anon"], [URL_LOCAL, "con espacios dentro", "anon"]] as const) {
      const e = (() => {
        try {
          validarServidorUnirme(url, anon);
        } catch (x) {
          return x;
        }
      })() as ErrorApiLocal;
      expect(e).toBeInstanceOf(ErrorApiLocal);
      expect([e.codigo, e.estado, e.campo]).toEqual(["datos_invalidos", 400, campo]);
    }
  });

  it("rechaza la clave de servicio con un mensaje que lo dice", () => {
    for (const anon of [SERVICIO_JWT, "sb_secret_abc"]) {
      const e = (() => {
        try {
          validarServidorUnirme(URL_LOCAL, anon);
        } catch (x) {
          return x;
        }
      })() as ErrorApiLocal;
      expect(e.codigo).toBe("clave_de_servicio");
      expect(e.message).toMatch(/servicio/);
    }
  });
});
