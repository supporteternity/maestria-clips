// F4b (V2-FR-026/027, Review Focus 2): las reglas FR-031 con lo de todos los equipos en esa cuenta, el aviso 6:1 y el
// bloqueo del clipper en prueba. Doble del central y Zernio simulado (MCLIPS_SIMULAR=1).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { atenderEncargos } from "@/lib/central/encargos";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { nuevoId } from "@/lib/ulid";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";
import {
  prepararPublicacion,
  publicar,
  publicacionesDeCuenta,
  avisoFeed,
  exigirPublicarDirecto,
  type PublicacionDeCuenta,
} from "@/lib/publicaciones";
import { ErrorApiLocal } from "@/lib/api";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let ids: Ids;
let cuenta: string;
let token: string;
let cookie: string;
/** Lo que devuelve el central en `publicaciones_de_cuenta` (lo de otros clippers y equipos). */
let externas: PublicacionDeCuenta[];
let rpcCaida: boolean;
let pedidas: { cuenta: string; desde: string }[];

const LUCIA = "6b1d2a3c-0000-4000-8000-00000000000e";
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const HUELLA = JSON.stringify(["0123456789abcdef", "fedcba9876543210"]);
// La misma con 3 bits cambiados en cada fotograma (≤ 8 de media: es el mismo vídeo).
const HUELLA_CERCA = JSON.stringify(["0123456789abcde8", "fedcba9876543217"]);

function conHuella(version: string, huella: string) {
  db.prepare("UPDATE version SET huella_dhash = ? WHERE id = ?").run(huella, version);
}

function local(p: { version: string; cuando: string; tipo?: "trial" | "normal"; id?: string }): string {
  const id = p.id ?? nuevoId();
  db.prepare(
    "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 'publicada', ?, ?, ?)",
  ).run(id, ids.marca_id, ids.persona_id, p.version, cuenta, p.tipo ?? "trial", p.cuando, p.cuando, p.cuando);
  return id;
}

function codigo(f: () => unknown): string | null {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof ErrorApiLocal ? e.codigo : String(e);
  }
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_SIMULAR = "1";
  olvidarTokens();
  reiniciarLimites();
  activarModoCentral();
  externas = [];
  rpcCaida = false;
  pedidas = [];
  doble = new DobleCentral();
  // El doble común no sabe de publicaciones_de_cuenta (es de esta fase): se le añade aquí, sin tocarlo.
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t);
    const rpc = c.rpc.bind(c);
    return {
      ...c,
      from: c.from,
      auth: c.auth,
      rpc: async (nombre: string, args?: Record<string, unknown>) => {
        if (nombre !== "publicaciones_de_cuenta") return rpc(nombre as never, args as never);
        if (rpcCaida) return { data: null, error: { message: "TypeError: fetch failed", code: "" } };
        pedidas.push(args as { cuenta: string; desde: string });
        return { data: externas.filter((e) => e.publicada_en >= String(args?.desde)), error: null };
      },
    } as unknown as SupabaseClient;
  });
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper"); // en_prueba: true
  const s = await entrarComo(MATEO);
  cookie = s.cookie;
  token = (await tokenCentralDe(s.tokenLocal))!;
  ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
  cuenta = crearCuenta(db, ids, "hugoestudiooficial");
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

describe("publicacionesDeCuenta (central)", () => {
  it("pide al central las de la cuenta desde una fecha y devuelve huella, tipo y fecha", async () => {
    externas = [{ id: "P1", huella_dhash: HUELLA, tipo: "trial", publicada_en: hace(60 * 48) }];
    const r = await publicacionesDeCuenta(token, cuenta, new Date(Date.now() - 30 * 86_400_000));
    expect(r).toEqual([{ id: "P1", huella_dhash: HUELLA, tipo: "trial", publicada_en: externas[0].publicada_en }]);
    expect(pedidas[0].cuenta).toBe(cuenta);
  });

  it("si el central falla, lanza sin_conexion (503)", async () => {
    rpcCaida = true;
    await expect(publicacionesDeCuenta(token, cuenta, new Date())).rejects.toMatchObject({ codigo: "sin_conexion", estado: 503 });
  });
});

