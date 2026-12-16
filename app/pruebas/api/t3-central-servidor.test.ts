// T3 · rutas de Ajustes → Servidor central: V2-FR-091 (la escritura se comprueba al preparar), V2-FR-092 (lectura
// horaria al preparar) y V2-FR-095 («Actualizar mi Supabase» también sin token guardado). API de gestión SIMULADA y
// doble del central: nunca Supabase real.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, FERNANDO } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as servidor from "@/app/api/central/servidor/route";
import * as prepararRuta from "@/app/api/central/servidor/preparar/route";
import { apiGestionSimulada, crearClienteGestion, type ApiSimulada } from "@/lib/central/gestion-supabase";
import { fijarFabricaGestion, guardarServidor } from "@/lib/central/servidor";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { pasoServidor, type EstadoServidor } from "@/componentes/AjServidor";

const REF = "abcdefghijklmnopqrst";
const TOKEN = "sbp_prueba_falso_0123456789_abcdef_0123";
const PAQUETE = path.resolve(__dirname, "../../../central/supabase");
const ULTIMA = fs.readdirSync(path.join(PAQUETE, "migrations")).filter((f) => /^\d{14}_.+\.sql$/.test(f)).sort().at(-1)!;

let api: ApiSimulada;

beforeEach(() => {
  prepararApp();
  process.env.MCLIPS_CENTRAL_PAQUETE = PAQUETE;
  api = apiGestionSimulada({ ref: REF, token: TOKEN });
  fijarFabricaGestion((token) => crearClienteGestion({ token, fetch: api.fetch }));
});

afterEach(() => {
  fijarFabricaGestion(null);
  delete process.env.MCLIPS_CENTRAL_PAQUETE;
});

describe("modo local (aún sin servidor)", () => {
  let cookie: string;
  beforeEach(async () => {
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  });

  it("V2-FR-091: al guardar el token dice qué escrituras se comprobarán al preparar", async () => {
    const r = await servidor.PUT(peticion("PUT", "/api/central/servidor", { cookie, cuerpo: { token: TOKEN, ref: REF } }));
    expect(r.status, await r.clone().text()).toBe(200);
    expect((await r.json()).escritura_sin_comprobar).toEqual(["database", "migrations", "edge_functions", "secrets"]);
  });

  it("V2-FR-092: preparar deja fijada la lectura horaria", async () => {
    await servidor.PUT(peticion("PUT", "/api/central/servidor", { cookie, cuerpo: { token: TOKEN, ref: REF } }));
    const r = await prepararRuta.POST(peticion("POST", "/api/central/servidor/preparar", { cookie, cuerpo: { confirmar: true } }));
    expect(r.status, await r.clone().text()).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo.lectura_horaria).toBe("fijada");
    expect(JSON.stringify(cuerpo)).not.toContain(api.estado.valoresSecretos.get("METRICAS_HORA_CLAVE"));
  });
});

describe("V2-FR-095: en uso por Ajustes y sin token guardado", () => {
  let doble: DobleCentral;
  let versionCentral: string | null;
  let rpcCon: (string | null)[];

  beforeEach(() => {
    guardarServidor({ ref: REF, url: `https://${REF}.supabase.co`, anon: "anon-guardada", activo: true, primera_cuenta_pendiente: false });
    doble = new DobleCentral();
    doble.usuario(FERNANDO);
    versionCentral = ULTIMA;
    rpcCon = [];
    fijarFabricaCentral((t) => {
      const c = doble.clienteCon(t) as unknown as { auth: unknown; from: unknown; rpc: (n: string) => Promise<unknown> };
      return {
        ...c,
        rpc: async (n: string) => {
          if (n !== "version_esquema_actual") return c.rpc(n);
          rpcCon.push(t);
          return { data: versionCentral, error: null };
        },
      } as unknown as SupabaseClient;
    });
  });
  afterEach(() => fijarFabricaCentral(null));

  async function estado(): Promise<EstadoServidor> {
    const c = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: FERNANDO.email, contrasena: FERNANDO.contrasena } })));
    const r = await servidor.GET(peticion("GET", "/api/central/servidor", { cookie: c }));
    expect(r.status, await r.clone().text()).toBe(200);
    return r.json();
  }

  it("con el central al día: no avisa", async () => {
    const e = await estado();
    expect(e).toMatchObject({ modo: "central", origen: "ajustes", token_guardado: false, esquema: { actual: ULTIMA, app: ULTIMA, viejo: false } });
    expect(rpcCon.every((t) => t !== null)).toBe(true);
    expect(pasoServidor(e, null)).toBe("listo_sin_token");
  });

  it("con un esquema más viejo que el de la app: avisa y pide el token", async () => {
    versionCentral = "20261215000100_base.sql";
    const e = await estado();
    expect(e.esquema).toEqual({ actual: "20261215000100_base.sql", app: ULTIMA, viejo: true });
    expect(pasoServidor(e, null)).toBe("actualizar_sin_token");
  });

  it("si el central no responde a version_esquema_actual, no avisa (ni falla la pantalla)", async () => {
    fijarFabricaCentral((t) => {
      const c = doble.clienteCon(t) as unknown as Record<string, unknown>;
      return { ...c, rpc: async () => ({ data: null, error: { message: "fetch failed" } }) } as unknown as SupabaseClient;
    });
    const e = await estado();
    expect(e.esquema).toBeNull();
    expect(pasoServidor(e, null)).toBe("listo_sin_token");
  });
});
