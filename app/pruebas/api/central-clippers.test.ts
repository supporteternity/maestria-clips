// F3b · pantalla Clippers (agente A3): GET /api/central/clippers y la ficha. Doble del central, nunca Supabase real.
// Los permisos por rol de resumen_clippers se prueban en central/pruebas/clippers.test.ts (contra el local); aquí,
// lo que la app hace con lo que el central le devuelve.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, ID_CRIS, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import * as sesion from "@/app/api/sesion/route";
import * as lista from "@/app/api/central/clippers/route";
import * as ficha from "@/app/api/central/clippers/[id]/route";
import * as quitarCheck from "@/app/api/central/clippers/[id]/quitar-check/route";
import { rangos } from "@/app/api/central/clippers/datos";

const LUCIA_ID = "6b1d2a3c-0000-4000-8000-00000000000d";

let doble: DobleCentral;
let llamadas: { nombre: string; args: Record<string, unknown> }[];
let respuestas: { hoy: unknown[]; mes: unknown[] } | null;

beforeEach(() => {
  prepararApp();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.usuario(ANA);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.cliente(ID_CRIS, "Fernando Ortiz");
  doble.membresia(MATEO.id, ID_HUGO, "director");
  doble.poner("ajuste_global", { id: "global", tarifa_por_mil: 1.5, meta_clips_dia: 5, meta_trials_dia: 10 });
  llamadas = [];
  respuestas = {
    hoy: [
      { persona_id: LUCIA_ID, nombre: "Lucía", cuentas: 2, clips: 7, trials: 12, vistas: 50, en_prueba: false },
      { persona_id: MATEO.id, nombre: "Mateo", cuentas: 1, clips: 3, trials: 4, vistas: 10, en_prueba: true },
    ],
    mes: [
      { persona_id: LUCIA_ID, nombre: "Lucía", cuentas: 2, clips: 40, trials: 90, vistas: 412300, en_prueba: false },
      { persona_id: MATEO.id, nombre: "Mateo", cuentas: 1, clips: 20, trials: 30, vistas: 98500, en_prueba: true },
    ],
  };
  // resumen_clippers: el doble no la conoce; la contesta esta prueba según el tramo pedido.
  const hoy = rangos(new Date()).hoy.desde;
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t);
    const rpc = async (nombre: string, args: Record<string, unknown>) => {
      if (nombre === "quitar_check") {
        llamadas.push({ nombre, args });
        return { data: null, error: null };
      }
      if (nombre !== "resumen_clippers") return c.rpc(nombre, args);
      llamadas.push({ nombre, args });
      if (!respuestas) return { data: null, error: { message: "fetch failed", code: "" } };
      return { data: args.desde === hoy ? respuestas.hoy : respuestas.mes, error: null };
    };
    return { auth: c.auth, from: c.from.bind(c), rpc } as unknown as SupabaseClient;
  });
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

describe("rangos", () => {
  it("hoy va de la medianoche local a la siguiente y el mes, del día 1 al día 1 siguiente", () => {
    const r = rangos(new Date(2026, 11, 15, 13, 30));
    expect(r.hoy).toEqual({ desde: new Date(2026, 11, 15).toISOString(), hasta: new Date(2026, 11, 16).toISOString() });
    expect(r.mes).toEqual({ desde: new Date(2026, 11, 1).toISOString(), hasta: new Date(2027, 0, 1).toISOString() });
  });
});