describe("Reglas FR-031 con lo de todos (Review Focus 2)", () => {
  it("lucia publicó en la cuenta compartida hace 2 días: mateo no puede publicar el mismo vídeo (huella a ≤ 8 bits)", () => {
    const { version } = crearVersion(db, datos, ids);
    conHuella(version, HUELLA);
    const de_lucia = [{ id: "PUB-LUCIA", huella_dhash: HUELLA_CERCA, tipo: "trial", publicada_en: hace(60 * 48) }];
    // Sin lo del central, la regla no lo ve (solo hay lo de este equipo).
    expect(codigo(() => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }))).toBeNull();
    expect(codigo(() => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), { externas: de_lucia }))).toBe("regla_4_dias");
  });

  it("10 Trial Reels del día sumando dos equipos bloquean el 11.º", () => {
    const { version } = crearVersion(db, datos, ids);
    for (let i = 0; i < 6; i++) local({ version: crearVersion(db, datos, ids).version, cuando: hace(60 + i * 60) });
    const otros = Array.from({ length: 4 }, (_, i) => ({ id: `OTRO-${i}`, huella_dhash: `h-otro-${i}`, tipo: "trial", publicada_en: hace(60 * 8 + i * 60) }));
    const pedido = { version_id: version, cuenta_social_id: cuenta, tipo: "trial" };
    expect(codigo(() => prepararPublicacion(db, ids.marca_id, pedido, new Date(), { externas: otros.slice(0, 3) }))).toBeNull();
    expect(codigo(() => prepararPublicacion(db, ids.marca_id, pedido, new Date(), { externas: otros }))).toBe("regla_10_al_dia");
  });

  it("lo que ya está en local y también llega del central no cuenta dos veces", () => {
    const { version } = crearVersion(db, datos, ids);
    const propias = Array.from({ length: 9 }, (_, i) => local({ version: crearVersion(db, datos, ids).version, cuando: hace(60 + i * 60) }));
    const eco = propias.map((id, i) => ({ id, huella_dhash: "x", tipo: "trial", publicada_en: hace(60 + i * 60) }));
    expect(codigo(() => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), { externas: eco }))).toBeNull();
  });

  it("menos de 30 min desde la última subida de otro equipo → espera (regla_30_minutos)", () => {
    const { version } = crearVersion(db, datos, ids);
    const otra = [{ id: "OTRO", huella_dhash: "otra", tipo: "feed", publicada_en: hace(10) }];
    expect(codigo(() => prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "normal" }, new Date(), { externas: otra }))).toBe("regla_30_minutos");
  });

  it("publicar() vuelve a mirar el central justo antes de enviar (también desde un encargo)", async () => {
    const { version } = crearVersion(db, datos, ids);
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    externas = [{ id: "OTRO", huella_dhash: "otra", tipo: "trial", publicada_en: hace(5) }];
    await expect(publicar(db, ids, p, { tokenCentral: token })).rejects.toMatchObject({ codigo: "regla_30_minutos" });
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
  });

  it("si el central no responde, publica con lo de este equipo y lo avisa", async () => {
    rpcCaida = true;
    const { version } = crearVersion(db, datos, ids);
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    const hecha = await publicar(db, ids, p, { tokenCentral: token });
    expect(hecha.estado).toBe("publicada");
    expect(hecha.avisos.join(" ")).toMatch(/servidor central/);
    expect(hecha.avisos_en.join(" ")).toMatch(/central server/);
  });
});

describe("avisoFeed (V2-FR-027): más de 6 Trial Reels por cada reel de feed avisa, sin bloquear", () => {
  const pubs = (trials: number, feed: number) => [...Array(trials).fill({ tipo: "trial" }), ...Array(feed).fill({ tipo: "feed" })];
  it("cuenta trials y feed y avisa solo por encima de 6:1", () => {
    expect(avisoFeed(pubs(7, 1))).toEqual({ trials: 7, feed: 1, aviso: true });
    expect(avisoFeed(pubs(6, 1))).toEqual({ trials: 6, feed: 1, aviso: false });
    expect(avisoFeed(pubs(7, 0)).aviso).toBe(true); // sin feed: max(feed, 1)
    expect(avisoFeed(pubs(13, 2)).aviso).toBe(true);
    expect(avisoFeed([{ tipo: "normal" }, { tipo: "trial" }])).toEqual({ trials: 1, feed: 1, aviso: false }); // «normal» local = feed
  });

  it("con 6 trials y 1 feed en la cuenta, el 7.º trial avisa y deja publicar", () => {
    const { version } = crearVersion(db, datos, ids);
    for (let i = 0; i < 4; i++) local({ version: crearVersion(db, datos, ids).version, cuando: hace(60 * 24 * (i + 1) + 60) });
    const otros = [
      { id: "T1", huella_dhash: "a", tipo: "trial", publicada_en: hace(60 * 24 * 6) },
      { id: "T2", huella_dhash: "b", tipo: "trial", publicada_en: hace(60 * 24 * 7) },
      { id: "F1", huella_dhash: "c", tipo: "feed", publicada_en: hace(60 * 24 * 8) },
    ];
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, new Date(), { externas: otros });
    expect(p.avisos.join(" ")).toMatch(/7 Trial Reels por 1 reel de feed/);
    expect(p.avisos_en.join(" ")).toMatch(/7 Trial Reels for 1 feed reel/);
    // Un reel normal no avisa (sube el feed).
    const n = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "normal" }, new Date(), { externas: otros });
    expect(n.avisos.join(" ")).not.toMatch(/Trial Reels por/);
  });
});

