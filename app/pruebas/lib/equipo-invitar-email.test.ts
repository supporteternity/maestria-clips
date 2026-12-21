// R3 · invitar envía el email (V2-FR-012, 094): tras la función SQL `invitar`, la app llama a la Edge Function `invitar`
// con el JWT de quien invita (functions.invoke del cliente de Supabase). Doble del central con `functions` apuntado.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { entrarComo } from "../central-fixtura";
import { DobleCentral, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral, jwtDePrueba } from "../doble-central";
import { invitarPersona, crearCliente, enlaceInvitacion } from "@/lib/central/equipo";
import * as invitar from "@/app/api/central/equipo/invitar/route";
import * as clientesAdmin from "@/app/api/central/clientes-admin/route";

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "navarro@prueba.local", contrasena: "prueba-1234" };
const APP = "http://127.0.0.1:4317";

let doble: DobleCentral;
let orden: string[];
let invocadas: { nombre: string; body: Record<string, unknown>; token: string | null }[];
let contestar: (body: Record<string, unknown>) => { data: unknown; error: unknown };
let sinFunctions: boolean;
const token = (id: string) => jwtDePrueba(id, Math.floor(Date.now() / 1000) + 3600);

beforeEach(() => {
  prepararApp();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  for (const u of [FERNANDO, NAVARRO]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(NAVARRO.id, ID_HUGO, "director");
  orden = [];
  invocadas = [];
  sinFunctions = false;
  contestar = () => ({ data: { enviado: true }, error: null });
  const original = doble.clienteCon.bind(doble);
  doble.clienteCon = (t: string | null): SupabaseClient => {
    const c = original(t) as unknown as Record<string, unknown>;
    c.rpc = async (nombre: string) => {
      orden.push(`rpc:${nombre}`);
      return { data: nombre === "crear_cliente" ? "01JNUEVO000000000000000000" : null, error: null };
    };
    if (!sinFunctions) {
      c.functions = {
        invoke: async (nombre: string, o: { body: Record<string, unknown> }) => {
          orden.push(`fn:${nombre}`);
          invocadas.push({ nombre, body: o.body, token: t });
          return contestar(o.body);
        },
      };
    }
    return c as unknown as SupabaseClient;
  };
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("invitarPersona y el email", () => {
  it("después de guardar la invitación, pide el email a la función con el JWT, la app y la URL del servidor (nunca una clave)", async () => {
    const r = await invitarPersona(token(NAVARRO.id), { email: " Nuevo@Prueba.local ", rol: "clipper", cliente_id: ID_HUGO }, { app: APP });
    expect(r).toEqual({ email: "enviado" });
    expect(orden).toEqual(["rpc:invitar", "fn:invitar"]);
    expect(invocadas).toEqual([
      { nombre: "invitar", token: token(NAVARRO.id), body: { email: "nuevo@prueba.local", cliente: ID_HUGO, rol: "clipper", app: APP, servidor: "http://127.0.0.1:54321" } },
    ]);
  });

  it("si ya tenía cuenta, no hay email: ya_tiene_cuenta", async () => {
    contestar = () => ({ data: { enviado: false, motivo: "ya_tiene_cuenta" }, error: null });
    expect(await invitarPersona(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).toEqual({ email: "ya_tiene_cuenta" });
  });

  it("si la función falla, no está publicada o no hay app, la invitación vale igual: no_enviado", async () => {
    contestar = () => ({ data: null, error: { name: "FunctionsHttpError", message: "Edge Function returned a non-2xx status code" } });
    expect(await invitarPersona(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).toEqual({ email: "no_enviado" });
    contestar = () => {
      throw new Error("fetch failed");
    };
    expect(await invitarPersona(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).toEqual({ email: "no_enviado" });
    invocadas = [];
    expect(await invitarPersona(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO })).toEqual({ email: "no_enviado" });
    expect(invocadas).toEqual([]);
    sinFunctions = true;
    expect(await invitarPersona(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).toEqual({ email: "no_enviado" });
  });

  it("sin permiso no llega ni al central ni a la función", async () => {
    await expect(invitarPersona(token(NAVARRO.id), { email: "x@prueba.local", rol: "admin", cliente_id: ID_HUGO }, { app: APP })).rejects.toMatchObject({ codigo: "sin_permiso" });
    expect(orden).toEqual([]);
  });

  it("«Nuevo cliente» también manda el email a su director y su usuario", async () => {
    await crearCliente(token(FERNANDO.id), { nombre: "Marca", email_director: "dir@prueba.local", email_usuario: "cli@prueba.local" }, { app: APP });
    expect(orden).toEqual(["rpc:crear_cliente", "rpc:invitar", "fn:invitar", "rpc:invitar", "fn:invitar"]);
    expect(invocadas.map((i) => `${String(i.body.email)}:${String(i.body.rol)}:${String(i.body.cliente)}`)).toEqual(["dir@prueba.local:director:01JNUEVO000000000000000000", "cli@prueba.local:usuario:01JNUEVO000000000000000000"]);
  });
});

describe("las rutas pasan la dirección de esta app (del Host) y dicen si salió el email", () => {
  it("POST /api/central/equipo/invitar → { ok, email }", async () => {
    const { cookie } = await entrarComo(NAVARRO);
    const r = await invitar.POST(peticion("POST", "/api/central/equipo/invitar", { cookie, cuerpo: { email: "nuevo@prueba.local", rol: "clipper", cliente_id: ID_HUGO } }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, email: "enviado" });
    expect(invocadas.map((i) => i.body.app)).toEqual(["http://127.0.0.1:3000"]);
  });

  it("POST /api/central/clientes-admin manda los emails con la misma dirección", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const r = await clientesAdmin.POST(peticion("POST", "/api/central/clientes-admin", { cookie, cuerpo: { nombre: "Marca", email_director: "dir@prueba.local" } }));
    expect(r.status).toBe(201);
    expect(invocadas.map((i) => i.body.app)).toEqual(["http://127.0.0.1:3000"]);
  });
});

// A1 · invitar sin SMTP: la misma invitación guardada, pero la función devuelve el enlace (modo "enlace") en vez de mandar email.
describe("enlaceInvitacion (sin SMTP)", () => {
  it("guarda la invitación y pide a la función el enlace con modo enlace", async () => {
    contestar = () => ({ data: { enlace: "http://127.0.0.1:54321/auth/v1/verify?token=t0k&type=invite" }, error: null });
    const r = await enlaceInvitacion(token(NAVARRO.id), { email: " Nuevo@Prueba.local ", rol: "clipper", cliente_id: ID_HUGO }, { app: APP });
    expect(r).toEqual({ enlace: "http://127.0.0.1:54321/auth/v1/verify?token=t0k&type=invite" });
    expect(orden).toEqual(["rpc:invitar", "fn:invitar"]);
    expect(invocadas[0].body).toMatchObject({ email: "nuevo@prueba.local", cliente: ID_HUGO, rol: "clipper", app: APP, modo: "enlace" });
  });

  it("si ya tiene cuenta: enlace null", async () => {
    contestar = () => ({ data: { enlace: null, motivo: "ya_tiene_cuenta", mensaje: "Esa persona ya tiene cuenta" }, error: null });
    expect(await enlaceInvitacion(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).toEqual({ enlace: null });
  });

  it("auditoría 21-dic: con invitaciones de otros clientes, 409 otras_invitaciones que pide mandarla por email (es y en)", async () => {
    contestar = () => ({ data: null, error: { name: "FunctionsHttpError", message: "non-2xx", context: new Response(JSON.stringify({ error: "otras_invitaciones", mensaje: "Esta persona tiene invitaciones de otros clientes" }), { status: 409 }) } });
    const e = await enlaceInvitacion(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP }).catch((x) => x);
    expect(e).toMatchObject({ codigo: "otras_invitaciones", estado: 409 });
    expect(e.message).toMatch(/otros clientes.*por email/);
    expect(e.mensaje_en).toMatch(/other clients.*by email/);
  });

  it("si la función falla, lanza con su mensaje (aquí sí importa: sin enlace no hay nada que copiar)", async () => {
    contestar = () => ({ data: null, error: { name: "FunctionsHttpError", message: "non-2xx", context: new Response(JSON.stringify({ error: "limite", mensaje: "Hoy ya van 20 invitaciones en este cliente. Prueba mañana." }), { status: 429 }) } });
    await expect(enlaceInvitacion(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).rejects.toMatchObject({ codigo: "sin_enlace", message: "Hoy ya van 20 invitaciones en este cliente. Prueba mañana." });
    sinFunctions = true;
    await expect(enlaceInvitacion(token(NAVARRO.id), { email: "x@prueba.local", rol: "clipper", cliente_id: ID_HUGO }, { app: APP })).rejects.toMatchObject({ codigo: "sin_enlace" });
  });

  it("POST /api/central/equipo/invitar con modo enlace → { ok, enlace }", async () => {
    contestar = () => ({ data: { enlace: "http://x/verify" }, error: null });
    const { cookie } = await entrarComo(NAVARRO);
    const r = await invitar.POST(peticion("POST", "/api/central/equipo/invitar", { cookie, cuerpo: { email: "nuevo@prueba.local", rol: "clipper", cliente_id: ID_HUGO, modo: "enlace" } }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, enlace: "http://x/verify" });
  });
});
