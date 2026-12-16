// F1c · robustez de la bandeja y los encargos (plan de la v2, F1c). Doble del central, nunca Supabase real.
// (1) Una fila que el central rechaza 10 veces sale de la bandeja y va a Errores (sitio «central.bandeja», con el código de
//     Postgres). Un fallo de red nunca la saca: la fila espera a que vuelva la red.
// (2) Un encargo hecho cuyo resultado el central no aceptó (central caído) se vuelve a mandar al volver la red, y el
//     trabajador no lo ejecuta dos veces.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { encolarCentral, vaciarBandeja, MAX_INTENTOS_BANDEJA } from "@/lib/central/bandeja";
import { atenderEncargos, olvidarResultadosPendientes } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { nuevoId } from "@/lib/ulid";

// T6 (20261218001200): un encargo «publicar» que el clipper se pide a sí mismo ya no vale en el central (el clipper en
// prueba no se aprueba a sí mismo); como en la vida real, lo pide el director Navarro (o aprobar_envio).
const NAVARRO = "6b1d2a3c-0000-4000-8000-00000000000d";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let token: string;
let ids: Ids;

const bandeja = () => db.prepare("SELECT tabla, intentos FROM bandeja_central").all() as { tabla: string; intentos: number }[];
const errores = () => db.prepare("SELECT sitio, texto, codigo FROM error_app WHERE sitio = 'central.bandeja'").all() as { sitio: string; texto: string; codigo: string | null }[];

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  const { tokenLocal } = await entrarComo(MATEO);
  token = (await tokenCentralDe(tokenLocal))!;
  ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
  olvidarResultadosPendientes();
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("F1c · bandeja: fila rechazada siempre", () => {
  it("el tope es 10 intentos", () => {
    expect(MAX_INTENTOS_BANDEJA).toBe(10);
  });

  it("tras 10 rechazos sale de la bandeja y aparece en Errores con sitio central.bandeja y el código de Postgres", async () => {
    db.prepare("DELETE FROM bandeja_central").run();
    encolarCentral(db, "publicacion", { id: "01JPUBROTA0000000000000000", cliente_id: ID_HUGO, persona_id: MATEO.id });
    for (let i = 1; i <= 9; i++) {
      doble.fallarUpsert.set("publicacion", "insert or update on table \"publicacion\" violates foreign key constraint");
      await vaciarBandeja(db, token);
      expect(bandeja()).toEqual([{ tabla: "publicacion", intentos: i }]);
      expect(errores()).toEqual([]);
    }
    doble.fallarUpsert.set("publicacion", "insert or update on table \"publicacion\" violates foreign key constraint");
    const r = await vaciarBandeja(db, token);
    expect(r.fallidas).toBe(1);
    // Solo queda el propio error, camino del central (Errores también se sube).
    expect(bandeja()).toEqual([{ tabla: "error_app", intentos: 0 }]);
    const [e] = errores();
    expect(e.codigo).toBe("23503");
    expect(e.texto).toContain("publicacion");
    expect(e.texto).toContain("23503");
    expect(e.texto).toContain("violates foreign key constraint");
  });

  it("un fallo de red nunca la saca de la bandeja: espera a que vuelva la red", async () => {
    db.prepare("DELETE FROM bandeja_central").run();
    encolarCentral(db, "publicacion", { id: "01JPUBRED00000000000000000", cliente_id: ID_HUGO, persona_id: MATEO.id });
    doble.caido = true;
    for (let i = 0; i < 12; i++) await vaciarBandeja(db, token);
    expect(bandeja()).toEqual([{ tabla: "publicacion", intentos: 12 }]);
    expect(errores()).toEqual([]);
    doble.caido = false;
    await vaciarBandeja(db, token);
    expect(bandeja()).toEqual([]);
    expect(doble.tabla("publicacion").has("01JPUBRED00000000000000000")).toBe(true);
  });
});

describe("F1c · encargo hecho con el central caído", () => {
  /** El central acepta tomar el encargo pero no guardar su resultado mientras `rechazarUpdate` esté puesto (red caída). */
  let rechazarUpdate = false;
  beforeEach(() => {
    rechazarUpdate = false;
    const original = doble.clienteCon.bind(doble);
    doble.clienteCon = (t: string | null): SupabaseClient => {
      const c = original(t);
      const from = c.from.bind(c);
      (c as unknown as { from: (n: string) => unknown }).from = (n: string) => {
        const q = from(n) as unknown as { update: (v: unknown) => unknown };
        if (n === "encargo" && rechazarUpdate) q.update = () => ({ eq: async () => ({ data: null, error: { message: "TypeError: fetch failed", code: "" } }) });
        return q;
      };
      return c;
    };
  });

  it("al volver la red el central lo ve hecho y no se publica dos veces", async () => {
    const cuenta = crearCuenta(db, ids);
    const { version } = crearVersion(db, datos, ids);
    const id = nuevoId();
    doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO, ejecuta: MATEO.id, tipo: "publicar", datos: { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });

    rechazarUpdate = true;
    await atenderEncargos(db, token);
    expect(doble.tabla("encargo").get(id)!.estado).toBe("en_curso");
    const publicadas = () => (db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n;
    expect(publicadas()).toBe(1);

    // Sigue caído: nada cambia y no se vuelve a ejecutar.
    await atenderEncargos(db, token);
    expect(doble.tabla("encargo").get(id)!.estado).toBe("en_curso");
    expect(publicadas()).toBe(1);

    rechazarUpdate = false;
    await atenderEncargos(db, token);
    const e = doble.tabla("encargo").get(id)!;
    expect(e.estado).toBe("hecho");
    expect((e.resultado as { publicacion_id: string }).publicacion_id).toBeTruthy();
    expect(publicadas()).toBe(1);
  });

  it("también tras reiniciar la app (sin memoria): el resultado sale de su línea de Logs", async () => {
    const cuenta = crearCuenta(db, ids);
    const { version } = crearVersion(db, datos, ids);
    const id = nuevoId();
    doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO, ejecuta: MATEO.id, tipo: "publicar", datos: { version_id: version, cuenta_social_id: cuenta, tipo: "trial" }, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
    rechazarUpdate = true;
    await atenderEncargos(db, token);
    olvidarResultadosPendientes(); // como si la app se hubiera cerrado
    rechazarUpdate = false;
    await atenderEncargos(db, token);
    const e = doble.tabla("encargo").get(id)!;
    expect(e.estado).toBe("hecho");
    expect((e.resultado as { publicacion_id: string }).publicacion_id).toBeTruthy();
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(1);
  });

  it("un encargo en_curso que esta app no ha hecho no se toca (puede estar haciéndolo otra)", async () => {
    const id = nuevoId();
    doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO, ejecuta: MATEO.id, tipo: "publicar", datos: {}, estado: "en_curso", resultado: null, actualizado_en: new Date().toISOString() });
    await atenderEncargos(db, token);
    expect(doble.tabla("encargo").get(id)!.estado).toBe("en_curso");
  });
});
