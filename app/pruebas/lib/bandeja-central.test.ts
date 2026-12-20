// B4 · bandeja hacia el central (Review Focus 2 y 4): lo local sigue funcionando con el central caído y lo que va al
// central se reintenta sin duplicar. Doble del central y Zernio simulado (MCLIPS_SIMULAR=1), nunca servicios reales.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { encolarCentral, vaciarBandeja } from "@/lib/central/bandeja";
import { salirCentral, tokenCentralDe } from "@/lib/central/sesion-central";
import { registrarActividad, registrarError } from "@/lib/registro";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";

vi.mock("@/lib/motores", async (original) => {
  const real = await original<typeof import("@/lib/motores")>();
  // Solo el motor «limpiar» que lanza el gancho de versiones: devuelve el mismo vídeo como limpio (sin Python).
  return {
    ...real,
    ejecutarMotor: async (p: { motor: string; entradas: Record<string, string> }) => {
      if (p.motor !== "limpiar") throw new Error(`motor inesperado en la prueba: ${p.motor}`);
      return { estado: "ok", archivos: [{ ruta: "limpio.mp4", ruta_absoluta: p.entradas.video, tipo: "video", bytes: 1 }], datos: {}, avisos: [], tiempos_s: {}, carpeta: path.dirname(p.entradas.video) };
    },
  };
});

let db: Database.Database;
let datos: string;
let doble: DobleCentral;

const bandeja = () => db.prepare("SELECT * FROM bandeja_central ORDER BY id").all() as { id: string; tabla: string; fila: string; intentos: number; ultimo_error: string | null }[];

beforeEach(() => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("modo local", () => {
  it("encolarCentral no escribe nada y registrar en Logs no encola", () => {
    const ahora = new Date().toISOString();
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P1', 'a@b.c', 'x', 'y', ?, ?)").run(ahora, ahora);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M1', 'Maestria', ?, ?)").run(ahora, ahora);
    encolarCentral(db, "actividad", { id: "X1" });
    registrarActividad(db, { marca_id: "M1", persona_id: "P1", quien: "persona", tipo: "prueba", donde: "aquí", resultado: "ok" });
    registrarError(db, { marca_id: "M1", persona_id: "P1", sitio: "aquí", texto: "falló" });
    expect(bandeja()).toEqual([]);
  });
});

