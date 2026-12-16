// R5 · 2e (T6, 20261218001200_publicacion_protegida.sql): el central no deja crear publicaciones al admin de clippers
// ni al usuario (publicacion_crear). La app lo para ANTES de publicar en Zernio: si no, la publicación sale, la bandeja
// no la puede subir, la reintenta y acaba en Errores. Fijados y carruseles de un clipper en prueba ya los para
// exigirPublicarDirecto (aquí se fija también). Doble del central y Zernio simulado (MCLIPS_SIMULAR=1).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { atenderEncargos } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { comprobarPublicarDirectoDePersona } from "@/lib/publicaciones";
import { nuevoId } from "@/lib/ulid";
import * as vistaPrevia from "@/app/api/publicaciones/vista-previa/route";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;

const NAVARRO = "6b1d2a3c-0000-4000-8000-00000000000d";
const COORD = { id: "6b1d2a3c-0000-4000-8000-00000000000f", email: "coord@prueba.local", contrasena: "prueba-1234" };
const HUGO = { id: "6b1d2a3c-0000-4000-8000-000000000010", email: "hugo@prueba.local", contrasena: "prueba-1234" };

beforeEach(() => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_SIMULAR = "1";
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.usuario(MATEO);
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.usuario(COORD);
  doble.membresia(COORD.id, ID_HUGO, "admin_clippers");
  doble.usuario(HUGO);
  doble.membresia(HUGO.id, ID_HUGO, "usuario");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

async function preparar(u: { id: string; email: string; contrasena: string }): Promise<{ token: string; ids: Ids; cuenta: string; version: string; cookie: string }> {
  const s = await entrarComo(u);
  const token = (await tokenCentralDe(s.tokenLocal))!;
  const ids = { marca_id: ID_HUGO, persona_id: u.id };
  const cuenta = crearCuenta(db, ids, `cuenta_${u.id.slice(-4)}`);
  const { version } = crearVersion(db, datos, ids);
  return { token, ids, cuenta, version, cookie: s.cookie };
}

function encargo(ejecuta: string, d: Record<string, unknown>): string {
  const id = nuevoId();
  doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO, ejecuta, tipo: "publicar", datos: d, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
  return id;
}

const publicadas = () => (db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n;

describe("encargo publicar de un rol que no publica (T6)", () => {
  for (const [nombre, u] of [["admin de clippers", COORD], ["usuario", HUGO]] as const) {
    it(`${nombre}: el encargo acaba fallido con sin_permiso y no se publica nada`, async () => {
      const { token, cuenta, version } = await preparar(u);
      const id = encargo(u.id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
      expect(await atenderEncargos(db, token)).toBe(1);
      const e = doble.tabla("encargo").get(id)!;
      expect(e.estado).toBe("fallido");
      expect((e.resultado as { codigo: string }).codigo).toBe("sin_permiso");
      expect(publicadas()).toBe(0);
    });
  }

  it("el clipper con un encargo aprobado por otra persona sí publica", async () => {
    const { token, cuenta, version } = await preparar(MATEO);
    const id = encargo(MATEO.id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(doble.tabla("encargo").get(id)!.estado).toBe("hecho");
    expect(publicadas()).toBe(1);
  });
});

describe("caminos directos: ya parados antes de publicar", () => {
  it("fijados del clipper en prueba y del admin de clippers: 403", async () => {
    await preparar(MATEO);
    await expect(comprobarPublicarDirectoDePersona(db, MATEO.id, ID_HUGO, "clipper")).rejects.toMatchObject({ codigo: "en_prueba", estado: 403 });
    await preparar(COORD);
    await expect(comprobarPublicarDirectoDePersona(db, COORD.id, ID_HUGO, "admin_clippers")).rejects.toMatchObject({ codigo: "sin_permiso", estado: 403 });
  });

  it("un carrusel del clipper en prueba (vista previa): 403 en_prueba", async () => {
    const { cookie, cuenta } = await preparar(MATEO);
    const r = await vistaPrevia.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { carrusel_id: nuevoId(), cuenta_social_id: cuenta, tipo: "normal" } }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("en_prueba");
  });
});
