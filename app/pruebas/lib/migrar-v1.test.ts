// B6 · paso de una instalación v1 al central (V2-FR-005): la marca sube como cliente (mismo id) con sus cuentas,
// publicaciones y métricas, por la bandeja de B4. Solo superadmin; repetirla no duplica. Doble del central.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearBaseV1, entrarComo, type Ids } from "../central-fixtura";
import { migrarV1 } from "@/lib/central/migrar-v1";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import * as migrar from "@/app/api/central/migrar/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let v1: Ids;

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  v1 = await crearBaseV1(db, datos);
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(FERNANDO);
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

const cifras = () => ({
  cliente: doble.filas("cliente").filter((c) => c.id === v1.marca_id).length,
  cuentas: doble.filas("cuenta_social").length,
  publicaciones: doble.filas("publicacion").length,
  metricas: doble.filas("metrica").length,
});

describe("migrarV1", () => {
  it("sube 1 marca como cliente (mismo id), 2 cuentas, 3 publicaciones y 6 métricas", async () => {
    const { tokenLocal } = await entrarComo(FERNANDO);
    const r = await migrarV1(db, (await tokenCentralDe(tokenLocal))!);
    expect(r).toEqual({ cliente_id: v1.marca_id, cuentas: 2, publicaciones: 3, metricas: 6 });
    expect(cifras()).toEqual({ cliente: 1, cuentas: 2, publicaciones: 3, metricas: 6 });
    expect(doble.tabla("cliente").get(v1.marca_id)!.nombre).toBe("Maestria");
    // La persona v1 no existe en el central: las publicaciones quedan a nombre de quien migra (la RLS lo exige).
    expect(doble.filas("publicacion").every((p) => p.persona_id === FERNANDO.id && p.cliente_id === v1.marca_id)).toBe(true);
    expect(doble.filas("publicacion").map((p) => p.tipo).sort()).toEqual(["feed", "trial", "trial"]);
    expect(doble.filas("metrica").map((m) => m.vistas).sort()).toEqual([100, 100, 100, 200, 200, 200]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM bandeja_central").get()).toEqual({ n: 0 });
  });

  it("no sube las publicaciones (ni sus métricas) de cuentas borradas: el central las rechazaría (hallazgo 18)", async () => {
    db.prepare("UPDATE cuenta_social SET eliminado_en = ? WHERE usuario = 'dos'").run(new Date().toISOString());
    const { tokenLocal } = await entrarComo(FERNANDO);
    const r = await migrarV1(db, (await tokenCentralDe(tokenLocal))!);
    expect(r).toEqual({ cliente_id: v1.marca_id, cuentas: 1, publicaciones: 2, metricas: 4 });
    expect(cifras()).toEqual({ cliente: 1, cuentas: 1, publicaciones: 2, metricas: 4 });
    const vivas = new Set(doble.filas("cuenta_social").map((c) => c.id));
    expect(doble.filas("publicacion").every((p) => vivas.has(p.cuenta_social_id))).toBe(true);
  });

  it("dos pasadas dejan las mismas cifras en el central (upsert por id)", async () => {
    const { tokenLocal } = await entrarComo(FERNANDO);
    const t = (await tokenCentralDe(tokenLocal))!;
    await migrarV1(db, t);
    const r2 = await migrarV1(db, t);
    expect(r2).toEqual({ cliente_id: v1.marca_id, cuentas: 2, publicaciones: 3, metricas: 6 });
    expect(cifras()).toEqual({ cliente: 1, cuentas: 2, publicaciones: 3, metricas: 6 });
  });

  it("con el central caído responde sin_conexion; la siguiente pasada sube todo sin duplicar", async () => {
    const { tokenLocal } = await entrarComo(FERNANDO);
    const t = (await tokenCentralDe(tokenLocal))!;
    doble.caido = true;
    await expect(migrarV1(db, t)).rejects.toMatchObject({ codigo: "sin_conexion" });
    doble.caido = false;
    await migrarV1(db, t);
    expect(cifras()).toEqual({ cliente: 1, cuentas: 2, publicaciones: 3, metricas: 6 });
  });

  it("un no superadmin → 403 sin_permiso y no sube nada", async () => {
    const { tokenLocal } = await entrarComo(MATEO);
    await expect(migrarV1(db, (await tokenCentralDe(tokenLocal))!)).rejects.toMatchObject({ codigo: "sin_permiso", estado: 403 });
    expect(cifras()).toEqual({ cliente: 0, cuentas: 0, publicaciones: 0, metricas: 0 });
  });
});

describe("POST /api/central/migrar", () => {
  it("superadmin → 200 con las cifras", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const r = await migrar.POST(peticion("POST", "/api/central/migrar", { cookie, cuerpo: {} }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ cliente_id: v1.marca_id, cuentas: 2, publicaciones: 3, metricas: 6 });
  });

  it("no superadmin → 403", async () => {
    const { cookie } = await entrarComo(MATEO);
    const r = await migrar.POST(peticion("POST", "/api/central/migrar", { cookie, cuerpo: {} }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
  });

  it("una marca que no existe → 404", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const r = await migrar.POST(peticion("POST", "/api/central/migrar", { cookie, cuerpo: { marca_id: "01JNOEXISTE000000000000000" } }));
    expect(r.status).toBe(404);
  });
});
