// F3a · cuentas multi-red contra el central LOCAL (agente 62). Cliente real de supabase-js; se salta sin MCLIPS_CENTRAL_URL.
// Cómo se ejecuta (dentro del candado, con la base recién puesta):
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     npx vitest run pruebas/central/cuentas-integracion.test.ts'
// Zernio simulado (MCLIPS_SIMULAR=1 en vitest.config.ts): nada sale de este equipo salvo hacia 127.0.0.1.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params } from "../ayuda";
import { crearVersion, entrarComo } from "../central-fixtura";
import { vaciarBandeja } from "@/lib/central/bandeja";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { sincronizarCuentas, crearCuentaCentral, cambiarCuentaCentral } from "@/lib/central/cuentas-central";
import { listarCuentas } from "@/lib/cuentas";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";
import * as conexionRuta from "@/app/api/conexiones/[servicio]/route";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");

const HUGO = "01JCJ0HN000000000000000000";
const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000";
const CUENTA_LUCIA = "01JCUENTAHUGOLUCIA0000000";
const CUENTA_OFICIAL = "01JCUENTAHUGOOFICIAL00000"; // compartida
const CONTRASENA = "prueba-1234";
const MATEO = { id: "00000000-0000-4000-a000-000000000005", email: "mateo@prueba.local", contrasena: CONTRASENA };
const LUCIA = { id: "00000000-0000-4000-a000-000000000006", email: "lucia@prueba.local", contrasena: CONTRASENA };
const COORD = { id: "00000000-0000-4000-a000-000000000004", email: "coord@prueba.local", contrasena: CONTRASENA };
const CLAVE_ZERNIO = "sk_prueba_f3a_vault_9f8e7d6c5b4a";
const PUBS_SEMILLA = ["01JPUBHUGOMATEO000000000", "01JPUBHUGOLUCIA000000000", "01JPUBCRISANA0000000000"];

function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY: ¿está arrancado el local?");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function como(email: string): Promise<SupabaseClient> {
  const c = createClient(URL_CENTRAL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: CONTRASENA });
  if (error) throw new Error(`No entra ${email}: ${error.message}`);
  return c;
}

const vivas = (db: Database.Database) => listarCuentas(db, HUGO).map((c) => c.id).sort();

