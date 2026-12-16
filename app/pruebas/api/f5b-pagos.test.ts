// F5b (A7): rutas de pagos, metas y Ajustes globales en modo central, con el doble del central (nunca Supabase real).
// El doble no aplica RLS: quién ve qué fila se prueba en central/pruebas/pagos.test.ts. Aquí, lo que decide la app.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import * as sesion from "@/app/api/sesion/route";
import * as pagos from "@/app/api/central/pagos/route";
import * as metas from "@/app/api/central/metas/route";
import * as ajustes from "@/app/api/central/ajustes-globales/route";

let doble: DobleCentral;
let db: Database.Database;
/** Llamadas a funciones del central (nombre y argumentos) y lo que devuelven. */
let rpcs: { nombre: string; args: unknown }[];
let respuestaRpc: Record<string, { data?: unknown; error?: { message: string; code: string } | null }>;
const LUIS = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "luis@prueba.local", contrasena: "prueba-1234" };

beforeEach(() => {
  ({ db } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral();
  // El doble de la Tarea 0 no conoce las funciones de F5b: se envuelve su rpc.
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t) as unknown as { rpc: (n: string, a?: unknown) => Promise<unknown> };
    const original = c.rpc;
    c.rpc = async (nombre: string, args?: unknown) => {
      if (!["calcular_pagos", "cerrar_mes", "marcar_pagado", "metas_hoy"].includes(nombre)) return original(nombre, args);
      rpcs.push({ nombre, args });
      const r = respuestaRpc[nombre] ?? {};
      return { data: r.data ?? null, error: r.error ?? null };
    };
    return c as unknown as SupabaseClient;
  });
  rpcs = [];
  respuestaRpc = {};
  for (const u of [MATEO, ANA, FERNANDO, LUIS]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(LUIS.id, ID_HUGO, "admin");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.tabla("persona").get(MATEO.id)!.nombre = "Mateo R.";
  doble.poner("ajuste_global", { id: "global", tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "por_cuenta", trials_cuentan_pago: true });
  doble.poner("pago_mes", { id: "P1", cliente_id: ID_HUGO, clipper_id: MATEO.id, mes: "2026-11-01", vistas: 3500, publicaciones: 4, tarifa_por_mil: 1, importe: 3.5, estado: "cerrado" });
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect([200, 201]).toContain(r.status); // 201: primera cuenta de la v1 (modo local)
  return cookieDe(r);
}

describe("GET /api/central/pagos", () => {
  it("recalcula el mes en el central y devuelve filas con nombre, totales y la tarifa", async () => {
    const cookie = await entrar(LUIS);
    const r = await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(rpcs).toEqual([{ nombre: "calcular_pagos", args: { mes: "2026-11-01" } }]);
    expect(d).toMatchObject({
      mes: "2026-11-01",
      total_vistas: 3500,
      total_importe: 3.5,
      tarifa: 1,
      trials_cuentan: true,
      cerrado: true,
      puede_cerrar: false, // ya está cerrado
      puede_marcar: true,
      filas: [{ id: "P1", nombre: "Mateo R.", vistas: 3500, publicaciones: 4, importe: 3.5, estado: "cerrado" }],
    });
  });

  it("un mes acabado y abierto se puede cerrar; el mes en curso no", async () => {
    doble.tabla("pago_mes").get("P1")!.estado = "abierto";
    const cookie = await entrar(LUIS);
    expect((await (await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).json()).puede_cerrar).toBe(true);
    const esteMes = new Date().toISOString().slice(0, 7);
    expect((await (await pagos.GET(peticion("GET", `/api/central/pagos?mes=${esteMes}`, { cookie }))).json()).puede_cerrar).toBe(false);
  });

  it("el clipper la lee pero no puede cerrar ni marcar", async () => {
    const cookie = await entrar(MATEO);
    const d = await (await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).json();
    expect(d).toMatchObject({ puede_cerrar: false, puede_marcar: false });
  });

  it("el usuario (Hugo) no tiene Pagos: 403", async () => {
    const cookie = await entrar(ANA);
    expect((await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).status).toBe(403);
  });

  it("un mes mal escrito: 400", async () => {
    const cookie = await entrar(LUIS);
    expect((await pagos.GET(peticion("GET", "/api/central/pagos?mes=noviembre", { cookie }))).status).toBe(400);
  });
});

