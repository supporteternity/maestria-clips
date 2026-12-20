// GET /api/central/objetivos (19-dic, opción A): cuentas con metas (bajan del central), lo publicado hoy por el equipo
// (publicaciones_hoy_cuentas), el clipper solo sus cuentas asignadas, y sin red lo último leído con `sin_conexion`.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import * as ruta from "@/app/api/central/objetivos/route";

class DobleConHoy extends DobleCentral {
  pubs: Record<string, unknown>[] = [];
  zona: unknown = null;
  override clienteCon(token: string | null): SupabaseClient {
    const c = super.clienteCon(token) as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<unknown> };
    const original = c.rpc;
    c.rpc = async (nombre, args) => {
      if (nombre !== "publicaciones_hoy_cuentas") return original(nombre, args);
      if (this.caido) return { data: null, error: { message: "fetch failed", code: "" } };
      this.zona = args?.zona;
      return { data: this.pubs, error: null };
    };
    return c as unknown as SupabaseClient;
  }
}

const OTRO = "6b1d2a3c-0000-4000-8000-00000000000e";
let db: Database.Database;
let doble: DobleConHoy;
let cookie: string;

function cuenta(id: string, extra: Record<string, unknown> = {}) {
  doble.poner("cuenta_social", { id, cliente_id: ID_HUGO, red: "instagram", usuario: id.toLowerCase(), clipper_id: MATEO.id, compartida: false, ubicacion: null, zernio_cuenta_id: null, ...extra });
}

async function entrar(rol: string) {
  doble.membresia(MATEO.id, ID_HUGO, rol);
  cookie = (await entrarComo(MATEO)).cookie;
}

const leer = async () => {
  const r = await ruta.GET(peticion("GET", "/api/central/objetivos?zona=Europe/Madrid", { cookie }));
  expect(r.status).toBe(200);
  return r.json();
};

beforeEach(() => {
  ({ db } = prepararApp());
  activarModoCentral();
  doble = new DobleConHoy().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.poner("ajuste_global", { id: "global", ubicacion_modo: "por_cuenta" });
  cuenta("CA", { meta_reels_dia: 2, meta_trials_dia: 1 });
  cuenta("CB", { clipper_id: OTRO, compartida: true, meta_reels_dia: 1 });
  doble.pubs = [
    { id: "P1", cuenta_social_id: "CA", tipo: "feed", publicada_en: new Date().toISOString() },
    { id: "P2", cuenta_social_id: "CB", tipo: "trial", publicada_en: new Date().toISOString() },
  ];
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("GET /api/central/objetivos", () => {
  it("el admin: todas las cuentas con sus metas, lo de hoy (feed → normal) y que puede editar metas", async () => {
    await entrar("admin");
    const j = await leer();
    expect(j.cuentas.map((c: { id: string; meta_reels_dia: number }) => [c.id, c.meta_reels_dia])).toEqual([["CA", 2], ["CB", 1]]);
    expect(j.publicaciones).toEqual([
      { id: "P1", estado: "publicada", tipo: "normal", cuenta_social_id: "CA", publicada_en: expect.any(String) },
      { id: "P2", estado: "publicada", tipo: "trial", cuenta_social_id: "CB", publicada_en: expect.any(String) },
    ]);
    expect(doble.zona).toBe("Europe/Madrid");
    expect(j).toMatchObject({ puede_editar_metas: true, sin_conexion: false, versiones_listas: { CA: 0, CB: 0 } });
  });

  it("el clipper: solo sus cuentas asignadas y no edita metas", async () => {
    await entrar("clipper");
    const j = await leer();
    expect(j.cuentas.map((c: { id: string }) => c.id)).toEqual(["CA"]);
    expect(j.puede_editar_metas).toBe(false);
  });

  it("sin red: lo último leído y sin_conexion", async () => {
    await entrar("director");
    await leer();
    doble.caido = true;
    const j = await leer();
    expect(j.sin_conexion).toBe(true);
    expect(j.publicaciones.map((p: { id: string }) => p.id)).toEqual(["P1", "P2"]);
    expect(j.cuentas).toHaveLength(2);
    expect(db.prepare("SELECT COUNT(*) AS n FROM cuenta_social").get()).toEqual({ n: 2 });
  });
});
