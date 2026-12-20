// C3 · GET/POST /api/ganadores en modo central: los ganadores salen de la RPC ganadores(cliente) del central y marcar
// a mano escribe en su tabla ganador. La «una por vídeo» la agrupa la app (agruparGanadores, la misma que en local).
// El doble no aplica RLS (eso se prueba en central/pruebas/ganadores.test.ts): aquí, lo que la app hace con la respuesta.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import * as sesion from "@/app/api/sesion/route";
import * as ganadores from "@/app/api/ganadores/route";

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "navarro@prueba.local", contrasena: "prueba-1234" };

// Huellas dHash como las de la app: listas JSON de hex de 64 bits. H_A2 se parece a H_A (1 bit distinto): mismo vídeo.
const H_A = JSON.stringify(["0f0f0f0f0f0f0f0f", "123456789abcdef0"]);
const H_A2 = JSON.stringify(["0f0f0f0f0f0f0f0e", "123456789abcdef0"]);
const H_B = JSON.stringify(["f0f0f0f0f0f0f0f0", "fedcba9876543210"]);
const H_C = JSON.stringify(["3c3c3c3c3c3c3c3c", "0123012301230123"]);
const H_D = JSON.stringify(["5a5a5a5a5a5a5a5a", "a5a5a5a5a5a5a5a5"]);

const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

interface PubCentral {
  id: string;
  persona_id: string;
  huella_dhash: string;
  estado: string;
  publicada_en: string | null;
  vistas: number | null;
  elegible: boolean;
  ganadora_p80: boolean;
  pegando: boolean;
}
const pubC = (id: string, huella: string, vistas: number | null, o: Partial<PubCentral> = {}): PubCentral => ({
  id,
  persona_id: MATEO.id,
  huella_dhash: huella,
  estado: "publicada",
  publicada_en: hace(72),
  vistas,
  elegible: vistas !== null,
  ganadora_p80: false,
  pegando: false,
  ...o,
});

let doble: DobleCentral;
let db: Database.Database;
let rpcs: { nombre: string; args: Record<string, unknown> }[];
let respuesta: { data: unknown; error: { message: string; code?: string } | null };
/** Si no es null, el insert en ganador del central falla con este error. */
let errorAlMarcar: { message: string; code: string } | null;

beforeEach(() => {
  db = prepararApp().db;
  activarModoCentral();
  doble = new DobleCentral();
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t) as unknown as { from: (n: string) => unknown; rpc: (n: string, a?: Record<string, unknown>) => Promise<unknown> };
    const original = c.rpc;
    const from = c.from;
    c.from = (n: string) => {
      const q = from(n) as { insert: (v: unknown) => unknown };
      if (n === "ganador" && errorAlMarcar) {
        const e = errorAlMarcar;
        q.insert = () => Promise.resolve({ data: null, error: e });
      }
      return q;
    };
    c.rpc = async (nombre: string, args: Record<string, unknown> = {}) => {
      if (nombre !== "ganadores") return original(nombre, args);
      rpcs.push({ nombre, args });
      if (doble.caido) return { data: null, error: { message: "TypeError: fetch failed" } };
      return respuesta;
    };
    return c as unknown as SupabaseClient;
  });
  rpcs = [];
  errorAlMarcar = null;
  for (const u of [MATEO, ANA, NAVARRO]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.membresia(NAVARRO.id, ID_HUGO, "director");
  respuesta = {
    data: {
      p80: { instagram: 1000 },
      medidas: { instagram: 6 },
      minimo: 5,
      horas: 48,
      umbral_pegando: 10000,
      publicaciones: [
        // A y A2 son el mismo vídeo (huellas parecidas): un ganador, el de más vistas (A2), con las dos publicaciones.
        pubC("PUB-A", H_A, 1000, { ganadora_p80: true }),
        pubC("PUB-A2", H_A2, 3000, { ganadora_p80: true, persona_id: NAVARRO.id, pegando: true }),
        pubC("PUB-B", H_B, 1500, { ganadora_p80: true, persona_id: ANA.id }),
        pubC("PUB-C", H_C, 100),
        // D aún no tiene 48 h: no entra en el P80, pero si está marcada a mano se une a su fila.
        pubC("PUB-D", H_D, 50, { publicada_en: hace(5), elegible: false }),
      ],
      manuales: [
        // Un manual del mismo vídeo que A: no es otro ganador.
        { id: "G1", publicacion_id: "PUB-A", huella_dhash: H_A, persona_id: NAVARRO.id, marcado_en: hace(1) },
        { id: "G2", publicacion_id: "PUB-D", huella_dhash: H_D, persona_id: NAVARRO.id, marcado_en: hace(1) },
      ],
    },
    error: null,
  };
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect([200, 201]).toContain(r.status);
  return cookieDe(r);
}

