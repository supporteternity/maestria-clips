// F3a · cuentas multi-red (V2-FR-020 a 023). Con el doble del central: bajar las cuentas a la SQLite con el mismo id,
// crear y asignar en el central primero, ubicación por cuenta o global, y la clave de Zernio al Vault (nunca en claro).
// La RLS de verdad (el clipper solo ve las suyas y las compartidas) se prueba contra el local en
// pruebas/central/cuentas-integracion.test.ts.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, params } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { personaDelToken } from "@/lib/central/clientes";
import { sincronizarCuentas, crearCuentaCentral, cambiarCuentaCentral, guardarClaveZernioCentral, pasadaCuentas } from "@/lib/central/cuentas-central";
import { crearCuenta, listarCuentas } from "@/lib/cuentas";
import { ubicacionParaCuenta } from "@/lib/ubicaciones";
import * as cuentasRuta from "@/app/api/cuentas/route";
import * as cuentaRuta from "@/app/api/cuentas/[id]/route";
import * as conexionRuta from "@/app/api/conexiones/[servicio]/route";

/** El doble, más la función del Vault: guarda la clave por persona (como `guardar_clave_zernio`). */
class DobleConVault extends DobleCentral {
  vault = new Map<string, string>();
  override clienteCon(token: string | null): SupabaseClient {
    const c = super.clienteCon(token) as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<unknown> };
    const original = c.rpc;
    c.rpc = async (nombre, args) => {
      if (nombre !== "guardar_clave_zernio") return original(nombre, args);
      if (this.caido) return { data: null, error: { message: "fetch failed", code: "" } };
      this.vault.set(personaDelToken(token!), String(args?.clave));
      return { data: null, error: null };
    };
    return c as unknown as SupabaseClient;
  }
}

const LUCIA = "6b1d2a3c-0000-4000-8000-00000000000e";
let db: Database.Database;
let doble: DobleConVault;
let token: string;
let cookie: string;

function cuentaCentral(id: string, extra: Record<string, unknown> = {}) {
  doble.poner("cuenta_social", { id, cliente_id: ID_HUGO, red: "instagram", usuario: id.toLowerCase(), clipper_id: MATEO.id, compartida: false, ubicacion: null, zernio_cuenta_id: null, ...extra });
}
const local = (id: string) => db.prepare("SELECT * FROM cuenta_social WHERE id = ?").get(id) as Record<string, unknown> | undefined;

