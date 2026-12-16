// F5b (A7) · pasada contra el central LOCAL: la app (rutas de verdad, cliente real de supabase-js) lee el pago de un mes que
// cuadra con las lecturas guardadas, y el clipper bajo la meta recibe el aviso. Se salta sin MCLIPS_CENTRAL_URL.
// Cómo (con el candado, porque el local es compartido):
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     npx vitest run pruebas/central/f5b-integracion.test.ts'
import { execFileSync } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as pagos from "@/app/api/central/pagos/route";
import * as metas from "@/app/api/central/metas/route";
import * as ajustes from "@/app/api/central/ajustes-globales/route";
import type Database from "better-sqlite3";
import { entrarComo } from "../central-fixtura";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { sincronizarCuentas } from "@/lib/central/cuentas-central";
import { ubicacionParaCuenta } from "@/lib/ubicaciones";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const HUGO = "01JCJ0HN000000000000000000";
const MATEO_ID = "00000000-0000-4000-a000-000000000005";
const PUB = `01JF5BINTEG${Date.now()}`.padEnd(26, "0").slice(0, 26);

function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function entrar(email: string): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: "prueba-1234" } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

describe.skipIf(!URL_CENTRAL)("F5b contra el central local", () => {
  let db: Database.Database;
  beforeAll(async () => {
    ({ db } = prepararApp());
    const sb = servicio();
    const r1 = await sb.from("publicacion").insert({
      id: PUB, cliente_id: HUGO, cuenta_social_id: "01JCUENTAHUGOMATEO0000000", persona_id: MATEO_ID, version_id: PUB,
      huella_dhash: "0123456789abcdef", tipo: "feed", estado: "publicada", publicada_en: "2026-10-10T12:00:00Z",
    });
    if (r1.error) throw new Error(r1.error.message);
    const r2 = await sb.from("metrica").insert([
      { id: `${PUB.slice(0, 24)}M1`, publicacion_id: PUB, leida_en: "2026-10-31T12:00:00Z", vistas: 1000 },
      { id: `${PUB.slice(0, 24)}M2`, publicacion_id: PUB, leida_en: "2026-11-30T12:00:00Z", vistas: 4000 },
    ]);
    if (r2.error) throw new Error(r2.error.message);
  });

  afterAll(async () => {
    const sb = servicio();
    await sb.from("pago_mes").delete().in("mes", ["2026-10-01", "2026-11-01"]);
    await sb.from("publicacion").delete().eq("id", PUB);
    await sb.from("ajuste_global").update({ ubicacion_modo: "por_cuenta", ubicacion_global: null }).eq("id", "global");
  });

  it("el pago de noviembre cuadra con las lecturas guardadas (4.000 − 1.000) y se puede cerrar", async () => {
    const cookie = await entrar("luis@prueba.local");
    const d = await (await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).json();
    const fila = d.filas.find((f: { clipper_id: string }) => f.clipper_id === MATEO_ID);
    expect(fila).toMatchObject({ vistas: 3000, importe: 3, estado: "abierto" });
    expect(d.puede_cerrar).toBe(true);
    expect((await pagos.POST(peticion("POST", "/api/central/pagos", { cookie, cuerpo: { accion: "cerrar", mes: "2026-11" } }))).status).toBe(200);
    const despues = await (await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).json();
    expect(despues.cerrado).toBe(true);
  });

  it("mateo (clipper bajo la meta) recibe el aviso y solo ve su fila", async () => {
    const cookie = await entrar("mateo@prueba.local");
    const m = await (await metas.GET(peticion("GET", "/api/central/metas?zona=UTC", { cookie }))).json();
    expect(m).toMatchObject({ mostrar: true, meta_clips: 5, meta_trials: 10 });
    const d = await (await pagos.GET(peticion("GET", "/api/central/pagos?mes=2026-11", { cookie }))).json();
    expect(new Set(d.filas.map((f: { clipper_id: string }) => f.clipper_id))).toEqual(new Set([MATEO_ID]));
  });

  it("C4: el superadmin elige la ubicación global; al bajar las cuentas, mateo publica con ella", async () => {
    db.prepare("INSERT INTO ubicacion (id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES ('UGINT', 'Miami', 'Florida', 'Estados Unidos', 'US', 25.76, -80.19, 'x', 'x')").run();
    const cookie = await entrar("fernando@prueba.local");
    const cuerpo = { tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "global", trials_cuentan_pago: true, ubicacion_global_id: "UGINT" };
    const r = await ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie, cuerpo }));
    expect(r.status).toBe(200);
    expect((await r.json()).ajustes.ubicacion_global).toMatchObject({ id: "UGINT", ciudad: "Miami", latitud: 25.76 });
    const { data } = await servicio().from("ajuste_global").select("ubicacion_modo, ubicacion_global").eq("id", "global").single();
    expect(data).toMatchObject({ ubicacion_modo: "global", ubicacion_global: { id: "UGINT", ciudad: "Miami", pais: "Estados Unidos" } });
    // Otro equipo (base nueva, sin esa ubicación): mateo baja sus cuentas y todas llevan la global.
    const otra = prepararApp().db;
    const m = await entrarComo({ email: "mateo@prueba.local", contrasena: "prueba-1234" });
    await sincronizarCuentas(otra, (await tokenCentralDe(m.tokenLocal))!, HUGO);
    expect(ubicacionParaCuenta(otra, HUGO, "01JCUENTAHUGOMATEO0000000")).toMatchObject({ id: "UGINT", ciudad: "Miami", longitud: -80.19 });
  });

  it("el admin no guarda los Ajustes globales", async () => {
    const cookie = await entrar("luis@prueba.local");
    const r = await ajustes.PUT(peticion("PUT", "/api/central/ajustes-globales", { cookie, cuerpo: { tarifa_por_mil: 9, umbral_pegando: 1, meta_clips_dia: 1, meta_trials_dia: 1, ubicacion_modo: "global", trials_cuentan_pago: false } }));
    expect(r.status).toBe(403);
  });
});