describe("Clipper en prueba (V2-FR-030/031)", () => {
  it("exigirPublicarDirecto: clipper en prueba → 403 en_prueba «Envíalo a revisión»; con el check, pasa", () => {
    try {
      exigirPublicarDirecto("clipper", true);
      expect.unreachable();
    } catch (e) {
      expect(e).toMatchObject({ codigo: "en_prueba", estado: 403 });
      expect((e as Error).message).toMatch(/Envíalo a revisión/);
    }
    expect(() => exigirPublicarDirecto("clipper", false)).not.toThrow();
    expect(() => exigirPublicarDirecto("director", true)).not.toThrow();
    expect(() => exigirPublicarDirecto("usuario", false)).toThrow(/permiso/);
    expect(() => exigirPublicarDirecto(null, true)).not.toThrow(); // modo local: la v1 no cambia
  });

  it("la vista previa y el confirmar responden 403 en_prueba al clipper en prueba; con el check, deja", async () => {
    const { version } = crearVersion(db, datos, ids);
    const cuerpo = { version_id: version, cuenta_social_id: cuenta, tipo: "trial" };
    const r = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo }));
    expect(r.status).toBe(403);
    const j = await r.json();
    expect(j.error.codigo).toBe("en_prueba");
    const c = await publicarRuta.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: "conf_x" } }));
    expect(c.status).toBe(403);
    // El director le da el check.
    doble.tabla("membresia").get(`m-${MATEO.id}-${ID_HUGO}`)!.en_prueba = false;
    const ok = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo }));
    expect(ok.status).toBe(200);
    // La vista previa ya mira el central.
    expect(pedidas.at(-1)?.cuenta).toBe(cuenta);
  });

  it("con el central caído: sin nada guardado, 503; con en_prueba guardado en la sesión (A1), vale lo guardado", async () => {
    const { version } = crearVersion(db, datos, ids);
    const cuerpo = { version_id: version, cuenta_social_id: cuenta, tipo: "trial" };
    doble.caido = true;
    rpcCaida = true;
    // Sin nada guardado: la columna en_prueba (migración 0031, A1) vacía.
    db.prepare("UPDATE sesion_central SET en_prueba = NULL").run();
    const r = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo }));
    expect(r.status).toBe(503);
    // Lo que A1 guarda al refrescar la sesión (Review Focus 1).
    db.prepare("UPDATE sesion_central SET en_prueba = 1").run();
    expect((await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo }))).status).toBe(403);
    db.prepare("UPDATE sesion_central SET en_prueba = 0").run();
    const ok = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).avisos.join(" ")).toMatch(/No pude consultar el servidor central/);
  });

  it("…pero sí ejecuta un encargo aprobado (el director lo pide; el camino del encargo no pasa por el bloqueo)", async () => {
    const { version } = crearVersion(db, datos, ids);
    const id = nuevoId();
    doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: LUCIA, ejecuta: MATEO.id, tipo: "publicar", datos: { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(doble.tabla("encargo").get(id)!.estado).toBe("hecho");
  });
});

describe("Encargos escalonados de «Aprobar y publicar» (B3): las reglas miran la hora de publicación", () => {
  const dentro = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
  const encargo = (programada_para?: string) => {
    const { version } = crearVersion(db, datos, ids);
    const id = nuevoId();
    const d: Record<string, unknown> = { version_id: version, cuenta_social_id: cuenta, tipo: "trial" };
    if (programada_para) d.programada_para = programada_para;
    doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: LUCIA, ejecuta: MATEO.id, tipo: "publicar", datos: d, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
    return id;
  };

  it("5 encargos a la misma cuenta, el 1.º ya y los demás a 30–45 min del anterior: los 5 quedan hechos", async () => {
    const encargos = [encargo(), encargo(dentro(31)), encargo(dentro(31 + 45)), encargo(dentro(31 + 45 + 30.5)), encargo(dentro(31 + 45 + 30.5 + 38))];
    expect(await atenderEncargos(db, token)).toBe(5);
    expect(encargos.map((id) => doble.tabla("encargo").get(id)!.estado)).toEqual(Array(5).fill("hecho"));
    const estados = db.prepare("SELECT estado FROM publicacion ORDER BY publicada_en").all() as { estado: string }[];
    expect(estados.map((e) => e.estado)).toEqual(["publicada", "pendiente", "pendiente", "pendiente", "pendiente"]);
  });

  // P4-1 (auditoría 17-dic): ya no se para; se reprograma a 31–45 min del otro (la regla se cumple igual).
  it("uno programado a menos de 30 min de otro programado se reprograma a ≥ 31 min de él (P4-1)", async () => {
    const a = encargo(dentro(60));
    const b = encargo(dentro(80));
    expect(await atenderEncargos(db, token)).toBe(2);
    expect(doble.tabla("encargo").get(a)!.estado).toBe("hecho");
    const movido = doble.tabla("encargo").get(b)!;
    expect(movido.estado, JSON.stringify(movido.resultado)).toBe("hecho");
    const r = movido.resultado as { reprogramada: { antes: string; despues: string } };
    expect(Date.parse(r.reprogramada.despues) - Date.parse(dentro(60))).toBeGreaterThanOrEqual(30 * 60_000);
  });
});
