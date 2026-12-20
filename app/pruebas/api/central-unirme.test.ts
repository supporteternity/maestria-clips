// R3 · POST /api/central/unirme (V2-FR-094): pegar el enlace de invitación (o URL + anon) y quedar con el servidor puesto.
// El servidor no se toca de verdad: fetch está espiado (GET <url>/auth/v1/settings o /auth/v1/user con la anon).
// Quién puede: con la sesión local; en una instalación nueva (sin cuenta local), con el access_token de la invitación.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as unirme from "@/app/api/central/unirme/route";
import { ARCHIVO_SERVIDOR, modoCentral, leerServidorGuardado } from "@/lib/central/config";
import { iniciarCentral, pararCentral } from "@/lib/central/fondo";
import { obtenerBase } from "@/lib/base";

const URL_LOCAL = "http://127.0.0.1:54321";
const ANON = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.firma";
const CODIGO = Buffer.from(JSON.stringify({ url: URL_LOCAL, anon: ANON })).toString("base64url");
const ENLACE = `${URL_LOCAL}/auth/v1/verify?token=abc&type=invite&redirect_to=${encodeURIComponent(`http://127.0.0.1:4317/bienvenida?unirme=${CODIGO}`)}`;

let datos: string;
let vistas: { url: string; apikey: string | null; auth: string | null }[];
let respuesta: () => Promise<Response>;

beforeEach(() => {
  ({ datos } = prepararApp());
  delete process.env.MCLIPS_CENTRAL_URL;
  delete process.env.MCLIPS_CENTRAL_ANON;
  vistas = [];
  respuesta = async () => Response.json({ external: {} });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (entrada, init) => {
    const h = new Headers(init?.headers);
    vistas.push({ url: String(entrada), apikey: h.get("apikey"), auth: h.get("authorization") });
    return respuesta();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  pararCentral();
});

const pedir = (cuerpo: unknown, cookie?: string) => unirme.POST(peticion("POST", "/api/central/unirme", { cuerpo, cookie }));
const cuentaLocal = async () => cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
const guardado = () => JSON.parse(fs.readFileSync(path.join(datos, ARCHIVO_SERVIDOR), "utf8"));

describe("POST /api/central/unirme", () => {
  it("instalación nueva con el enlace del email abierto en la app: el servidor confirma el token de la invitación y queda puesto", async () => {
    const r = await pedir({ enlace: ENLACE, access_token: "AT-INVITACION" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ activo: true, url: URL_LOCAL });
    expect(vistas).toEqual([{ url: `${URL_LOCAL}/auth/v1/user`, apikey: ANON, auth: "Bearer AT-INVITACION" }]);
    expect(guardado()).toMatchObject({ url: URL_LOCAL, anon: ANON, activo: true, primera_cuenta_pendiente: false, token_cifrado: null });
    expect(modoCentral()).toEqual({ url: URL_LOCAL, anon: ANON });
  });

  it("al quedar puesto, la bandeja y los encargos arrancan ya, sin reiniciar la app", async () => {
    pararCentral();
    expect((await pedir({ enlace: ENLACE, access_token: "AT-INVITACION" })).status).toBe(200);
    // Ya estaban en marcha: no se arrancan otra vez.
    expect(iniciarCentral({ db: obtenerBase })).toBe(false);
    expect(modoCentral()).not.toBeNull();
  });

  it("instalación nueva sin token ni sesión: 401 sin_sesion (contrato A8) y no llama a nada", async () => {
    const r = await pedir({ enlace: ENLACE });
    expect(r.status).toBe(401);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("sin_sesion");
    expect(vistas).toEqual([]);
    expect(leerServidorGuardado()).toBeNull();
  });

  it("token de invitación caducado o usado (Auth 401/403): 401 enlace_caducado y sigue en modo local", async () => {
    respuesta = async () => Response.json({ msg: "invalid JWT" }, { status: 403 });
    const r = await pedir({ enlace: ENLACE, access_token: "AT-VIEJO" });
    expect(r.status).toBe(401);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("enlace_caducado");
    expect(leerServidorGuardado()).toBeNull();
  });

  it("con cuenta local hace falta su sesión (el token de una invitación no basta); con ella, comprueba el servidor", async () => {
    const cookie = await cuentaLocal();
    expect((await pedir({ enlace: ENLACE, access_token: "AT" })).status).toBe(401);
    expect(leerServidorGuardado()).toBeNull();
    const r = await pedir({ enlace: ENLACE }, cookie);
    expect(r.status).toBe(200);
    expect(vistas).toEqual([{ url: `${URL_LOCAL}/auth/v1/settings`, apikey: ANON, auth: null }]);
  });

  it("con sesión, URL + anon pegadas a mano también (y saca el ref de un proyecto de Supabase)", async () => {
    const cookie = await cuentaLocal();
    const r = await pedir({ url: "https://abcdefghijklmnopqrst.supabase.co/", anon: ANON }, cookie);
    expect(r.status).toBe(200);
    expect(leerServidorGuardado()).toMatchObject({ ref: "abcdefghijklmnopqrst", url: "https://abcdefghijklmnopqrst.supabase.co", activo: true });
  });

  it("enlace que no es de invitación: 400 enlace_invalido y no guarda nada", async () => {
    const r = await pedir({ enlace: "https://example.com/hola", access_token: "AT" });
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("enlace_invalido");
    expect(vistas).toEqual([]);
    expect(leerServidorGuardado()).toBeNull();
  });

  it("la clave de servicio no se acepta nunca", async () => {
    const cookie = await cuentaLocal();
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const r = await pedir({ url: URL_LOCAL, anon: `${b64({ alg: "HS256" })}.${b64({ role: "service_role" })}.x` }, cookie);
    expect(r.status).toBe(400);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("clave_de_servicio");
    expect(leerServidorGuardado()).toBeNull();
  });

  it("si el servidor no responde o no acepta la anon: 502 servidor_no_responde y sigue en modo local", async () => {
    const cookie = await cuentaLocal();
    respuesta = async () => Response.json({ message: "Invalid API key" }, { status: 401 });
    expect((await pedir({ enlace: ENLACE }, cookie)).status).toBe(502);
    respuesta = async () => {
      throw new TypeError("fetch failed");
    };
    const r = await pedir({ enlace: ENLACE }, cookie);
    expect(r.status).toBe(502);
    expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("servidor_no_responde");
    expect((await pedir({ enlace: ENLACE, access_token: "AT" }, cookie)).status).toBe(502);
    expect(leerServidorGuardado()).toBeNull();
    expect(modoCentral()).toBeNull();
  });

  it("ya conectada a un servidor: 409 ya_conectada (no se cambia de servidor por aquí)", async () => {
    process.env.MCLIPS_CENTRAL_URL = "http://otro:54321";
    process.env.MCLIPS_CENTRAL_ANON = "otra";
    try {
      const r = await pedir({ enlace: ENLACE, access_token: "AT" });
      expect(r.status).toBe(409);
      expect(((await r.json()) as { error: { codigo: string } }).error.codigo).toBe("ya_conectada");
    } finally {
      delete process.env.MCLIPS_CENTRAL_URL;
      delete process.env.MCLIPS_CENTRAL_ANON;
    }
  });

  it("desde otro origen: 403 (A8)", async () => {
    const req = new Request("http://127.0.0.1:3000/api/central/unirme", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://malo.example" },
      body: JSON.stringify({ enlace: ENLACE, access_token: "AT" }),
    });
    expect((await unirme.POST(req)).status).toBe(403);
  });
});