describe("modo central", () => {
  let ids: Ids;
  let tokenLocal: string;
  let cookie: string;

  beforeEach(async () => {
    activarModoCentral();
    ({ cookie, tokenLocal } = await entrarComo(MATEO));
    ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
    db.prepare("DELETE FROM bandeja_central").run();
  });

  const token = async () => (await tokenCentralDe(tokenLocal))!;

  it("registrarActividad y registrarError encolan su fila con el mismo id que la local", () => {
    registrarActividad(db, { ...ids, quien: "persona", tipo: "prueba.hacer", donde: "POST /api/x", resultado: "ok" });
    const e = registrarError(db, { ...ids, sitio: "aquí", texto: "falló algo", codigo: "x" });
    const [a, b] = bandeja();
    expect(a.tabla).toBe("actividad");
    const fa = JSON.parse(a.fila);
    const local = db.prepare("SELECT id FROM actividad").get() as { id: string };
    expect(fa).toMatchObject({ id: local.id, cliente_id: ID_HUGO, persona_id: MATEO.id, rol: "clipper", quien: "persona", tipo: "prueba.hacer", donde: "POST /api/x", resultado: "ok" });
    expect(b.tabla).toBe("error_app");
    expect(JSON.parse(b.fila)).toMatchObject({ id: e.id, cliente_id: ID_HUGO, persona_id: MATEO.id, sitio: "aquí", texto: "falló algo", codigo: "x" });
  });

  it("con el central caído la fila se queda con intentos = 1 y al volver se envía una vez", async () => {
    const t = await token();
    encolarCentral(db, "actividad", { id: "01JACT0000000000000000000A", cliente_id: ID_HUGO, persona_id: MATEO.id, quien: "persona", tipo: "x", donde: "y", resultado: "ok" });
    doble.caido = true;
    expect(await vaciarBandeja(db, t)).toEqual({ enviadas: 0, fallidas: 1 });
    expect(bandeja()).toMatchObject([{ intentos: 1 }]);
    expect(bandeja()[0].ultimo_error).toMatch(/fetch failed/);
    doble.caido = false;
    expect(await vaciarBandeja(db, t)).toEqual({ enviadas: 1, fallidas: 0 });
    expect(bandeja()).toEqual([]);
    expect(doble.filas("actividad")).toHaveLength(1);
    expect(await vaciarBandeja(db, t)).toEqual({ enviadas: 0, fallidas: 0 });
    expect(doble.llamadas.upsert).toBe(1);
  });

  it("actividad y error_app: enviar dos veces la misma fila no la duplica ni la cambia (ignoreDuplicates, contrato de A)", async () => {
    const fila = { id: "01JACT0000000000000000000B", cliente_id: ID_HUGO, persona_id: MATEO.id, quien: "persona", tipo: "x", donde: "y", resultado: "ok" };
    encolarCentral(db, "actividad", fila);
    encolarCentral(db, "actividad", { ...fila, resultado: "error 500" });
    const err = { id: "01JERR0000000000000000000B", cliente_id: ID_HUGO, persona_id: MATEO.id, sitio: "s", texto: "t", codigo: null };
    encolarCentral(db, "error_app", err);
    encolarCentral(db, "error_app", { ...err, codigo: "otro" });
    expect(await vaciarBandeja(db, await token())).toEqual({ enviadas: 4, fallidas: 0 });
    expect(doble.filas("actividad")).toHaveLength(1);
    expect(doble.filas("actividad")[0].resultado).toBe("ok");
    expect(doble.filas("error_app")).toHaveLength(1);
    expect(doble.filas("error_app")[0].codigo).toBeNull();
  });

  it("publicacion, evento_clip y metrica: upsert normal por id (la segunda actualiza, sin duplicar)", async () => {
    const pub = { id: "01JPUB0000000000000000000A", cliente_id: ID_HUGO, persona_id: MATEO.id, estado: "pendiente" };
    encolarCentral(db, "publicacion", pub);
    encolarCentral(db, "publicacion", { ...pub, estado: "publicada" });
    const met = { id: "01JMET0000000000000000000A", publicacion_id: pub.id, vistas: 1 };
    encolarCentral(db, "metrica", met);
    encolarCentral(db, "metrica", { ...met, vistas: 5 });
    await vaciarBandeja(db, await token());
    expect(doble.filas("publicacion")).toHaveLength(1);
    expect(doble.filas("publicacion")[0].estado).toBe("publicada");
    expect(doble.filas("metrica")[0].vistas).toBe(5);
  });

  it("un estado viejo que falló no pisa luego al nuevo: al encolar, la copia pendiente del mismo id se cambia por la nueva", async () => {
    const pub = { id: "01JPUB0000000000000000000B", cliente_id: ID_HUGO, persona_id: MATEO.id, estado: "pendiente" };
    encolarCentral(db, "publicacion", pub);
    encolarCentral(db, "publicacion", { ...pub, estado: "fallida" });
    expect(bandeja()).toHaveLength(1);
    // Aunque la primera subida falle una vez, en la central acaba la última.
    doble.fallarUpsert.set("publicacion", "timeout");
    await vaciarBandeja(db, await token());
    await vaciarBandeja(db, await token());
    expect(bandeja()).toEqual([]);
    expect(doble.filas("publicacion")[0].estado).toBe("fallida");
  });

  it("si el central rechaza una fila (p. ej. RLS), esa se queda y las demás pasan", async () => {
    encolarCentral(db, "error_app", { id: "01JERR0000000000000000000A", cliente_id: ID_HUGO, persona_id: MATEO.id, sitio: "s", texto: "t" });
    encolarCentral(db, "actividad", { id: "01JACT0000000000000000000C", cliente_id: ID_HUGO, persona_id: MATEO.id, quien: "persona", tipo: "x", donde: "y", resultado: "ok" });
    doble.fallarUpsert.set("error_app", "new row violates row-level security policy");
    expect(await vaciarBandeja(db, await token())).toEqual({ enviadas: 1, fallidas: 1 });
    expect(bandeja()).toMatchObject([{ tabla: "error_app", intentos: 1 }]);
  });

  /** mateo con el check (ya no en prueba): en el central y en lo último que sabe la sesión local. */
  const darCheck = () => {
    doble.tabla("membresia").get(`m-${MATEO.id}-${ID_HUGO}`)!.en_prueba = false;
    db.prepare("UPDATE sesion_central SET en_prueba = 0").run();
  };
  const pedirVistaPrevia = (cuenta: string, version: string) =>
    previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: version, cuenta_social_id: cuenta, tipo: "trial" } }));

  it("publicar con el central caído sigue funcionando en local; la publicación y su evento «subido» quedan en la bandeja", async () => {
    darCheck();
    doble.caido = true;
    const cuenta = crearCuenta(db, ids);
    const { version, clip } = crearVersion(db, datos, ids);
    const p = await pedirVistaPrevia(cuenta, version);
    expect(p.status).toBe(200);
    const r = await publicarRuta.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: (await p.json()).token_confirmacion } }));
    expect(r.status).toBe(201);
    const pub = (await r.json()).publicacion;
    expect(pub.estado).toBe("publicada");
    expect(await vaciarBandeja(db, await token().catch(() => "x.e30.y"))).toMatchObject({ enviadas: 0 });
    const filas = bandeja().filter((f) => f.tabla === "publicacion" || f.tabla === "evento_clip");
    expect(filas.map((f) => f.tabla).sort()).toEqual(["evento_clip", "publicacion"]);
    expect(filas.every((f) => f.intentos === 1)).toBe(true);
    const fp = JSON.parse(filas.find((f) => f.tabla === "publicacion")!.fila);
    expect(fp).toMatchObject({ id: pub.id, cliente_id: ID_HUGO, cuenta_social_id: cuenta, persona_id: MATEO.id, version_id: version, huella_dhash: `h-${version}`, tipo: "trial", estado: "publicada", zernio_post_id: pub.zernio_post_id });
    const fe = JSON.parse(filas.find((f) => f.tabla === "evento_clip")!.fila);
    expect(fe).toMatchObject({ id: pub.id, cliente_id: ID_HUGO, persona_id: MATEO.id, clip_id: clip, tipo: "subido" });
    doble.caido = false;
    await vaciarBandeja(db, await token());
    expect(doble.filas("publicacion")).toHaveLength(1);
    expect(doble.filas("evento_clip")).toHaveLength(1);
  });

  it("en prueba y con el central caído no publica directo: 403 en_prueba con lo guardado en la sesión", async () => {
    db.prepare("UPDATE sesion_central SET en_prueba = 1").run();
    doble.caido = true;
    const cuenta = crearCuenta(db, ids);
    const { version } = crearVersion(db, datos, ids);
    const p = await pedirVistaPrevia(cuenta, version);
    expect(p.status).toBe(403);
    expect((await p.json()).error.codigo).toBe("en_prueba");
    expect(db.prepare("SELECT COUNT(*) AS n FROM publicacion").get()).toEqual({ n: 0 });
  });

  it("clipper con el central caído y sin nada guardado de en_prueba: 503 sin_conexion (no publica a ciegas)", async () => {
    db.prepare("UPDATE sesion_central SET en_prueba = NULL").run();
    doble.caido = true;
    const cuenta = crearCuenta(db, ids);
    const { version } = crearVersion(db, datos, ids);
    const p = await pedirVistaPrevia(cuenta, version);
    expect(p.status).toBe(503);
    expect((await p.json()).error.codigo).toBe("sin_conexion");
    expect(db.prepare("SELECT COUNT(*) AS n FROM publicacion").get()).toEqual({ n: 0 });
  });

  it("al terminar una pasada de versiones se encola un evento «editado» del clip (id = el del trabajo)", async () => {
    const { gancho } = await import("@/lib/pipeline");
    const { clip } = crearVersion(db, datos, ids);
    const carpeta = fs.mkdtempSync(path.join(datos, "trabajo-"));
    fs.writeFileSync(path.join(carpeta, "v1.mp4"), "video");
    const r = { estado: "ok" as const, archivos: [], datos: { versiones: [{ formato: "vertical_completo", archivo: "v1.mp4", huella_dhash: ["abc"] }] }, avisos: [], tiempos_s: {}, carpeta };
    const ctx = { trabajo_id: "01JTRABAJO0000000000000000", marca_id: ID_HUGO, avisar: () => {} };
    await gancho("versiones")!(db, ctx, { clip_id: clip }, r, { persona_id: MATEO.id });
    const ev = bandeja().filter((f) => f.tabla === "evento_clip").map((f) => JSON.parse(f.fila));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: "01JTRABAJO0000000000000000", cliente_id: ID_HUGO, persona_id: MATEO.id, clip_id: clip, tipo: "editado" });
  });
});