describe("GET /api/central/clippers", () => {
  it("junta los clips y trials de hoy con las vistas del mes, y trae metas, tarifa, cliente y rol", async () => {
    const cookie = await entrar(MATEO);
    const r = await lista.GET(peticion("GET", "/api/central/clippers", { cookie }));
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo).toEqual({
      cliente: { id: ID_HUGO, nombre: "Hugo · Digital Guidance" },
      rol: "director",
      metas: { clips: 5, trials: 10 },
      tarifa_por_mil: 1.5,
      clippers: [
        { persona_id: LUCIA_ID, nombre: "Lucía", cuentas: 2, clips_hoy: 7, trials_hoy: 12, vistas_mes: 412300, en_prueba: false },
        { persona_id: MATEO.id, nombre: "Mateo", cuentas: 1, clips_hoy: 3, trials_hoy: 4, vistas_mes: 98500, en_prueba: true },
      ],
    });
    const r0 = rangos(new Date());
    expect(llamadas.map((l) => l.args)).toEqual([
      { cliente: ID_HUGO, ...r0.hoy },
      { cliente: ID_HUGO, ...r0.mes },
    ]);
  });

  it("si el central no contesta, 503 sin_conexion", async () => {
    const cookie = await entrar(MATEO);
    respuestas = null;
    const r = await lista.GET(peticion("GET", "/api/central/clippers", { cookie }));
    expect(r.status).toBe(503);
    expect((await r.json()).error.codigo).toBe("sin_conexion");
  });

  it("sin cliente elegido, 409 sin_cliente", async () => {
    const cookie = await entrar(ANA);
    const r = await lista.GET(peticion("GET", "/api/central/clippers", { cookie }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_cliente");
  });

  it("sin sesión, 401", async () => {
    const r = await lista.GET(peticion("GET", "/api/central/clippers"));
    expect(r.status).toBe(401);
  });

  it("en modo local (sin central) no hay pantalla Clippers: 404 sin_central o 401", async () => {
    doble.quitar();
    desactivarModoCentral();
    const r = await lista.GET(peticion("GET", "/api/central/clippers"));
    expect([401, 404]).toContain(r.status);
  });
});

describe("GET /api/central/clippers/:id (ficha)", () => {
  beforeEach(() => {
    doble.poner("cuenta_social", { id: "c1", cliente_id: ID_HUGO, red: "instagram", usuario: "hugo.clips.lucia", clipper_id: LUCIA_ID, compartida: false });
    doble.poner("cuenta_social", { id: "c2", cliente_id: ID_HUGO, red: "tiktok", usuario: "lucia.tt", clipper_id: LUCIA_ID, compartida: true });
    doble.poner("cuenta_social", { id: "c3", cliente_id: ID_HUGO, red: "instagram", usuario: "borrada", clipper_id: LUCIA_ID, compartida: false, eliminado_en: "2026-12-01T00:00:00Z" });
    doble.poner("cuenta_social", { id: "c4", cliente_id: ID_CRIS, red: "instagram", usuario: "de.otro.cliente", clipper_id: LUCIA_ID, compartida: false });
    doble.poner("cuenta_social", { id: "c5", cliente_id: ID_HUGO, red: "instagram", usuario: "de.mateo", clipper_id: MATEO.id, compartida: false });
  });

  it("lista sus cuentas en el cliente activo (sin las borradas ni las de otro cliente o clipper)", async () => {
    const cookie = await entrar(MATEO);
    const r = await ficha.GET(peticion("GET", `/api/central/clippers/${LUCIA_ID}`, { cookie }), params({ id: LUCIA_ID }));
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.clipper).toMatchObject({ persona_id: LUCIA_ID, nombre: "Lucía", clips_hoy: 7, vistas_mes: 412300 });
    expect(cuerpo.cuentas).toEqual([
      { id: "c1", red: "instagram", usuario: "hugo.clips.lucia", compartida: false },
      { id: "c2", red: "tiktok", usuario: "lucia.tt", compartida: true },
    ]);
  });

  it("un clipper que el resumen no le enseña a quien pregunta: 404", async () => {
    const cookie = await entrar(MATEO);
    const otro = "6b1d2a3c-0000-4000-8000-0000000000ff";
    const r = await ficha.GET(peticion("GET", `/api/central/clippers/${otro}`, { cookie }), params({ id: otro }));
    expect(r.status).toBe(404);
  });
});

describe("POST /api/central/clippers/:id/quitar-check (auditoría 18-dic)", () => {
  it("llama a quitar_check del central con el clipper y el cliente activo; sin sesión, 401", async () => {
    const cookie = await entrar(MATEO);
    const r = await quitarCheck.POST(peticion("POST", `/api/central/clippers/${LUCIA_ID}/quitar-check`, { cookie, cuerpo: {} }), params({ id: LUCIA_ID }));
    expect(r.status, await r.clone().text()).toBe(200);
    expect(llamadas.filter((l) => l.nombre === "quitar_check")).toEqual([{ nombre: "quitar_check", args: { persona: LUCIA_ID, cliente: ID_HUGO } }]);
    expect((await quitarCheck.POST(peticion("POST", `/api/central/clippers/${LUCIA_ID}/quitar-check`, { cuerpo: {} }), params({ id: LUCIA_ID }))).status).toBe(401);
  });
});