describe("POST /api/central/pagos", () => {
  it("cerrar llama a cerrar_mes; marcar llama a marcar_pagado", async () => {
    const cookie = await entrar(LUIS);
    expect((await pagos.POST(peticion("POST", "/api/central/pagos", { cookie, cuerpo: { accion: "cerrar", mes: "2026-11" } }))).status).toBe(200);
    expect((await pagos.POST(peticion("POST", "/api/central/pagos", { cookie, cuerpo: { accion: "pagado", id: "P1" } }))).status).toBe(200);
    expect(rpcs).toEqual([
      { nombre: "cerrar_mes", args: { mes: "2026-11-01" } },
      { nombre: "marcar_pagado", args: { pago: "P1" } },
    ]);
  });

  it("el clipper no llega a llamar al central: 403", async () => {
    const cookie = await entrar(MATEO);
    expect((await pagos.POST(peticion("POST", "/api/central/pagos", { cookie, cuerpo: { accion: "cerrar", mes: "2026-11" } }))).status).toBe(403);
    expect(rpcs).toEqual([]);
  });

  it("si el central dice que no (42501 o 22023), la app lo traduce a 403 y 400", async () => {
    const cookie = await entrar(LUIS);
    respuestaRpc.cerrar_mes = { error: { message: "Solo se cierra un mes que ya ha acabado", code: "22023" } };
    expect((await pagos.POST(peticion("POST", "/api/central/pagos", { cookie, cuerpo: { accion: "cerrar", mes: "2026-12" } }))).status).toBe(400);
    respuestaRpc.marcar_pagado = { error: { message: "no", code: "42501" } };
    expect((await pagos.POST(peticion("POST", "/api/central/pagos", { cookie, cuerpo: { accion: "pagado", id: "P1" } }))).status).toBe(403);
  });
});

describe("GET /api/central/metas (aviso emergente)", () => {
  it("al clipper bajo la meta: mostrar con lo que falta, y pasa su zona horaria", async () => {
    respuestaRpc.metas_hoy = { data: [{ clips: 3, trials: 4, meta_clips: 5, meta_trials: 10 }] };
    const cookie = await entrar(MATEO);
    const d = await (await metas.GET(peticion("GET", "/api/central/metas?zona=Europe%2FMadrid", { cookie }))).json();
    expect(rpcs).toEqual([{ nombre: "metas_hoy", args: { persona: MATEO.id, zona: "Europe/Madrid" } }]);
    expect(d).toEqual({ mostrar: true, clips: 3, trials: 4, meta_clips: 5, meta_trials: 10, faltan_clips: 2, faltan_trials: 6, pct_clips: 60, pct_trials: 40 });
  });

  it("a un rol que no es clipper no le sale (ni se pregunta al central)", async () => {
    const cookie = await entrar(LUIS);
    expect(await (await metas.GET(peticion("GET", "/api/central/metas", { cookie }))).json()).toEqual({ mostrar: false });
    expect(rpcs).toEqual([]);
  });

  it("con la meta cumplida no sale", async () => {
    respuestaRpc.metas_hoy = { data: [{ clips: 5, trials: 10, meta_clips: 5, meta_trials: 10 }] };
    const cookie = await entrar(MATEO);
    expect(await (await metas.GET(peticion("GET", "/api/central/metas", { cookie }))).json()).toMatchObject({ mostrar: false });
  });
});

describe("Ajustes globales", () => {
  it("cualquiera con sesión los lee; puede_editar solo para el superadmin", async () => {
    const mateo = await (await ajustes.GET(peticion("GET", "/api/central/ajustes-globales", { cookie: await entrar(MATEO) }))).json();
    expect(mateo).toMatchObject({ puede_editar: false, ajustes: { tarifa_por_mil: 1, ubicacion_modo: "por_cuenta" } });
    const cris = await (await ajustes.GET(peticion("GET", "/api/central/ajustes-globales", { cookie: await entrar(FERNANDO) }))).json();
    expect(cris.puede_editar).toBe(true);
  });

  it("solo el superadmin guarda: el admin recibe 403 y no cambia nada", async () => {
    const nuevos = { tarifa_por_mil: "1,5", umbral_pegando: 20000, meta_clips_dia: 6, meta_trials_dia: 12, ubicacion_modo: "global", trials_cuentan_pago: false };
    const admin = await ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie: await entrar(LUIS), cuerpo: nuevos }));
    expect(admin.status).toBe(403);
    expect(doble.tabla("ajuste_global").get("global")!.tarifa_por_mil).toBe(1);
    const r = await ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie: await entrar(FERNANDO), cuerpo: nuevos }));
    expect(r.status).toBe(200);
    expect(doble.tabla("ajuste_global").get("global")).toMatchObject({ tarifa_por_mil: 1.5, umbral_pegando: 20000, ubicacion_modo: "global", trials_cuentan_pago: false });
  });

  it("un valor mal: 400 con el campo", async () => {
    const r = await ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie: await entrar(FERNANDO), cuerpo: { tarifa_por_mil: -2, umbral_pegando: 1, meta_clips_dia: 1, meta_trials_dia: 1, ubicacion_modo: "global", trials_cuentan_pago: true } }));
    expect(r.status).toBe(400);
    expect((await r.json()).error.campo).toBe("tarifa_por_mil");
  });
});

