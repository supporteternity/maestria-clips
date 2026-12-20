// S1 · V2-FR-006: sin red, quien ya entró en este equipo entra con su contraseña comprobada contra un verificador local
// (scrypt con sal) y trabaja en local con su último cliente y rol. Diseño: docs/superpowers/specs/2026-12-16-entrar-sin-red-design.md.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarCentral, salirCentral, tokenCentralDe, tokenCentralDeAlguna } from "@/lib/central/sesion-central";
import { leerSesion, comprobarContrasena } from "@/lib/sesion";
import { clienteActivoDe } from "@/lib/central/clientes";
import * as sesion from "@/app/api/sesion/route";

let db: Database.Database;
let doble: DobleCentral;

beforeEach(() => {
  ({ db } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

const hashDe = () => (db.prepare("SELECT hash_contrasena FROM persona WHERE id = ?").get(MATEO.id) as { hash_contrasena: string }).hash_contrasena;
const filas = () => db.prepare("SELECT * FROM sesion_central").all() as Record<string, string | number | null>[];

describe("verificador local al entrar con el central", () => {
  it("guarda un hash scrypt con sal (nunca la contraseña) y la entrada v1 no lo acepta", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    const h = hashDe();
    expect(h).toMatch(/^central:scrypt:[^:]+:[^:]+$/);
    expect(h).not.toContain(MATEO.contrasena);
    expect(comprobarContrasena(db, MATEO.email, MATEO.contrasena)).toBeNull();
    // Sal nueva en cada entrada.
    await entrarCentral(MATEO.email, MATEO.contrasena);
    expect(hashDe()).not.toBe(h);
  });
});

describe("entrar sin red", () => {
  it("si nunca entró en este equipo, sigue sin_conexion", async () => {
    doble.caido = true;
    const e = await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x);
    expect(e.codigo).toBe("sin_conexion");
  });

  it("tras salir, entra sin red con su último cliente y rol, en una sesión sin tokens del central", async () => {
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    expect(clienteActivoDe(db, token)).toMatchObject({ cliente_activo: ID_HUGO, rol_activo: "clipper" });
    await salirCentral(token);
    expect(filas()).toHaveLength(0);
    doble.caido = true;
    const r = await entrarCentral(MATEO.email, MATEO.contrasena);
    expect(r.sin_red).toBe(true);
    expect(r.persona).toEqual({ id: MATEO.id, email: MATEO.email, idioma_interfaz: "es" });
    expect(leerSesion(r.token)).toBe(MATEO.id);
    expect(clienteActivoDe(db, r.token)).toEqual({ persona_id: MATEO.id, cliente_activo: ID_HUGO, rol_activo: "clipper" });
    expect(filas()[0]).toMatchObject({ access_cifrado: "", refresh_cifrado: "", en_prueba: 1 });
    // Sin tokens: nada del central (ni aunque vuelva la red), y la bandeja no la usa.
    doble.caido = false;
    expect(await tokenCentralDe(r.token)).toBeNull();
    expect(await tokenCentralDeAlguna(db)).toBeNull();
    expect(doble.llamadas.refrescar).toBe(0);
    // Salir de ella no llama al central.
    const salidas = doble.llamadas.salir;
    await salirCentral(r.token);
    expect(doble.llamadas.salir).toBe(salidas);
    expect(leerSesion(r.token)).toBeNull();
  });

  it("con una sesión con tokens de esa persona abierta, la nueva se queda con ella (y al volver la red sirve)", async () => {
    const { token: viejo } = await entrarCentral(MATEO.email, MATEO.contrasena);
    doble.caido = true;
    const r = await entrarCentral(MATEO.email, MATEO.contrasena);
    expect(r.sin_red).toBe(true);
    expect(filas()).toHaveLength(1);
    expect(leerSesion(viejo)).toBeNull();
    expect(clienteActivoDe(db, r.token)).toMatchObject({ cliente_activo: ID_HUGO, rol_activo: "clipper" });
    doble.caido = false;
    expect(await tokenCentralDe(r.token)).toMatch(/\.firma$/);
    expect((await tokenCentralDeAlguna(db))?.persona_id).toBe(MATEO.id);
  });

  it("contraseña mala sin red → credenciales; otro email sin red → sin_conexion", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    doble.caido = true;
    const e = await entrarCentral(MATEO.email, "otra-cosa-larga").catch((x) => x);
    expect(e.codigo).toBe("credenciales");
    const e2 = await entrarCentral("nadie@prueba.local", MATEO.contrasena).catch((x) => x);
    expect(e2.codigo).toBe("sin_conexion");
  });

  it("con el email local ocupado por una cuenta v1, entra sin red con el email del central", async () => {
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('01JV1PERSONA00000000000000', ?, 'x', 'y', 'a', 'a')").run(MATEO.email);
    const { token } = await entrarCentral(MATEO.email, MATEO.contrasena);
    await salirCentral(token);
    doble.caido = true;
    const r = await entrarCentral(` ${MATEO.email.toUpperCase()} `, MATEO.contrasena);
    expect(r.persona.id).toBe(MATEO.id);
    expect(r.persona.email).toBe(MATEO.email);
  });

  it("si el central rechaza esa contraseña (la cambiaron), deja de abrir sin red", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    const viejo = MATEO.contrasena;
    // La cambian en el central (copia: MATEO es compartido entre pruebas).
    doble.usuarios = doble.usuarios.map((u) => (u.id === MATEO.id ? { ...u, contrasena: "nueva-contrasena-1" } : u));
    const e = await entrarCentral(MATEO.email, viejo).catch((x) => x);
    expect(e.codigo).toBe("credenciales");
    expect(hashDe()).toBe("central");
    doble.caido = true;
    const e2 = await entrarCentral(MATEO.email, viejo).catch((x) => x);
    expect(e2.codigo).toBe("sin_conexion");
  });
  it("si el central dice que la cuenta está bloqueada, esa contraseña deja de abrir sin red", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    doble.tabla("persona").set(MATEO.id, { id: MATEO.id, estado: "bloqueada" });
    const e = await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x);
    expect(e.codigo).toBe("cuenta_bloqueada");
    expect(hashDe()).toBe("central");
    doble.caido = true;
    const e2 = await entrarCentral(MATEO.email, MATEO.contrasena).catch((x) => x);
    expect(e2.codigo).toBe("sin_conexion");
  });
});

describe("POST /api/sesion sin red", () => {
  it("responde 200 con sin_red: true y la cookie; GET ve la sesión abierta", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    db.prepare("DELETE FROM sesion_central").run();
    doble.caido = true;
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: MATEO.email, contrasena: MATEO.contrasena } }));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ creada: false, persona: { id: MATEO.id, email: MATEO.email, idioma_interfaz: "es" }, sin_red: true });
    const g = await sesion.GET(peticion("GET", "/api/sesion", { cookie: cookieDe(r) }));
    expect(await g.json()).toMatchObject({ modo: "central", sesion_abierta: true, rol: "clipper" });
  });

  it("contraseña mala sin red cuenta para el límite de intentos (regla 40)", async () => {
    await entrarCentral(MATEO.email, MATEO.contrasena);
    doble.caido = true;
    for (let i = 0; i < 5; i++) await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: MATEO.email, contrasena: "otra-cosa-larga" } }));
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: MATEO.email, contrasena: MATEO.contrasena } }));
    expect(r.status).toBe(429);
  });
});
