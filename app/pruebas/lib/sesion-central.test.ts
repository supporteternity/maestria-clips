// B2 · entrar con el central (Supabase) y refrescar la sesión (Review Focus 1). Doble del central, nunca Supabase real.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarCentral, tokenCentralDe, salirCentral } from "@/lib/central/sesion-central";
import { leerSesion } from "@/lib/sesion";
import { descifrar, claveMaestra } from "@/lib/cifrado";
import * as sesion from "@/app/api/sesion/route";
import * as recuperar from "@/app/api/sesion/recuperar/route";
import { ErrorApiLocal } from "@/lib/api";
import { fijarClienteActivo } from "@/lib/central/clientes";
import { encolarCentral } from "@/lib/central/bandeja";

let db: Database.Database;
let doble: DobleCentral;

beforeEach(() => {
  ({ db } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

const fila = (token: string) => {
  const r = db.prepare("SELECT * FROM sesion_central").all() as Record<string, string>[];
  expect(r.length).toBeLessThanOrEqual(1);
  void token;
  return r[0];
};

describe("entrarCentral", () => {
  it("guarda access y refresh cifrados (nunca en claro) y crea la persona local con el uuid de Supabase", async () => {
    const { token, persona } = await entrarCentral(MATEO.email, MATEO.contrasena);
    expect(persona).toEqual({ id: MATEO.id, email: MATEO.email, idioma_interfaz: "es" });
    const f = fila(token);
    expect(f.persona_id).toBe(MATEO.id);
    expect(f.token_local_hash).not.toBe(token);
    const todo = JSON.stringify(db.prepare("SELECT * FROM sesion_central").all());
    expect(todo).not.toMatch(/refresh-/);
    expect(todo).not.toContain(".firma");
    expect(f.access_cifrado.startsWith("v1:")).toBe(true);
    expect(descifrar(f.refresh_cifrado, claveMaestra())).toMatch(/^refresh-/);
    expect(leerSesion(token)).toBe(MATEO.id);
    const p = db.prepare("SELECT id, email FROM persona WHERE id = ?").get(MATEO.id);
    expect(p).toEqual({ id: MATEO.id, email: MATEO.email });
  });

  it("la segunda vez reutiliza la persona local (no la duplica)", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    await entrarCentral(MATEO.email, MATEO.contrasena);
    expect((db.prepare("SELECT COUNT(*) AS n FROM persona").get() as { n: number }).n).toBe(1);
  });

  it("si ya hay una persona local (v1) con ese email, no la toca y entra igual", async () => {
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('01JV1PERSONA00000000000000', ?, 'x', 'y', 'a', 'a')").run(MATEO.email);
    const { persona } = await entrarCentral(MATEO.email, MATEO.contrasena);
    expect(persona.email).toBe(MATEO.email);
    expect(db.prepare("SELECT email FROM persona WHERE id = '01JV1PERSONA00000000000000'").get()).toEqual({ email: MATEO.email });
  });

  it("credenciales malas → ErrorApiLocal 401 credenciales con el texto de la v1", async () => {
    const e = await entrarCentral(MATEO.email, "otra-cosa-larga").catch((x) => x);
    expect(e).toBeInstanceOf(ErrorApiLocal);
    expect(e.codigo).toBe("credenciales");
    expect(e.estado).toBe(401);
    expect(e.message).toBe("El email o la contraseña no son correctos.");
  });

  it("central caído → 503 sin_conexion", async () => {
    doble.caido = true;
    const e = await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x);
    expect(e.codigo).toBe("sin_conexion");
    expect(e.estado).toBe(503);
  });

  it("una persona pendiente de aprobar no entra", async () => {
    doble.tabla("persona").get(MATEO.id)!.estado = "pendiente";
    const e = await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x);
    expect(e.codigo).toBe("cuenta_pendiente");
    expect(e.estado).toBe(403);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sesion_central").get()).toEqual({ n: 0 });
  });
});

