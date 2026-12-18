// B7 (oleada 2): un clipper publica directo solo «tras el check» también por los caminos que no traen la sesión de la
// persona. Desde S1-3 (17-dic) una clave de CLI no entra en modo central (401); en modo local, como la v1.
// Central de mentira (DobleCentral); Zernio simulado (MCLIPS_SIMULAR=1).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { crearClaveCli } from "@/lib/claves-cli";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { marcaActual } from "@/lib/api";
import * as sesion from "@/app/api/sesion/route";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";

let db: Database.Database;
let datos: string;

function conClave(ruta: string, clave: string, cuerpo: unknown): Request {
  return new Request(`http://127.0.0.1:4317${ruta}`, {
    method: "POST",
    headers: { authorization: `Bearer ${clave}`, "x-mclips-quien": "claude_cli", "content-type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
}

/** Vista previa y confirmar con la clave: devuelve los dos estados y el código de error si lo hay. */
async function publicarConClave(clave: string, cuerpo: Record<string, unknown>): Promise<{ previa: number; codigo?: string; publicar?: number }> {
  const r = await previa.POST(conClave("/api/publicaciones/vista-previa", clave, cuerpo));
  const j = await r.json();
  if (r.status !== 200) return { previa: r.status, codigo: j.error?.codigo };
  const c = await publicarRuta.POST(conClave("/api/publicaciones", clave, { confirmar: true, token_confirmacion: j.token_confirmacion }));
  return { previa: r.status, publicar: c.status, codigo: c.status === 201 ? undefined : (await c.json()).error?.codigo };
}

beforeEach(() => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_SIMULAR = "1";
  olvidarTokens();
  reiniciarLimites();
});

describe("clave de CLI en modo central", () => {
  let doble: DobleCentral;
  let ids: Ids;
  let cuenta: string;

  beforeEach(async () => {
    activarModoCentral();
    doble = new DobleCentral();
    // El doble común no sabe de publicaciones_de_cuenta: aquí responde vacío (o cae con el resto si `caido`).
    fijarFabricaCentral((t) => {
      const c = doble.clienteCon(t);
      const rpc = c.rpc.bind(c);
      return {
        ...c,
        from: c.from,
        auth: c.auth,
        rpc: async (nombre: string, args?: Record<string, unknown>) => {
          if (nombre !== "publicaciones_de_cuenta") return rpc(nombre as never, args as never);
          if (doble.caido) return { data: null, error: { message: "TypeError: fetch failed", code: "" } };
          return { data: [], error: null };
        },
      } as unknown as SupabaseClient;
    });
    doble.usuario(MATEO);
    doble.usuario(ANA);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(MATEO.id, ID_HUGO, "clipper"); // en_prueba: true
    doble.membresia(ANA.id, ID_HUGO, "director");
    ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
    await entrarComo(MATEO); // la sesión de MATEO en este equipo (rol del cliente activo)
    cuenta = crearCuenta(db, ids, "hugoestudiooficial");
  });

  afterEach(() => {
    fijarFabricaCentral(null);
    desactivarModoCentral();
  });

  const pedido = () => ({ version_id: crearVersion(db, datos, ids).version, cuenta_social_id: cuenta, tipo: "trial" });

  // S1-3 (auditoría 17-dic): en modo central la app no crea, lista ni anula claves mclips_; las que quedan son de la v1 y
  // nadie podría anularlas. Ya no valen: ni la de un clipper en prueba, ni la de un director, ni con el central caído.
  it("ninguna clave mclips_ publica en modo central: 401 clave_invalida en la vista previa y en el confirmar", async () => {
    await entrarComo(ANA);
    for (const persona_id of [MATEO.id, ANA.id]) {
      const { clave } = crearClaveCli(db, { marca_id: ID_HUGO, persona_id }, "Claude");
      expect(await publicarConClave(clave, pedido())).toEqual({ previa: 401, codigo: "clave_invalida" });
      const c = await publicarRuta.POST(conClave("/api/publicaciones", clave, { confirmar: true, token_confirmacion: "conf_x" }));
      expect(c.status).toBe(401);
    }
    doble.caido = true;
    const { clave } = crearClaveCli(db, ids, "Claude de Mateo");
    expect(await publicarConClave(clave, pedido())).toEqual({ previa: 401, codigo: "clave_invalida" });
  });
});

describe("modo local (v1): la clave de CLI publica como siempre", () => {
  it("vista previa y confirmar con la clave: 200 y 201", async () => {
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
    expect(cookieDe(r)).toMatch(/=/);
    const persona = (db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string }).id;
    const local: Ids = { marca_id: marcaActual(db)!, persona_id: persona };
    const cuenta = crearCuenta(db, local, "local_ig");
    const { clave } = crearClaveCli(db, local, "Claude Code");
    const cuerpo = { version_id: crearVersion(db, datos, local).version, cuenta_social_id: cuenta, tipo: "trial" };
    expect(await publicarConClave(clave, cuerpo)).toEqual({ previa: 200, publicar: 201 });
  });
});