beforeEach(async () => {
  ({ db } = prepararApp());
  activarModoCentral();
  doble = new DobleConVault().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.poner("ajuste_global", { id: "global", ubicacion_modo: "por_cuenta" });
  const s = await entrarComo(MATEO);
  cookie = s.cookie;
  token = (await tokenCentralDe(s.tokenLocal))!;
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("sincronizarCuentas: baja las cuentas del central con el mismo id", () => {
  it("crea en la SQLite las 4 redes con su id, clipper y si está compartida", async () => {
    cuentaCentral("CIG", { zernio_cuenta_id: "zr1" });
    cuentaCentral("CTT", { red: "tiktok" });
    cuentaCentral("CYT", { red: "youtube", compartida: true, clipper_id: null });
    cuentaCentral("CFB", { red: "facebook" });
    expect(await sincronizarCuentas(db, token, ID_HUGO)).toBe(4);
    expect(listarCuentas(db, ID_HUGO).map((c) => [c.id, c.red])).toEqual([["CFB", "facebook"], ["CIG", "instagram"], ["CTT", "tiktok"], ["CYT", "youtube"]]);
    expect(local("CIG")).toMatchObject({ marca_id: ID_HUGO, usuario: "cig", zernio_cuenta_id: "zr1", clipper_id: MATEO.id, compartida: 0 });
    expect(local("CYT")).toMatchObject({ clipper_id: null, compartida: 1 });
  });

  it("actualiza lo que cambió y marca borradas las del central borradas y las que ya no se pueden leer", async () => {
    cuentaCentral("CA");
    cuentaCentral("CB");
    cuentaCentral("CC");
    await sincronizarCuentas(db, token, ID_HUGO);
    doble.tabla("cuenta_social").get("CA")!.usuario = "nuevo_nombre";
    doble.tabla("cuenta_social").get("CB")!.eliminado_en = new Date().toISOString();
    doble.tabla("cuenta_social").delete("CC"); // reasignada a otro: la RLS ya no la deja leer
    expect(await sincronizarCuentas(db, token, ID_HUGO)).toBe(1);
    expect(local("CA")).toMatchObject({ usuario: "nuevo_nombre", eliminado_en: null });
    expect(local("CB")!.eliminado_en).not.toBeNull();
    expect(local("CC")!.eliminado_en).not.toBeNull();
    expect(listarCuentas(db, ID_HUGO).map((c) => c.id)).toEqual(["CA"]);
  });

  it("no toca las cuentas que solo existen en este equipo ni las de otro cliente", async () => {
    const soloLocal = crearCuenta(db, { marca_id: ID_HUGO, persona_id: MATEO.id }, { red: "instagram", usuario: "solo_local" }).id;
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(local(soloLocal)!.eliminado_en).toBeNull();
  });

  it("una cuenta local con el mismo usuario y otro id deja paso a la del central (no choca el índice único)", async () => {
    const vieja = crearCuenta(db, { marca_id: ID_HUGO, persona_id: MATEO.id }, { red: "instagram", usuario: "repetida" }).id;
    cuentaCentral("CR", { usuario: "repetida" });
    expect(await sincronizarCuentas(db, token, ID_HUGO)).toBe(1);
    expect(local(vieja)!.eliminado_en).not.toBeNull();
    expect(local("CR")!.eliminado_en).toBeNull();
  });

  it("con el central caído lanza sin_conexion y no borra nada", async () => {
    cuentaCentral("CA");
    await sincronizarCuentas(db, token, ID_HUGO);
    doble.caido = true;
    await expect(sincronizarCuentas(db, token, ID_HUGO)).rejects.toMatchObject({ codigo: "sin_conexion" });
    expect(local("CA")!.eliminado_en).toBeNull();
  });

  it("ubicación por cuenta: la del central se guarda como ubicación local y la cuenta la usa", async () => {
    cuentaCentral("CU", { ubicacion: { id: "U1", ciudad: "Newark", estado: "New Jersey", pais: "Estados Unidos", codigo: "US", latitud: 40.7357, longitud: -74.1724 } });
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(local("CU")!.ubicacion_id).toBe("U1");
    expect(db.prepare("SELECT ciudad, latitud, marca_id FROM ubicacion WHERE id = 'U1'").get()).toEqual({ ciudad: "Newark", latitud: 40.7357, marca_id: ID_HUGO });
  });

  it("ubicación global (ajuste_global.ubicacion_modo = 'global'): la cuenta usa la de la marca", async () => {
    doble.tabla("ajuste_global").get("global")!.ubicacion_modo = "global";
    cuentaCentral("CU", { ubicacion: { id: "U1", ciudad: "Newark", estado: null, pais: "US", codigo: null, latitud: 40, longitud: -74 } });
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(local("CU")!.ubicacion_id).toBeNull();
  });

  it("C4 · ubicación global elegida (ajuste_global.ubicacion_global): baja como ubicación local y todas las cuentas la usan al publicar", async () => {
    const g = doble.tabla("ajuste_global").get("global")!;
    g.ubicacion_modo = "global";
    g.ubicacion_global = { id: "UG", ciudad: "Miami", estado: "Florida", pais: "Estados Unidos", codigo: "US", latitud: 25.76, longitud: -80.19 };
    cuentaCentral("CU", { ubicacion: { id: "U1", ciudad: "Newark", estado: null, pais: "US", codigo: null, latitud: 40, longitud: -74 } });
    cuentaCentral("CV");
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(local("CU")!.ubicacion_id).toBe("UG");
    expect(local("CV")!.ubicacion_id).toBe("UG");
    // Lo que usa prepararPublicacion (publicaciones.ts) para escribir la ubicación en el vídeo.
    expect(ubicacionParaCuenta(db, ID_HUGO, "CU")).toMatchObject({ id: "UG", ciudad: "Miami", latitud: 25.76 });
    expect(ubicacionParaCuenta(db, ID_HUGO, "CV")).toMatchObject({ id: "UG", ciudad: "Miami" });
  });

  it("C4 · con 'por_cuenta' la ubicación global guardada no cuenta: cada cuenta usa la suya", async () => {
    const g = doble.tabla("ajuste_global").get("global")!;
    g.ubicacion_global = { id: "UG", ciudad: "Miami", estado: null, pais: "US", codigo: null, latitud: 25.76, longitud: -80.19 };
    cuentaCentral("CU", { ubicacion: { id: "U1", ciudad: "Newark", estado: null, pais: "US", codigo: null, latitud: 40, longitud: -74 } });
    cuentaCentral("CV");
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(ubicacionParaCuenta(db, ID_HUGO, "CU")).toMatchObject({ id: "U1", ciudad: "Newark" });
    expect(local("CV")!.ubicacion_id).toBeNull();
  });

  it("C4 · modo global sin ubicación elegida (o no válida): como antes, la de la marca", async () => {
    const g = doble.tabla("ajuste_global").get("global")!;
    g.ubicacion_modo = "global";
    g.ubicacion_global = { ciudad: "Miami", pais: "US", latitud: 999, longitud: 0 };
    cuentaCentral("CU");
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(local("CU")!.ubicacion_id).toBeNull();
  });
});

describe("pasadaCuentas (para el trabajo de fondo de cada 5 min)", () => {
  it("baja las cuentas del cliente activo de la sesión abierta; en modo local no hace nada", async () => {
    cuentaCentral("CA");
    expect(await pasadaCuentas(db)).toBe(1);
    expect(local("CA")).toBeDefined();
    desactivarModoCentral();
    expect(await pasadaCuentas(db)).toBeNull();
  });
});

describe("crear y asignar en el central primero", () => {
  it("crea cuentas de TikTok, YouTube y Facebook en el central y las baja con el mismo id", async () => {
    for (const [red, usuario] of [["tiktok", "mateo.tt"], ["youtube", "mateo-yt"], ["facebook", "mateo.fb"]] as const) {
      const c = await crearCuentaCentral(db, token, ID_HUGO, { red, usuario: `@${usuario}`, zernio_cuenta_id: "zr9" });
      expect(c).toMatchObject({ red, usuario, zernio_cuenta_id: "zr9" });
      expect(doble.tabla("cuenta_social").get(c.id)).toMatchObject({ cliente_id: ID_HUGO, red, usuario });
      expect(local(c.id)).toMatchObject({ red, usuario });
    }
  });

  it("la red tiene que ser una de las 4", async () => {
    await expect(crearCuentaCentral(db, token, ID_HUGO, { red: "twitter", usuario: "x" })).rejects.toMatchObject({ codigo: "datos_invalidos", campo: "red" });
  });

  it("un clipper crea la cuenta a su nombre aunque pida otro clipper", async () => {
    const c = await crearCuentaCentral(db, token, ID_HUGO, { red: "instagram", usuario: "propia", clipper_id: LUCIA }, { rol: "clipper" });
    expect(doble.tabla("cuenta_social").get(c.id)!.clipper_id).toBe(MATEO.id);
  });

  it("asignar y compartir se escriben en el central y luego bajan", async () => {
    cuentaCentral("CA", { clipper_id: null });
    await sincronizarCuentas(db, token, ID_HUGO);
    const c = await cambiarCuentaCentral(db, token, ID_HUGO, "CA", { clipper_id: LUCIA, compartida: true });
    expect(doble.tabla("cuenta_social").get("CA")).toMatchObject({ clipper_id: LUCIA, compartida: true });
    expect(c).toMatchObject({ clipper_id: LUCIA, compartida: true });
  });

  it("el id de la cuenta en Zernio también se cambia en el central", async () => {
    cuentaCentral("CA");
    const c = await cambiarCuentaCentral(db, token, ID_HUGO, "CA", { zernio_cuenta_id: " zr_nuevo " });
    expect(doble.tabla("cuenta_social").get("CA")!.zernio_cuenta_id).toBe("zr_nuevo");
    expect(c.zernio_cuenta_id).toBe("zr_nuevo");
  });

  it("la ubicación propia va al central como objeto; en modo global se rechaza", async () => {
    cuentaCentral("CA");
    await sincronizarCuentas(db, token, ID_HUGO);
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, pais, latitud, longitud, creado_en, actualizado_en) VALUES ('U9', ?, 'Puerto Vallarta', 'México', 20.6, -105.2, 'x', 'x')").run(ID_HUGO);
    await cambiarCuentaCentral(db, token, ID_HUGO, "CA", { ubicacion_id: "U9" });
    expect(doble.tabla("cuenta_social").get("CA")!.ubicacion).toMatchObject({ id: "U9", ciudad: "Puerto Vallarta", latitud: 20.6 });
    expect(local("CA")!.ubicacion_id).toBe("U9");
    doble.tabla("ajuste_global").get("global")!.ubicacion_modo = "global";
    await expect(cambiarCuentaCentral(db, token, ID_HUGO, "CA", { ubicacion_id: "U9" })).rejects.toMatchObject({ codigo: "ubicacion_global", estado: 409 });
  });
});

describe("metas por cuenta en el central (20261229000100)", () => {
  it("bajan con la cuenta; sin ellas en el central, null", async () => {
    cuentaCentral("CA", { meta_reels_dia: 3, meta_trials_dia: 1 });
    cuentaCentral("CB");
    await sincronizarCuentas(db, token, ID_HUGO);
    expect(local("CA")).toMatchObject({ meta_reels_dia: 3, meta_trials_dia: 1 });
    expect(local("CB")).toMatchObject({ meta_reels_dia: null, meta_trials_dia: null });
  });

  it("un central aún sin la migración (42703) sigue bajando las cuentas, sin tocar las metas", async () => {
    cuentaCentral("CA");
    const original = doble.clienteCon.bind(doble);
    doble.clienteCon = (t) => {
      const c = original(t) as unknown as { from: (n: string) => { select: (cols: string) => unknown } };
      const from = c.from;
      c.from = (n: string) => {
        const q = from(n);
        const select = q.select.bind(q);
        q.select = (cols: string) => (cols.includes("meta_") ? { eq: () => Promise.resolve({ data: null, error: { code: "42703", message: "column does not exist" } }) } : select(cols));
        return q;
      };
      return c as unknown as SupabaseClient;
    };
    expect(await sincronizarCuentas(db, token, ID_HUGO)).toBe(1);
    expect(local("CA")).toMatchObject({ meta_reels_dia: null });
  });

  it("admin y director las cambian en el central y bajan; el clipper y el admin de clippers no (403)", async () => {
    cuentaCentral("CA");
    const c = await cambiarCuentaCentral(db, token, ID_HUGO, "CA", { meta_reels_dia: 2, meta_trials_dia: null }, { rol: "admin" });
    expect(doble.tabla("cuenta_social").get("CA")).toMatchObject({ meta_reels_dia: 2, meta_trials_dia: null });
    expect(c).toMatchObject({ meta_reels_dia: 2, meta_trials_dia: null });
    for (const rol of ["clipper", "admin_clippers"] as const) {
      await expect(cambiarCuentaCentral(db, token, ID_HUGO, "CA", { meta_reels_dia: 1 }, { rol })).rejects.toMatchObject({ codigo: "sin_permiso", estado: 403 });
    }
    await expect(cambiarCuentaCentral(db, token, ID_HUGO, "CA", { meta_reels_dia: 51 }, { rol: "director" })).rejects.toMatchObject({ codigo: "datos_invalidos", campo: "meta_reels_dia" });
  });
});

describe("rutas /api/cuentas en modo central", () => {
  it("GET baja las cuentas del central y dice el modo de ubicación", async () => {
    cuentaCentral("CTT", { red: "tiktok" });
    const r = await cuentasRuta.GET(peticion("GET", "/api/cuentas", { cookie }));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.cuentas.map((c: { id: string }) => c.id)).toEqual(["CTT"]);
    expect(j.central).toMatchObject({ rol: "clipper", yo: MATEO.id, ubicacion_modo: "por_cuenta" });
  });

  it("POST crea en el central (TikTok) y responde la cuenta bajada", async () => {
    const r = await cuentasRuta.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "tiktok", usuario: "mateo_tt" } }));
    expect(r.status).toBe(201);
    const { cuenta } = await r.json();
    expect(doble.tabla("cuenta_social").get(cuenta.id)).toMatchObject({ red: "tiktok", clipper_id: MATEO.id });
  });

  it("PUT comparte en el central", async () => {
    cuentaCentral("CA");
    const r = await cuentaRuta.PUT(peticion("PUT", "/api/cuentas/CA", { cookie, cuerpo: { compartida: true } }), params({ id: "CA" }));
    expect(r.status).toBe(200);
    expect(doble.tabla("cuenta_social").get("CA")!.compartida).toBe(true);
  });
});

