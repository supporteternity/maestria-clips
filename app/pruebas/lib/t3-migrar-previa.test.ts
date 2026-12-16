// T3 · V2-FR-005: vista previa de «Pasar mis datos de la v1» (Ajustes → Servidor central). Cuenta lo que se subiría sin
// encolar ni enviar nada; solo el superadmin. Doble del central, nunca el real.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, FERNANDO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearBaseV1, entrarComo, type Ids } from "../central-fixtura";
import { previaMigrarV1 } from "@/lib/central/migrar-v1";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import * as migrar from "@/app/api/central/migrar/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;

const enCola = () => (db.prepare("SELECT COUNT(*) AS n FROM bandeja_central").get() as { n: number }).n;

beforeEach(() => {
  ({ db, datos } = prepararApp());
});

afterEach(() => {
  doble?.quitar();
  desactivarModoCentral();
});

function central() {
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(FERNANDO);
  doble.usuario(MATEO);
}

describe("con una instalación v1", () => {
  let v1: Ids;
  beforeEach(async () => {
    v1 = await crearBaseV1(db, datos);
    central();
  });

  it("previaMigrarV1 cuenta la marca, 2 cuentas, 3 publicaciones y 6 métricas y no encola ni sube nada", async () => {
    const { tokenLocal } = await entrarComo(FERNANDO);
    const p = await previaMigrarV1(db, (await tokenCentralDe(tokenLocal))!);
    expect(p).toEqual({ de_v1: true, marca: { id: v1.marca_id, nombre: "Maestria" }, cuentas: 2, publicaciones: 3, metricas: 6 });
    expect(enCola()).toBe(0);
    expect(doble.filas("cliente")).toEqual([]);
  });

  it("GET /api/central/migrar: el superadmin ve la vista previa", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const r = await migrar.GET(peticion("GET", "/api/central/migrar", { cookie }));
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.json()).toMatchObject({ de_v1: true, cuentas: 2, publicaciones: 3, metricas: 6 });
  });

  it("GET /api/central/migrar: un clipper → 403", async () => {
    const { cookie } = await entrarComo(MATEO);
    const r = await migrar.GET(peticion("GET", "/api/central/migrar", { cookie }));
    expect(r.status).toBe(403);
  });
});

describe("sin instalación v1 (solo el central)", () => {
  it("de_v1 es false: no hay cuenta local de la v1 que pasar", async () => {
    central();
    const { tokenLocal } = await entrarComo(FERNANDO);
    const p = await previaMigrarV1(db, (await tokenCentralDe(tokenLocal))!);
    expect(p.de_v1).toBe(false);
  });
});