describe("pasada de fondo (instrumentation, cada 60 s)", () => {
  it("en modo local no hace nada", async () => {
    const { pasadaBandeja } = await import("@/lib/central/fondo");
    expect(await pasadaBandeja(db)).toBeNull();
  });

  it("en modo central sin ninguna sesión abierta no envía (no hay con qué token)", async () => {
    activarModoCentral();
    const { pasadaBandeja } = await import("@/lib/central/fondo");
    encolarCentral(db, "actividad", { id: "01JACT0000000000000000000D" });
    expect(await pasadaBandeja(db)).toBeNull();
    expect(bandeja()).toHaveLength(1);
  });

  it("en modo central con una sesión abierta vacía la bandeja con su token", async () => {
    activarModoCentral();
    await entrarComo(MATEO);
    const { pasadaBandeja } = await import("@/lib/central/fondo");
    encolarCentral(db, "actividad", { id: "01JACT0000000000000000000E", cliente_id: ID_HUGO, persona_id: MATEO.id });
    const r = await pasadaBandeja(db);
    expect(r?.enviadas).toBeGreaterThanOrEqual(1);
    expect(bandeja()).toEqual([]);
    expect(doble.tabla("actividad").has("01JACT0000000000000000000E")).toBe(true);
  });
});

describe("D3-2 · dos personas en el mismo equipo", () => {
  const act = (id: string, persona: string) => ({ id, cliente_id: ID_HUGO, persona_id: persona, quien: "persona", tipo: "x", donde: "y", resultado: "ok" });

  it("cada fila sube con el token de SU persona; sin sesión de esa persona espera sin gastar intentos", async () => {
    activarModoCentral();
    doble.usuario(ANA);
    doble.membresia(ANA.id, ID_HUGO, "clipper");
    doble.rlsPersona = true;
    const ana = await entrarComo(ANA);
    await entrarComo(MATEO); // la sesión más reciente es la de mateo
    db.prepare("DELETE FROM bandeja_central").run();
    const { pasadaBandeja } = await import("@/lib/central/fondo");
    encolarCentral(db, "actividad", act("01JACTD320000000000000000A", ANA.id));
    encolarCentral(db, "actividad", act("01JACTD320000000000000000B", MATEO.id));
    expect(await pasadaBandeja(db)).toEqual({ enviadas: 2, fallidas: 0 });
    expect(doble.filas("actividad").map((f) => f.id).sort()).toEqual(["01JACTD320000000000000000A", "01JACTD320000000000000000B"]);
    // Ana se va; lo suyo espera (no se tira tras 10 rechazos) y lo de mateo sigue subiendo.
    await salirCentral(ana.tokenLocal);
    encolarCentral(db, "actividad", act("01JACTD320000000000000000C", ANA.id));
    for (let i = 0; i < 12; i++) await pasadaBandeja(db);
    encolarCentral(db, "actividad", act("01JACTD320000000000000000D", MATEO.id));
    expect(await pasadaBandeja(db)).toEqual({ enviadas: 1, fallidas: 0 });
    expect(bandeja()).toMatchObject([{ tabla: "actividad", intentos: 0 }]);
    expect(JSON.parse(bandeja()[0].fila).id).toBe("01JACTD320000000000000000C");
    // Vuelve Ana: sube.
    await entrarComo(ANA);
    expect(await pasadaBandeja(db)).toEqual({ enviadas: 1, fallidas: 0 });
    expect(bandeja()).toEqual([]);
  });
});