describe("modo local: igual que la v1", () => {
  it("solo Instagram (cuentas.ts)", () => {
    desactivarModoCentral();
    expect(() => crearCuenta(db, { marca_id: ID_HUGO, persona_id: MATEO.id }, { red: "tiktok", usuario: "x" })).toThrow(/solo se puede conectar Instagram/);
  });
});

describe("clave de Zernio: al Vault del central, nunca en claro en la SQLite ni en Logs", () => {
  const CLAVE = "sk_zernio_secreta_1234567890";

  it("guardarClaveZernioCentral llama a guardar_clave_zernio con la sesión de la persona", async () => {
    await guardarClaveZernioCentral(token, CLAVE);
    expect(doble.vault.get(MATEO.id)).toBe(CLAVE);
  });

  it("PUT /api/conexiones/zernio la guarda en el Vault y en la SQLite solo cifrada; nada en Logs ni en la bandeja", async () => {
    const r = await conexionRuta.PUT(peticion("PUT", "/api/conexiones/zernio", { cookie, cuerpo: { secreto: CLAVE } }), params({ servicio: "zernio" }));
    expect(r.status).toBe(200);
    expect(await r.text()).not.toContain(CLAVE);
    expect(doble.vault.get(MATEO.id)).toBe(CLAVE);
    const tablas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    for (const t of tablas) {
      for (const fila of db.prepare(`SELECT * FROM "${t}"`).all()) expect(JSON.stringify(fila), `tabla ${t}`).not.toContain(CLAVE.slice(3, -4));
    }
  });

  it("si el central no la acepta, no se guarda en local y responde sin_conexion", async () => {
    doble.caido = true;
    const r = await conexionRuta.PUT(peticion("PUT", "/api/conexiones/zernio", { cookie, cuerpo: { secreto: CLAVE } }), params({ servicio: "zernio" }));
    expect(r.status).toBe(503);
    expect(db.prepare("SELECT COUNT(*) AS n FROM conexion WHERE servicio = 'zernio'").get()).toEqual({ n: 0 });
  });
});
