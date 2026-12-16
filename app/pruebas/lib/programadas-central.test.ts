// T4 (hallazgo 3 de la auditoría v2, V2-FR-026/027): lo programado también sube al central (para las reglas entre
// equipos), y se pone al día al publicarse o fallar. Y el aviso 6:1 solo cuenta Reels de feed. Doble del central y
// Zernio simulado (MCLIPS_SIMULAR=1), nunca servicios reales.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { nuevoId } from "@/lib/ulid";
import { prepararPublicacion, publicar, resolverDudosas } from "@/lib/publicaciones";
import { aplicarEstadoPost } from "@/lib/estado-publicacion";
import { registrarError } from "@/lib/registro";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let ids: Ids;
let cuenta: string;
let token: string;

const enBandeja = (tabla: string) =>
  (db.prepare("SELECT fila FROM bandeja_central WHERE tabla = ? ORDER BY id").all(tabla) as { fila: string }[]).map((f) => JSON.parse(f.fila) as Record<string, unknown>);
const dentroDe = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

async function programar(min: number) {
  const { version } = crearVersion(db, datos, ids);
  const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial", programada_para: dentroDe(min) });
  return publicar(db, ids, p, { tokenCentral: token });
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_SIMULAR = "1";
  olvidarTokens();
  reiniciarLimites();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  activarModoCentral();
  const s = await entrarComo(MATEO);
  token = (await tokenCentralDe(s.tokenLocal))!;
  ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
  cuenta = crearCuenta(db, ids);
  db.prepare("DELETE FROM bandeja_central").run();
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("lo programado sube al central (V2-FR-026)", () => {
  it("una programada va a la bandeja pendiente, con su hora y su id de Zernio, sin evento «subido»", async () => {
    const hecha = await programar(120);
    expect(hecha.estado).toBe("pendiente");
    const filas = enBandeja("publicacion");
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ id: hecha.id, estado: "pendiente", publicada_en: hecha.publicada_en, zernio_post_id: hecha.zernio_post_id, tipo: "trial" });
    expect(hecha.zernio_post_id).toBeTruthy();
    expect(enBandeja("evento_clip")).toEqual([]);
  });

  it("al publicarse, la misma fila vuelve a subir como publicada, con su evento «subido»", async () => {
    const hecha = await programar(120);
    db.prepare("DELETE FROM bandeja_central").run();
    const cuando = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    expect(aplicarEstadoPost(db, ids, hecha.id, { _id: hecha.zernio_post_id!, status: "published", publishedAt: cuando }, "prueba")).toBe("publicada");
    expect(enBandeja("publicacion")).toMatchObject([{ id: hecha.id, estado: "publicada", publicada_en: cuando }]);
    expect(enBandeja("evento_clip")).toMatchObject([{ id: hecha.id, tipo: "subido" }]);
  });

  it("al fallar una programada, sube como fallida (deja de contar en las reglas del central)", async () => {
    const hecha = await programar(120);
    db.prepare("DELETE FROM bandeja_central").run();
    expect(aplicarEstadoPost(db, ids, hecha.id, { _id: hecha.zernio_post_id!, status: "failed", platforms: [{ platform: "instagram", status: "failed", errorMessage: "x" }] }, "prueba")).toBe("fallida");
    expect(enBandeja("publicacion")).toMatchObject([{ id: hecha.id, estado: "fallida" }]);
    expect(enBandeja("evento_clip")).toEqual([]);
  });

  it("una «pendiente» sin hora (en curso, nunca subida) que falla no sube al central", () => {
    const { version } = crearVersion(db, datos, ids);
    const id = nuevoId();
    const t = new Date().toISOString();
    db.prepare(
      "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'pendiente', 'z-curso', ?, ?)",
    ).run(id, ids.marca_id, ids.persona_id, version, cuenta, t, t);
    expect(aplicarEstadoPost(db, ids, id, { _id: "z-curso", status: "failed" }, "prueba")).toBe("fallida");
    expect(enBandeja("publicacion")).toEqual([]);
  });

  it("una programada dudosa que a las 24 h no aparece en Zernio sube como fallida", async () => {
    const { version } = crearVersion(db, datos, ids);
    const id = nuevoId();
    const viejo = hace(25 * 60);
    const e = registrarError(db, { ...ids, sitio: "prueba", texto: "sin respuesta" });
    db.prepare(
      "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, texto, error_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'pendiente', ?, 'texto que no está en Zernio', ?, ?, ?)",
    ).run(id, ids.marca_id, ids.persona_id, version, cuenta, dentroDe(60), e.id, viejo, viejo);
    db.prepare("DELETE FROM bandeja_central").run();
    const r = await resolverDudosas(db, ids, { simular: true });
    expect(r.fallidas).toEqual([id]);
    expect(enBandeja("publicacion")).toMatchObject([{ id, estado: "fallida" }]);
  });

  it("en modo local no encola nada", async () => {
    desactivarModoCentral();
    const { version } = crearVersion(db, datos, ids);
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial", programada_para: dentroDe(120) });
    const hecha = await publicar(db, ids, p);
    expect(hecha.estado).toBe("pendiente");
    expect(enBandeja("publicacion")).toEqual([]);
  });
});