describe("tokenCentralDe (Review Focus 1)", () => {
  it("con más de 5 minutos por delante devuelve el access guardado sin refrescar", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    const t = await tokenCentralDe(token);
    expect(t).toMatch(/\.firma$/);
    expect(doble.llamadas.refrescar).toBe(0);
  });

  it("con caduca_en pasado llama a refreshSession y guarda el nuevo", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    const antes = fila(token);
    db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
    const t = await tokenCentralDe(token);
    expect(doble.llamadas.refrescar).toBe(1);
    const despues = fila(token);
    expect(descifrar(despues.access_cifrado, claveMaestra())).toBe(t);
    expect(t).not.toBe(descifrar(antes.access_cifrado, claveMaestra()));
    expect(despues.caduca_en > new Date().toISOString()).toBe(true);
    expect(leerSesion(token)).toBe(MATEO.id);
  });

  it("también refresca si faltan menos de 5 minutos", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    db.prepare("UPDATE sesion_central SET caduca_en = ?").run(new Date(Date.now() + 4 * 60_000).toISOString());
    await tokenCentralDe(token);
    expect(doble.llamadas.refrescar).toBe(1);
  });

  it("si el refresh falla (revocado), devuelve null y borra la fila: la sesión queda cerrada", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
    doble.revocarRefrescos();
    expect(await tokenCentralDe(token)).toBeNull();
    expect(db.prepare("SELECT COUNT(*) AS n FROM sesion_central").get()).toEqual({ n: 0 });
    expect(leerSesion(token)).toBeNull();
  });

  it("si el refresh falla por red (central caído), devuelve null pero NO cierra la sesión local (Review Focus 2)", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
    doble.caido = true;
    expect(await tokenCentralDe(token)).toBeNull();
    expect(leerSesion(token)).toBe(MATEO.id);
    doble.caido = false;
    expect(await tokenCentralDe(token)).toMatch(/\.firma$/);
  });

  it("dos peticiones a la vez con el token caducado refrescan una sola vez (el refresh token solo vale una vez)", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
    const [a, b] = await Promise.all([tokenCentralDe(token), tokenCentralDe(token)]);
    expect(a).not.toBeNull();
    expect(a).toBe(b);
    expect(doble.llamadas.refrescar).toBe(1);
  });

  it("un token local desconocido da null", async () => {
    expect(await tokenCentralDe("no-existe")).toBeNull();
  });
});

describe("salirCentral", () => {
  it("cierra en el central (mejor esfuerzo) y borra la fila", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    await salirCentral(token);
    expect(doble.llamadas.salir).toBe(1);
    expect(leerSesion(token)).toBeNull();
  });

  it("aunque el central esté caído, la sesión local se cierra", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    doble.caido = true;
    await salirCentral(token);
    expect(leerSesion(token)).toBeNull();
  });

  const actividad = { id: "01JACT0000000000000000000S", cliente_id: "01JCJ0HN000000000000000000", persona_id: MATEO.id, quien: "persona", tipo: "x", donde: "y", resultado: "ok" };

  it("hallazgo 15: antes de salir sube lo que esa persona dejó en la bandeja", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    encolarCentral(db, "actividad", actividad);
    await salirCentral(token);
    expect(doble.filas("actividad").map((f) => f.id)).toEqual([actividad.id]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM bandeja_central").get()).toEqual({ n: 0 });
    expect(leerSesion(token)).toBeNull();
  });

  it("hallazgo 15: con el access caducado lo refresca para vaciar la bandeja", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
    encolarCentral(db, "actividad", actividad);
    await salirCentral(token);
    expect(doble.llamadas.refrescar).toBe(1);
    expect(doble.filas("actividad")).toHaveLength(1);
    expect(leerSesion(token)).toBeNull();
  });

  it("hallazgo 15: si la pasada de la bandeja falla, sale igual y la fila espera", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    encolarCentral(db, "actividad", actividad);
    doble.fallarUpsert.set("actividad", "timeout");
    await salirCentral(token);
    expect(leerSesion(token)).toBeNull();
    expect(doble.filas("actividad")).toHaveLength(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM bandeja_central").get()).toEqual({ n: 1 });
  });
});

