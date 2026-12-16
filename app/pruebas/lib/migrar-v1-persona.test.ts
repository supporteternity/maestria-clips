// S1 · V2-FR-005: la persona de la v1 es quien migra (el superadmin). En el central ya sube así; en local, las
// publicaciones de la v1 pasan a esa persona para que, si vuelven a la bandeja, no lleven el ULID de la persona v1
// (que no existe en el central). Diseño: docs/superpowers/specs/2026-12-16-entrar-sin-red-design.md §2.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { DobleCentral, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearBaseV1, entrarComo, type Ids } from "../central-fixtura";
import { migrarV1, previaMigrarV1 } from "@/lib/central/migrar-v1";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { filaPublicacion } from "@/lib/central/bandeja";

let db: Database.Database;
let datos: string;
let doble: DobleCentral | undefined;

beforeEach(() => {
  ({ db, datos } = prepararApp());
});

afterEach(() => {
  doble?.quitar();
  doble = undefined;
  desactivarModoCentral();
});

function central(): DobleCentral {
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(FERNANDO);
  return doble;
}

describe("migrarV1 y la persona de la v1", () => {
  let v1: Ids;
  beforeEach(async () => {
    v1 = await crearBaseV1(db, datos);
    central();
  });

  it("las publicaciones locales de la v1 pasan a quien migra; la persona v1 sigue en el equipo", async () => {
    const { tokenLocal } = await entrarComo(FERNANDO);
    await migrarV1(db, (await tokenCentralDe(tokenLocal))!);
    const pubs = db.prepare("SELECT id, persona_id FROM publicacion WHERE marca_id = ?").all(v1.marca_id) as { id: string; persona_id: string }[];
    expect(pubs).toHaveLength(3);
    expect(pubs.every((p) => p.persona_id === FERNANDO.id)).toBe(true);
    // Si una vuelve a la bandeja (p. ej. al quedar publicada), va a nombre del superadmin, no del ULID de la v1.
    expect(pubs.every((p) => filaPublicacion(db, p.id)!.persona_id === FERNANDO.id)).toBe(true);
    expect(db.prepare("SELECT 1 AS si FROM persona WHERE id = ?").get(v1.persona_id)).toEqual({ si: 1 });
  });

  it("si el central no responde, no cambia nada en local", async () => {
    const { tokenLocal } = await entrarComo(FERNANDO);
    const t = (await tokenCentralDe(tokenLocal))!;
    doble!.caido = true;
    await expect(migrarV1(db, t)).rejects.toMatchObject({ codigo: "sin_conexion" });
    const pubs = db.prepare("SELECT persona_id FROM publicacion WHERE marca_id = ?").all(v1.marca_id) as { persona_id: string }[];
    expect(pubs.every((p) => p.persona_id === v1.persona_id)).toBe(true);
  });
});

describe("previaMigrarV1 sin instalación v1", () => {
  it("de_v1 es false aunque la persona del central tenga su verificador para entrar sin red y haya un cliente local", async () => {
    const d = central();
    d.cliente(ID_HUGO, "Hugo · Digital Guidance");
    const { tokenLocal } = await entrarComo(FERNANDO);
    expect(db.prepare("SELECT hash_contrasena FROM persona WHERE id = ?").get(FERNANDO.id)).toMatchObject({ hash_contrasena: expect.stringMatching(/^central:/) });
    const p = await previaMigrarV1(db, (await tokenCentralDe(tokenLocal))!);
    expect(p.marca?.id).toBe(ID_HUGO);
    expect(p.de_v1).toBe(false);
  });
});