describe("C4 · ubicación global (ajuste_global.ubicacion_global)", () => {
  const BASE = { tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "global", trials_cuentan_pago: true };
  const MIAMI = { id: "UG1", ciudad: "Miami", estado: "Florida", pais: "Estados Unidos", codigo: "US", latitud: 25.76, longitud: -80.19 };
  const ponerLocal = () =>
    db
      .prepare("INSERT INTO ubicacion (id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 'x', 'x')")
      .run(MIAMI.id, MIAMI.ciudad, MIAMI.estado, MIAMI.pais, MIAMI.codigo, MIAMI.latitud, MIAMI.longitud);
  const guardar = async (cuerpo: Record<string, unknown>) => ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie: await entrar(FERNANDO), cuerpo }));

  it("GET la devuelve (null si no hay)", async () => {
    const cookie = await entrar(MATEO);
    expect((await (await ajustes.GET(peticion("GET", "/api/central/ajustes-globales", { cookie }))).json()).ajustes.ubicacion_global).toBeNull();
    doble.tabla("ajuste_global").get("global")!.ubicacion_global = MIAMI;
    expect((await (await ajustes.GET(peticion("GET", "/api/central/ajustes-globales", { cookie }))).json()).ajustes.ubicacion_global).toEqual(MIAMI);
  });

  it("el superadmin la elige entre las ubicaciones (ubicacion_global_id) y va al central como objeto; null la quita", async () => {
    ponerLocal();
    const r = await guardar({ ...BASE, ubicacion_global_id: "UG1" });
    expect(r.status).toBe(200);
    expect(doble.tabla("ajuste_global").get("global")!.ubicacion_global).toEqual(MIAMI);
    expect((await r.json()).ajustes.ubicacion_global).toEqual(MIAMI);
    expect((await guardar({ ...BASE, ubicacion_global_id: null })).status).toBe(200);
    expect(doble.tabla("ajuste_global").get("global")!.ubicacion_global).toBeNull();
  });

  it("sin ubicacion_global_id en el cuerpo no la toca", async () => {
    doble.tabla("ajuste_global").get("global")!.ubicacion_global = MIAMI;
    expect((await guardar({ ...BASE, umbral_pegando: 5 })).status).toBe(200);
    expect(doble.tabla("ajuste_global").get("global")).toMatchObject({ umbral_pegando: 5, ubicacion_global: MIAMI });
  });

  it("una ubicación que no existe: 400 con el campo y no cambia nada", async () => {
    const r = await guardar({ ...BASE, umbral_pegando: 7, ubicacion_global_id: "NO-EXISTE" });
    expect(r.status).toBe(400);
    expect((await r.json()).error.campo).toBe("ubicacion_global_id");
    expect(doble.tabla("ajuste_global").get("global")).toMatchObject({ umbral_pegando: 10000 });
    expect(doble.tabla("ajuste_global").get("global")!.ubicacion_global ?? null).toBeNull();
  });

  it("el admin no la cambia (403)", async () => {
    ponerLocal();
    const r = await ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie: await entrar(LUIS), cuerpo: { ...BASE, ubicacion_global_id: "UG1" } }));
    expect(r.status).toBe(403);
    expect(doble.tabla("ajuste_global").get("global")!.ubicacion_global ?? null).toBeNull();
  });
});

describe("modo local intacto", () => {
  it("sin central, con la sesión de la v1, las rutas de F5b responden 404 sin_central", async () => {
    desactivarModoCentral();
    const cookie = await entrar({ email: "dueno@ejemplo.com", contrasena: "contrasena-larga" });
    expect((await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).status).toBe(404);
    expect((await metas.GET(peticion("GET", "/api/central/metas", { cookie }))).status).toBe(404);
  });
});