describe("GET /api/ganadores en modo central", () => {
  it("lee ganadores(cliente) del central y agrupa una por vídeo, con los manuales", async () => {
    const cookie = await entrar(NAVARRO);
    const r = await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(rpcs).toEqual([{ nombre: "ganadores", args: { cliente: ID_HUGO } }]);
    expect(d.p80).toEqual({ instagram: 1000 });
    expect(d.aviso).toBeNull();
    expect(d.umbral_pegando).toBe(10000);
    expect(d.pegando).toEqual(["PUB-A2"]);
    expect(d.ganadores).toEqual([
      { publicacion_id: "PUB-A2", huella_dhash: H_A2, motivo: "p80", vistas: 3000, pegando: true, publicaciones: ["PUB-A", "PUB-A2"] },
      { publicacion_id: "PUB-B", huella_dhash: H_B, motivo: "p80", vistas: 1500, pegando: false, publicaciones: ["PUB-B"] },
      { publicacion_id: "PUB-D", huella_dhash: H_D, motivo: "manual", vistas: 50, pegando: false, publicaciones: ["PUB-D"] },
    ]);
  });

  it("sin bastantes publicaciones: el aviso de siempre, con las que hay en el central", async () => {
    respuesta = { data: { p80: {}, medidas: { instagram: 3 }, minimo: 5, horas: 48, umbral_pegando: 10000, publicaciones: [], manuales: [] }, error: null };
    const cookie = await entrar(MATEO);
    const d = await (await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }))).json();
    expect(d.ganadores).toEqual([]);
    expect(d.p80).toEqual({});
    expect(d.aviso).toBe("Hacen falta al menos 5 publicaciones con 48 horas y métricas para calcular el 20 % mejor (hay 3).");
    expect(d.aviso_en).toMatch(/there are 3/);
  });

  it("si el central no responde, la lista local (como /trials)", async () => {
    const cookie = await entrar(NAVARRO);
    doble.caido = true;
    const r = await ganadores.GET(peticion("GET", "/api/ganadores", { cookie }));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.ganadores).toEqual([]);
    expect(d.aviso).toMatch(/hay 0/);
  });
});

describe("POST /api/ganadores en modo central", () => {
  it("marca en la tabla ganador del central (con la huella del central y quién lo marca)", async () => {
    const cookie = await entrar(NAVARRO);
    const r = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "PUB-C" } }));
    expect(r.status).toBe(201);
    const filas = doble.filas("ganador");
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ cliente_id: ID_HUGO, publicacion_id: "PUB-C", huella_dhash: H_C, persona_id: NAVARRO.id });
    expect(typeof filas[0].id).toBe("string");
    // La respuesta es el ganador tal como sale de leer el central otra vez.
    expect(rpcs.length).toBe(2);
    const d = await r.json();
    expect(d.ganador).toMatchObject({ publicacion_id: "PUB-C", huella_dhash: H_C, motivo: "manual", publicaciones: ["PUB-C"] });
    // Nada en la base local.
    expect((db.prepare("SELECT COUNT(*) AS n FROM ganador").get() as { n: number }).n).toBe(0);
  });

  it("si el vídeo ya está marcado (huella parecida), no lo vuelve a marcar", async () => {
    const cookie = await entrar(NAVARRO);
    const r = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "PUB-A2" } }));
    expect(r.status).toBe(201);
    expect(doble.filas("ganador")).toHaveLength(0);
    expect((await r.json()).ganador).toMatchObject({ publicacion_id: "PUB-A2", motivo: "p80" });
  });

  it("una publicación de hace más de 90 días (fuera de la lista de ganadores()) se puede marcar igual: se lee de la tabla", async () => {
    doble.poner("publicacion", { id: "PUB-VIEJA", cliente_id: ID_HUGO, huella_dhash: H_C, persona_id: MATEO.id });
    const cookie = await entrar(NAVARRO);
    const r = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "PUB-VIEJA" } }));
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
    expect(doble.filas("ganador")[0]).toMatchObject({ publicacion_id: "PUB-VIEJA", huella_dhash: H_C, persona_id: NAVARRO.id });
  });

  it("una publicación que el central no tiene (o no deja ver): 404", async () => {
    const cookie = await entrar(MATEO);
    const r = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "PUB-X" } }));
    expect(r.status).toBe(404);
    expect(doble.filas("ganador")).toHaveLength(0);
  });

  it("sin publicación: 400 como en local", async () => {
    const cookie = await entrar(MATEO);
    const r = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: {} }));
    expect(r.status).toBe(400);
  });

  it("si el central lo niega (RLS), 403; si no responde, 503", async () => {
    const cookie = await entrar(ANA);
    errorAlMarcar = { message: "new row violates row-level security policy", code: "42501" };
    const r = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "PUB-C" } }));
    expect(r.status).toBe(403);
    errorAlMarcar = null;
    doble.caido = true;
    const r2 = await ganadores.POST(peticion("POST", "/api/ganadores", { cookie, cuerpo: { publicacion_id: "PUB-C" } }));
    expect(r2.status).toBe(503);
    expect(doble.filas("ganador")).toHaveLength(0);
  });
});

describe("modo local", () => {
  it("sin central, GET /api/ganadores no llama al central", async () => {
    desactivarModoCentral();
    const r = await ganadores.GET(peticion("GET", "/api/ganadores", {}));
    // Sin sesión local responde 401 como siempre; lo que importa: ni una RPC.
    expect([200, 401]).toContain(r.status);
    expect(rpcs).toEqual([]);
  });
});