describe("aviso 6:1 (V2-FR-027): solo los Reels de feed cuentan como feed", () => {
  const publicadaLocal = (p: { cuando: string; tipo: "trial" | "normal"; carrusel?: boolean }) => {
    const id = nuevoId();
    const version = p.carrusel ? null : crearVersion(db, datos, ids).version;
    let carrusel: string | null = null;
    if (p.carrusel) {
      carrusel = nuevoId();
      db.prepare("INSERT INTO carrusel (id, marca_id, persona_id, origen, fase, creado_en, actualizado_en) VALUES (?, ?, ?, 'guion', 'cerrado', ?, ?)").run(carrusel, ids.marca_id, ids.persona_id, p.cuando, p.cuando);
    }
    db.prepare(
      "INSERT INTO publicacion (id, marca_id, persona_id, version_id, carrusel_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 'publicada', ?, ?, ?)",
    ).run(id, ids.marca_id, ids.persona_id, version, carrusel, cuenta, p.tipo, p.cuando, p.cuando, p.cuando);
  };

  it("6 trials y 1 carrusel local: el 7.º trial avisa (el carrusel no es un reel de feed)", () => {
    for (let i = 0; i < 6; i++) publicadaLocal({ cuando: hace(60 * 24 * (i + 1) + 60), tipo: "trial" });
    publicadaLocal({ cuando: hace(60 * 24 * 8), tipo: "normal", carrusel: true });
    const { version } = crearVersion(db, datos, ids);
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), { externas: [] });
    expect(p.avisos.join(" ")).toMatch(/7 Trial Reels por 0 reeles de feed/);
  });

  it("carruseles y fijados de otros equipos tampoco cuentan como feed; un Reel de feed sí", () => {
    for (let i = 0; i < 6; i++) publicadaLocal({ cuando: hace(60 * 24 * (i + 1) + 60), tipo: "trial" });
    const otros = [
      { id: "C1", huella_dhash: "c", tipo: "carrusel", publicada_en: hace(60 * 24 * 9) },
      { id: "X1", huella_dhash: "f", tipo: "fijado", publicada_en: hace(60 * 24 * 10) },
    ];
    const { version } = crearVersion(db, datos, ids);
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), { externas: otros });
    expect(p.avisos.join(" ")).toMatch(/7 Trial Reels por 0 reeles de feed/);
    const conFeed = [...otros, { id: "F1", huella_dhash: "r", tipo: "feed", publicada_en: hace(60 * 24 * 11) }];
    const q = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), { externas: conFeed });
    expect(q.avisos.join(" ")).toMatch(/7 Trial Reels por 1 reel de feed/);
  });
});
