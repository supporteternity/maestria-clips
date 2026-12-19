// Meta por persona (diseño 2026-12-19): GET/POST /api/central/metas/persona con el doble del central. Quién puede fijarla
// lo decide el central (central/pruebas/meta-persona.test.ts); aquí, la validación y la traducción de errores.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import * as sesion from "@/app/api/sesion/route";
import * as ruta from "@/app/api/central/metas/persona/route";

let doble: DobleCentral;
let rpcs: { nombre: string; args: unknown }[];
let errorRpc: { message: string; code: string } | null;
const LUIS = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "luis@prueba.local", contrasena: "prueba-1234" };

beforeEach(() => {
  prepararApp();
  activarModoCentral();
  doble = new DobleCentral();
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t) as unknown as { rpc: (n: string, a?: unknown) => Promise<unknown> };
    const original = c.rpc;
    c.rpc = async (nombre: string, args?: unknown) => {
      if (nombre !== "fijar_meta_persona") return original(nombre, args);
      rpcs.push({ nombre, args });
      return { data: null, error: errorRpc };
    };
    return c as unknown as SupabaseClient;
  });
  rpcs = [];
  errorRpc = null;
  for (const u of [MATEO, LUIS]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(LUIS.id, ID_HUGO, "admin");
  doble.poner("ajuste_global", { id: "global", tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "por_cuenta", trials_cuentan_pago: true });
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function entrar(): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: LUIS.email, contrasena: LUIS.contrasena } }));
  expect([200, 201]).toContain(r.status);
  return cookieDe(r);
}

const fijar = async (cookie: string, cuerpo: Record<string, unknown>) =>
  ruta.POST(peticion("POST", "/api/central/metas/persona", { cookie, cuerpo }));

describe("POST /api/central/metas/persona", () => {
  it("llama a fijar_meta_persona con los dos campos (vacío = null)", async () => {
    const cookie = await entrar();
    const r = await fijar(cookie, { persona_id: MATEO.id, meta_clips_dia: 7, meta_trials_dia: null });
    expect(r.status).toBe(200);
    expect(rpcs).toEqual([{ nombre: "fijar_meta_persona", args: { persona: MATEO.id, clips: 7, trials: null } }]);
  });

  it.each([5.5, -1, 1001, "abc", "5"])("%s no es una meta válida: 400 sin llamar al central", async (v) => {
    const cookie = await entrar();
    const r = await fijar(cookie, { persona_id: MATEO.id, meta_clips_dia: v, meta_trials_dia: 3 });
    expect(r.status).toBe(400);
    const e = (await r.json()).error;
    expect(e.codigo).toBe("datos_invalidos");
    expect(e.mensaje_en).toBeTruthy();
    expect(rpcs).toEqual([]);
  });

  it("sin persona_id: 400", async () => {
    const cookie = await entrar();
    expect((await fijar(cookie, { meta_clips_dia: 3, meta_trials_dia: 3 })).status).toBe(400);
  });

  it("el central dice que no (42501): 403 en es y en", async () => {
    const cookie = await entrar();
    errorRpc = { message: "No puedes fijar la meta de esa persona", code: "42501" };
    const r = await fijar(cookie, { persona_id: MATEO.id, meta_clips_dia: 3, meta_trials_dia: 3 });
    expect(r.status).toBe(403);
    expect((await r.json()).error).toMatchObject({ codigo: "sin_permiso", mensaje_en: expect.any(String) });
  });
});

describe("GET /api/central/metas/persona", () => {
  it("da la meta propia (o null) y la global", async () => {
    const cookie = await entrar();
    const sin = await ruta.GET(peticion("GET", `/api/central/metas/persona?persona_id=${MATEO.id}`, { cookie }));
    expect(await sin.json()).toEqual({ meta_clips_dia: null, meta_trials_dia: null, global_clips: 5, global_trials: 10 });
    doble.poner("meta_persona", { id: MATEO.id, persona_id: MATEO.id, meta_clips_dia: 8, meta_trials_dia: null });
    const con = await ruta.GET(peticion("GET", `/api/central/metas/persona?persona_id=${MATEO.id}`, { cookie }));
    expect(await con.json()).toEqual({ meta_clips_dia: 8, meta_trials_dia: null, global_clips: 5, global_trials: 10 });
  });

  it("sin persona_id: 400", async () => {
    const cookie = await entrar();
    expect((await ruta.GET(peticion("GET", "/api/central/metas/persona", { cookie }))).status).toBe(400);
  });
});
