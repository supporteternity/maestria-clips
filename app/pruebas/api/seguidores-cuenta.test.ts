// GET /api/cuentas/:id/seguidores: los seguidores de la cuenta según Zernio (GET /v1/accounts, lectura gratis), para que
// Publicar arranque en «Post normal» si la cuenta no llega a 200 (Instagram rechaza el Trial Reel). Sin dato → null.
// Sin simulación para Zernio solo mientras dura cada llamada y con el fetch global falso: nunca sale a internet.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as seguidores from "@/app/api/cuentas/[id]/seguidores/route";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type Database from "better-sqlite3";

const ZID = "ZID_SEGUIDORES_2";
const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });
const zernio = (r: { status: number; cuerpo: unknown }) =>
  fetchFalso((metodo, url) => (metodo === "GET" && url.pathname.endsWith("/v1/accounts") ? grabada(r.status, r.cuerpo) : grabada(404, { error: "no previsto" })));
const conSeguidores = (n: number) => grabada(200, { hasAnalyticsAccess: true, accounts: [{ _id: ZID, platform: "instagram", followersCount: n }] });

let db: Database.Database;
let cookie: string;

async function crearCuenta(usuario: string, zernio_cuenta_id?: string): Promise<string> {
  const r = await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario, ...(zernio_cuenta_id ? { zernio_cuenta_id } : {}) } }));
  return (await r.json()).cuenta.id;
}

async function pedir(id: string, f: ReturnType<typeof fetchFalso>): Promise<Response> {
  const antes = process.env.MCLIPS_SIMULAR;
  process.env.MCLIPS_SIMULAR = "0";
  vi.stubGlobal("fetch", f.fetch);
  try {
    return await seguidores.GET(peticion("GET", `/api/cuentas/${id}/seguidores`, { cookie }), { params: Promise.resolve({ id }) });
  } finally {
    process.env.MCLIPS_SIMULAR = antes;
    vi.unstubAllGlobals();
  }
}

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  const ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  guardarClave(db, ids, "zernio", "zk_clave_de_prueba_seguidores_5678");
});
afterEach(() => vi.unstubAllGlobals());

describe("GET /api/cuentas/:id/seguidores", () => {
  it("devuelve los seguidores que da Zernio", async () => {
    const id = await crearCuenta("pocos_seguidores", ZID);
    const r = await pedir(id, zernio(conSeguidores(87)));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ seguidores: 87 });
  });

  it("sin dato (cuenta sin Zernio, Zernio falla o no la conoce) → null, sin error", async () => {
    const sinZernio = await crearCuenta("sin_zernio");
    const f = zernio(conSeguidores(87));
    expect(await (await pedir(sinZernio, f)).json()).toEqual({ seguidores: null });
    expect(f.llamadas.length).toBe(0);
    const id = await crearCuenta("con_zernio", ZID);
    expect(await (await pedir(id, zernio(grabada(500, { error: "caído" })))).json()).toEqual({ seguidores: null });
    expect(await (await pedir(id, zernio(grabada(200, { accounts: [] })))).json()).toEqual({ seguidores: null });
  });

  it("una cuenta que no existe → 404", async () => {
    const r = await pedir("no-existe", zernio(conSeguidores(87)));
    expect(r.status).toBe(404);
  });
});
