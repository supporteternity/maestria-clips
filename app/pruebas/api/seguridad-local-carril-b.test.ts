// Auditoría 17-dic, seguridad local menor (carril B): S1-2 (PUT conexiones solo la persona y, en central, con rol que
// conecta cuentas), S1-3 (claves mclips_ de la v1 no valen en modo central), S1-4 (ubicaciones por cliente), S1-7
// («Unirme» solo por https fuera de este equipo) y U6-7 (PUT /api/marca exige poder editar). Central de mentira.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { crearClaveCli } from "@/lib/claves-cli";
import { reiniciarLimites } from "@/lib/limite";
import { validarServidorUnirme } from "@/lib/central/config";
import { crearUbicacion, existeUbicacion, listarUbicaciones, ubicacionParaCuenta } from "@/lib/ubicaciones";
import { guardarMarca } from "@/lib/marca";
import * as sesion from "@/app/api/sesion/route";
import * as conexion from "@/app/api/conexiones/[servicio]/route";
import * as marcaRuta from "@/app/api/marca/route";

let db: Database.Database;

const ponerClave = (r: Request) => conexion.PUT(r, params({ servicio: "pexels" }));
const cuerpoClave = { secreto: "clave-de-pexels-larga" };
const conClave = (clave: string, metodo: string, ruta: string, cuerpo?: unknown) =>
  new Request(`http://127.0.0.1:4317${ruta}`, {
    method: metodo,
    headers: { authorization: `Bearer ${clave}`, "x-mclips-quien": "claude_cli", "content-type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });

describe("modo local", () => {
  let cookie: string;
  let ids: { marca_id: string; persona_id: string };
  beforeEach(async () => {
    ({ db } = prepararApp());
    reiniciarLimites();
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  });

  it("S1-2: una clave de CLI/MCP no cambia las claves de conexión (403 solo_persona); la persona sí", async () => {
    const { clave } = crearClaveCli(db, ids, "Claude Code");
    const r = await ponerClave(conClave(clave, "PUT", "/api/conexiones/pexels", cuerpoClave));
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("solo_persona");
    expect((await ponerClave(peticion("PUT", "/api/conexiones/pexels", { cookie, cuerpo: cuerpoClave }))).status).toBe(200);
  });

  it("S1-3: en modo local las claves mclips_ siguen valiendo", async () => {
    const { clave } = crearClaveCli(db, ids, "Claude Code");
    expect((await marcaRuta.GET(conClave(clave, "GET", "/api/marca"))).status).toBe(200);
  });

  it("S1-4: las ubicaciones de otro cliente no se ven ni se pueden usar", () => {
    const T = "2026-12-17T00:00:00Z";
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('ZZOTRA', 'Otro cliente', ?, ?)").run(T, T);
    const mia = crearUbicacion(db, ids, { ciudad: "Madrid", pais: "España", latitud: 40.4, longitud: -3.7 });
    const ajena = crearUbicacion(db, { ...ids, marca_id: "ZZOTRA" }, { ciudad: "Lima", pais: "Perú", latitud: -12, longitud: -77 });
    expect(listarUbicaciones(db, ids.marca_id).map((u) => u.id)).toEqual([mia.id]);
    expect(existeUbicacion(db, mia.id, ids.marca_id)).toBe(true);
    expect(existeUbicacion(db, ajena.id, ids.marca_id)).toBe(false);
    expect(() => guardarMarca(db, ids.marca_id, { ubicacion_defecto_id: ajena.id })).toThrow(/no existe/);
    // Aunque quedara apuntada (datos de antes), al publicar no se usa la de otro cliente.
    db.prepare("UPDATE marca SET ubicacion_defecto_id = ? WHERE id = ?").run(ajena.id, ids.marca_id);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('C1', ?, ?, 'instagram', 'yo', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    expect(ubicacionParaCuenta(db, ids.marca_id, "C1")).toBeNull();
  });
});

describe("S1-7: «Unirme» solo por https fuera de este equipo", () => {
  it("http a otro host: 400; https o http a 127.0.0.1/localhost/[::1]: vale", () => {
    expect(() => validarServidorUnirme("http://central.ejemplo.com", "anon")).toThrow(/https/);
    expect(() => validarServidorUnirme("http://192.168.1.20:54321", "anon")).toThrow(/https/);
    for (const url of ["https://central.ejemplo.com", "http://127.0.0.1:54321", "http://localhost:54321", "http://[::1]:54321"]) {
      expect(validarServidorUnirme(url, "anon").url, url).toBe(url);
    }
  });
});

describe("modo central", () => {
  let doble: DobleCentral;
  beforeEach(() => {
    ({ db } = prepararApp());
    reiniciarLimites();
    activarModoCentral();
    doble = new DobleCentral().instalar();
    doble.usuario(MATEO);
    doble.usuario(ANA);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(MATEO.id, ID_HUGO, "director");
    doble.membresia(ANA.id, ID_HUGO, "usuario");
  });
  afterEach(() => {
    doble.quitar();
    desactivarModoCentral();
  });

  it("S1-2: el rol usuario no cambia claves de conexión (403 sin_permiso); el director sí", async () => {
    const ana = await entrarComo(ANA);
    const r = await ponerClave(peticion("PUT", "/api/conexiones/pexels", { cookie: ana.cookie, cuerpo: cuerpoClave }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
    const mateo = await entrarComo(MATEO);
    expect((await ponerClave(peticion("PUT", "/api/conexiones/pexels", { cookie: mateo.cookie, cuerpo: cuerpoClave }))).status).toBe(200);
  });

  it("U6-7: el rol usuario no cambia la marca (403 sin_permiso); el director sí", async () => {
    const ana = await entrarComo(ANA);
    const r = await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie: ana.cookie, cuerpo: { tono: "otro" } }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
    const mateo = await entrarComo(MATEO);
    expect((await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie: mateo.cookie, cuerpo: { tono: "otro" } }))).status).toBe(200);
  });

  it("S1-3: una clave mclips_ de la v1 no vale en modo central (401 clave_invalida)", async () => {
    await entrarComo(MATEO);
    const { clave } = crearClaveCli(db, { persona_id: MATEO.id, marca_id: ID_HUGO }, "de la v1");
    const r = await marcaRuta.GET(conClave(clave, "GET", "/api/marca"));
    expect(r.status).toBe(401);
    expect((await r.json()).error.codigo).toBe("clave_invalida");
  });
});