describe("/api/sesion en modo central", () => {
  const datos = { email: MATEO.email, contrasena: MATEO.contrasena };

  it("GET dice modo central, sin cuenta local que crear", async () => {
    const r = await sesion.GET(peticion("GET", "/api/sesion"));
    expect(await r.json()).toEqual({ modo: "central", hay_cuenta: true, sesion_abierta: false, persona: null, rol: null, nombre: null });
  });

  it("POST entra con Supabase (sin crear cuenta local ni clave de recuperación) y GET ve la sesión", async () => {
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: datos }));
    expect(r.status).toBe(200);
    const cuerpo = await r.json();
    expect(cuerpo).toEqual({ creada: false, persona: { id: MATEO.id, email: MATEO.email, idioma_interfaz: "es" } });
    expect(doble.llamadas.entrar).toBe(1);
    const cookie = cookieDe(r);
    const g = await sesion.GET(peticion("GET", "/api/sesion", { cookie }));
    expect(await g.json()).toEqual({ modo: "central", hay_cuenta: true, sesion_abierta: true, persona: { id: MATEO.id, email: MATEO.email, idioma_interfaz: "es" }, rol: null, nombre: "mateo" });
    expect(db.prepare("SELECT COUNT(*) AS n FROM marca").get()).toEqual({ n: 0 });
    // Tarea 0 (oleada 2): con cliente elegido, GET dice el rol para que la barra pinte menuDe(rol).
    const token = cookie.slice(cookie.indexOf("=") + 1);
    fijarClienteActivo(db, token, { id: "CLI1", nombre: "Hugo", rol: "clipper" });
    const g2 = await sesion.GET(peticion("GET", "/api/sesion", { cookie }));
    expect((await g2.json()).rol).toBe("clipper");
  });

  it("D1: GET da el nombre de la persona del central (saludo de la cabecera) sin volver a preguntarlo en cada llamada", async () => {
    doble.tabla("persona").get(MATEO.id)!.nombre = "Mateo R.";
    const cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: datos })));
    doble.tabla("persona").get(MATEO.id)!.nombre = "Otro";
    const g = await sesion.GET(peticion("GET", "/api/sesion", { cookie }));
    expect((await g.json()).nombre).toBe("Mateo R.");
  });

  it("POST con credenciales malas → 401 credenciales, el mismo texto que la v1", async () => {
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { ...datos, contrasena: "otra-cosa-larga" } }));
    expect(r.status).toBe(401);
    expect((await r.json()).error).toEqual({ codigo: "credenciales", mensaje: "El email o la contraseña no son correctos." });
  });

  it("POST con 5 fallos seguidos bloquea (regla 40) también en modo central", async () => {
    for (let i = 0; i < 5; i++) await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { ...datos, contrasena: "otra-cosa-larga" } }));
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: datos }));
    expect(r.status).toBe(429);
  });

  it("DELETE sale: borra la sesión central", async () => {
    const cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: datos })));
    const r = await sesion.DELETE(peticion("DELETE", "/api/sesion", { cookie }));
    expect(r.status).toBe(200);
    expect(db.prepare("SELECT COUNT(*) AS n FROM sesion_central").get()).toEqual({ n: 0 });
  });

  it("recuperar con clave no existe en modo central", async () => {
    const r = await recuperar.POST(peticion("POST", "/api/sesion/recuperar", { cuerpo: { email: MATEO.email, clave_recuperacion: "AAAA", contrasena_nueva: "contrasena-larga" } }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("modo_central");
  });

  it("con MCLIPS_CENTRAL_URL mal escrita, POST responde config_central (no 500 sin explicar)", async () => {
    process.env.MCLIPS_CENTRAL_URL = "ftp://mal";
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: datos }));
    expect((await r.json()).error.codigo).toBe("config_central");
  });
});