describe.skipIf(!URL_CENTRAL || !ANON)("F3a · cuentas multi-red contra el central local", () => {
  let sb: SupabaseClient;
  let db: Database.Database;
  let datos: string;
  let mateo: { cookie: string; token: string };
  let tokenCoord: string;
  let tiktok: string;
  const limpiar = { cuentas: [] as string[], publicaciones: [] as string[] };
  const semillaPublicadaEn = new Map<string, string>();

  beforeAll(async () => {
    sb = servicio();
    // Preparar datos (service_role; se devuelven al acabar): las publicaciones de la semilla (publicada_en = now() del
    // db reset) se pasan a hace 5 días para que la regla de 30 minutos no pare la publicación de mateo, y mateo, en prueba
    // en la semilla (en prueba no publica directo: F4b, 403 en_prueba), ya ha pasado la prueba.
    const { data, error } = await sb.from("publicacion").select("id, publicada_en").in("id", PUBS_SEMILLA);
    if (error) throw new Error(error.message);
    for (const f of data ?? []) semillaPublicadaEn.set(f.id as string, f.publicada_en as string);
    await sb.from("publicacion").update({ publicada_en: new Date(Date.now() - 5 * 86400_000).toISOString() }).in("id", PUBS_SEMILLA);
    await sb.from("membresia").update({ en_prueba: false }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    ({ db, datos } = prepararApp());
    olvidarTokens();
    reiniciarLimites();
    const c = await entrarComo(COORD);
    tokenCoord = (await tokenCentralDe(c.tokenLocal))!;
    const m = await entrarComo(MATEO);
    mateo = { cookie: m.cookie, token: (await tokenCentralDe(m.tokenLocal))! };
  });

  afterAll(async () => {
    if (!sb) return;
    for (const [id, cuando] of semillaPublicadaEn) await sb.from("publicacion").update({ publicada_en: cuando }).eq("id", id);
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    await sb.from("cuenta_social").update({ zernio_cuenta_id: null }).eq("id", CUENTA_MATEO); // lo puso mateo en la prueba
    await sb.from("ajuste_global").update({ ubicacion_modo: "por_cuenta" }).eq("id", "global");
    if (limpiar.publicaciones.length) {
      await sb.from("evento_clip").delete().in("id", limpiar.publicaciones);
      await sb.from("publicacion").delete().in("id", limpiar.publicaciones);
    }
    if (limpiar.cuentas.length) await sb.from("cuenta_social").delete().in("id", limpiar.cuentas);
  });

  it("el clipper solo baja las suyas y las compartidas (RLS)", async () => {
    expect(await sincronizarCuentas(db, mateo.token, HUGO)).toBe(2);
    expect(vivas(db)).toEqual([CUENTA_MATEO, CUENTA_OFICIAL].sort());
    expect(db.prepare("SELECT 1 FROM cuenta_social WHERE id = ?").get(CUENTA_LUCIA)).toBeUndefined();
  });

  it("coord crea una cuenta de TikTok asignada a mateo: aparece en su equipo tras sincronizarCuentas", async () => {
    const c = await crearCuentaCentral(db, tokenCoord, HUGO, { red: "tiktok", usuario: "mateo_f3a_tt", clipper_id: MATEO.id }, { rol: "admin_clippers" });
    tiktok = c.id;
    limpiar.cuentas.push(tiktok);
    const { data } = await sb.from("cuenta_social").select("red, clipper_id, cliente_id").eq("id", tiktok).single();
    expect(data).toEqual({ red: "tiktok", clipper_id: MATEO.id, cliente_id: HUGO });
    // Sincronizar como mateo: las de lucia que bajó coord en este mismo equipo se marcan borradas.
    expect(await sincronizarCuentas(db, mateo.token, HUGO)).toBe(3);
    expect(vivas(db)).toEqual([CUENTA_MATEO, CUENTA_OFICIAL, tiktok].sort());
    const deMateo = listarCuentas(db, HUGO).filter((x) => x.clipper_id === MATEO.id);
    expect(new Set(deMateo.map((x) => x.red))).toEqual(new Set(["instagram", "tiktok"]));
  });

  it("lucia no la ve", async () => {
    const { data } = await (await como(LUCIA.email)).from("cuenta_social").select("id").eq("id", tiktok);
    expect(data).toEqual([]);
  });

  it("repetir la misma red y usuario en el cliente da 409 ya_existe", async () => {
    await expect(crearCuentaCentral(db, tokenCoord, HUGO, { red: "tiktok", usuario: "MATEO_F3A_TT" }, { rol: "admin_clippers" })).rejects.toMatchObject({ codigo: "ya_existe", estado: 409 });
  });

  it("un clipper no puede asignarse una cuenta de otro (la RLS no la deja cambiar)", async () => {
    await expect(cambiarCuentaCentral(db, mateo.token, HUGO, CUENTA_LUCIA, { compartida: true }, { rol: "clipper" })).rejects.toMatchObject({ codigo: "sin_permiso" });
  });

  it("mateo publica (Zernio simulado) en su cuenta bajada y la publicación llega al central sin 23503", async () => {
    // La cuenta de la semilla no tiene id de Zernio: mateo no puede ponerlo (S2-2, 20261225000100); lo pone la
    // coordinadora (admin de clippers) y baja.
    await expect(cambiarCuentaCentral(db, mateo.token, HUGO, CUENTA_MATEO, { zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" }, { rol: "clipper" })).rejects.toMatchObject({ codigo: "sin_permiso" });
    await cambiarCuentaCentral(db, tokenCoord, HUGO, CUENTA_MATEO, { zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" }, { rol: "admin_clippers" });
    expect(db.prepare("SELECT sincronizada_en IS NOT NULL AS bajada FROM cuenta_social WHERE id = ?").get(CUENTA_MATEO)).toEqual({ bajada: 1 });
    const { version } = crearVersion(db, datos, { marca_id: HUGO, persona_id: MATEO.id });
    const p = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie: mateo.cookie, cuerpo: { version_id: version, cuenta_social_id: CUENTA_MATEO, tipo: "trial" } }));
    expect(p.status, await p.clone().text()).toBe(200);
    const r = await publicarRuta.POST(peticion("POST", "/api/publicaciones", { cookie: mateo.cookie, cuerpo: { confirmar: true, token_confirmacion: (await p.json()).token_confirmacion } }));
    expect(r.status).toBe(201);
    const pub = (await r.json()).publicacion;
    limpiar.publicaciones.push(pub.id);
    await vaciarBandeja(db, mateo.token);
    expect(db.prepare("SELECT tabla, ultimo_error FROM bandeja_central WHERE intentos > 0").all()).toEqual([]);
    const { data } = await sb.from("publicacion").select("cuenta_social_id, persona_id").eq("id", pub.id).single();
    expect(data).toEqual({ cuenta_social_id: CUENTA_MATEO, persona_id: MATEO.id });
  });

  it("ubicación por cuenta baja a la SQLite; en modo global la cuenta usa la de la marca", async () => {
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES ('01JF3AUBICACION00000000000', ?, 'Newark', 'New Jersey', 'Estados Unidos', 'US', 40.7357, -74.1724, 'x', 'x')").run(HUGO);
    await cambiarCuentaCentral(db, mateo.token, HUGO, tiktok, { ubicacion_id: "01JF3AUBICACION00000000000" }, { rol: "clipper" });
    const { data } = await sb.from("cuenta_social").select("ubicacion").eq("id", tiktok).single();
    expect(data!.ubicacion).toMatchObject({ ciudad: "Newark", latitud: 40.7357 });
    db.prepare("UPDATE cuenta_social SET ubicacion_id = NULL WHERE id = ?").run(tiktok);
    await sincronizarCuentas(db, mateo.token, HUGO);
    expect(listarCuentas(db, HUGO).find((c) => c.id === tiktok)!.ubicacion_id).toBe("01JF3AUBICACION00000000000");
    const cambio = await (await como("fernando@prueba.local")).from("ajuste_global").update({ ubicacion_modo: "global" }).eq("id", "global").select("ubicacion_modo");
    expect(cambio.data).toEqual([{ ubicacion_modo: "global" }]);
    await sincronizarCuentas(db, mateo.token, HUGO);
    expect(listarCuentas(db, HUGO).find((c) => c.id === tiktok)!.ubicacion_id).toBeNull();
    await expect(cambiarCuentaCentral(db, mateo.token, HUGO, tiktok, { ubicacion_id: null }, { rol: "clipper" })).rejects.toMatchObject({ codigo: "ubicacion_global" });
  });

  it("la clave de Zernio queda en el Vault (solo service_role la lee) y no en claro en la SQLite ni en Logs", async () => {
    const r = await conexionRuta.PUT(peticion("PUT", "/api/conexiones/zernio", { cookie: mateo.cookie, cuerpo: { secreto: CLAVE_ZERNIO } }), params({ servicio: "zernio" }));
    expect(r.status).toBe(200);
    const leida = await sb.rpc("leer_clave_zernio", { persona: MATEO.id });
    expect(leida.data).toBe(CLAVE_ZERNIO);
    const yo = await como(MATEO.email);
    expect((await yo.rpc("leer_clave_zernio", { persona: MATEO.id })).error?.code).toBe("42501");
    expect((await yo.from("conexion_zernio").select("*")).data ?? []).toEqual([]);
    const tablas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
    for (const t of tablas) for (const f of db.prepare(`SELECT * FROM "${t}"`).all()) expect(JSON.stringify(f), `tabla ${t}`).not.toContain(CLAVE_ZERNIO.slice(3, -4));
    // Logs del central (actividad y error_app que subió la bandeja): tampoco.
    await vaciarBandeja(db, mateo.token);
    for (const t of ["actividad", "error_app"]) {
      const { data } = await sb.from(t).select("*").eq("persona_id", MATEO.id);
      expect(JSON.stringify(data ?? [])).not.toContain(CLAVE_ZERNIO.slice(3, -4));
    }
  });
});
