// B7 · pasada contra el central LOCAL (cierre de F1). Cliente real de supabase-js, sin el doble. Se salta sin
// MCLIPS_CENTRAL_URL. Cómo se ejecuta (solo este archivo: con esas variables las pruebas de la v1 irían en modo central):
//   cd central && supabase start && supabase db reset
//   cd ../app && eval "$(cd ../central && supabase status -o env | sed -n 's/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p')"
//   npx vitest run pruebas/central/integracion.test.ts
// Zernio simulado (MCLIPS_SIMULAR=1 en vitest.config.ts): nada sale de este equipo salvo hacia 127.0.0.1.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { crearBaseV1, crearCuenta, crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { vaciarBandeja } from "@/lib/central/bandeja";
import { atenderEncargos } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import * as clientesRuta from "@/app/api/central/clientes/route";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicarRuta from "@/app/api/publicaciones/route";
import * as migrarRuta from "@/app/api/central/migrar/route";

/** D3-3 (central 20261224000300): tomar_encargos da uno cada vez; atiende pasada tras pasada hasta vaciar. */
async function atenderTodos(db: Database.Database, token: string): Promise<number> {
  let total = 0;
  for (let n = await atenderEncargos(db, token); n > 0; n = await atenderEncargos(db, token)) total += n;
  return total;
}

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const SCRIPT_SUPERADMIN = path.join(CARPETA_CENTRAL, "scripts", "crear-superadmin.ts");

const HUGO = "01JCJ0HN000000000000000000";
const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000"; // de la semilla: la cuenta local lleva el mismo id
const CONTRASENA = "prueba-1234";
const MATEO = { id: "00000000-0000-4000-a000-000000000005", email: "mateo@prueba.local", contrasena: CONTRASENA };
const LUCIA = { id: "00000000-0000-4000-a000-000000000006", email: "lucia@prueba.local", contrasena: CONTRASENA };
const NAVARRO_ID = "00000000-0000-4000-a000-000000000003";
const PUBS_SEMILLA = ["01JPUBHUGOMATEO000000000", "01JPUBHUGOLUCIA000000000", "01JPUBCRISANA0000000000"];
const ZERNIO_CUENTA = "66b2e19d8c3f5a7e9d0b1c2d"; // el de las respuestas grabadas de Zernio

/** Clave de servicio del local (supabase status), para preparar y limpiar. Nunca de un proyecto real. */
function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY: ¿está arrancado el local?");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Cliente de supabase-js con la sesión de una persona de la semilla (sin pasar por la app). */
async function como(email: string): Promise<SupabaseClient> {
  const c = createClient(URL_CENTRAL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: CONTRASENA });
  if (error) throw new Error(`No entra ${email}: ${error.message}`);
  return c;
}

/** Filas de la bandeja que el central ha rechazado o no ha podido recibir (las recién encoladas no cuentan). */
const fallidas = (db: Database.Database) => db.prepare("SELECT tabla, ultimo_error FROM bandeja_central WHERE intentos > 0").all();

function sinCentral<T>(f: () => Promise<T>): Promise<T> {
  delete process.env.MCLIPS_CENTRAL_URL;
  delete process.env.MCLIPS_CENTRAL_ANON;
  return f().finally(() => {
    process.env.MCLIPS_CENTRAL_URL = URL_CENTRAL;
    process.env.MCLIPS_CENTRAL_ANON = ANON;
  });
}

describe.skipIf(!URL_CENTRAL || !ANON)("central local (B7)", () => {
  let sb: SupabaseClient;
  const limpiar = { publicaciones: [] as string[], eventos: [] as string[], encargos: [] as string[], clientes: [] as string[], usuarios: [] as string[] };
  const semillaPublicadaEn = new Map<string, string>();

  beforeAll(async () => {
    sb = servicio();
    // Preparar datos (service_role), como la semilla no los trae y se devuelven al acabar:
    // - las publicaciones de la semilla tienen publicada_en = now() del db reset: la regla de 30 minutos (que cuenta lo de
    //   todos los equipos, V2-FR-026) pararía cualquier publicación en la cuenta de mateo; se pasan a hace 5 días;
    // - mateo está en prueba en la semilla y en prueba no publica directo (F4b, 403 en_prueba): aquí ya ha pasado;
    // - la cuenta de mateo no trae id de Zernio (lo pone quien la conecta): el de las respuestas grabadas.
    const { data, error } = await sb.from("publicacion").select("id, publicada_en").in("id", PUBS_SEMILLA);
    if (error) throw new Error(error.message);
    for (const f of data ?? []) semillaPublicadaEn.set(f.id as string, f.publicada_en as string);
    await sb.from("publicacion").update({ publicada_en: new Date(Date.now() - 5 * 86400_000).toISOString() }).in("id", PUBS_SEMILLA);
    await sb.from("membresia").update({ en_prueba: false }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    await sb.from("cuenta_social").update({ zernio_cuenta_id: ZERNIO_CUENTA }).eq("id", CUENTA_MATEO);
  });

  afterAll(async () => {
    if (!sb) return;
    // Lo que esta pasada ha dejado en el central (la semilla queda como estaba).
    const errores: string[] = [];
    const quitar = async (tabla: string, col: string, valores: string[]) => {
      if (!valores.length) return;
      const { error } = await sb.from(tabla).delete().in(col, valores);
      if (error) errores.push(`${tabla}: ${error.message}`);
    };
    for (const [id, cuando] of semillaPublicadaEn) await sb.from("publicacion").update({ publicada_en: cuando }).eq("id", id);
    await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", MATEO.id).eq("cliente_id", HUGO);
    await sb.from("cuenta_social").update({ zernio_cuenta_id: null }).eq("id", CUENTA_MATEO);
    await quitar("evento_clip", "id", limpiar.eventos);
    await quitar("publicacion", "id", limpiar.publicaciones);
    await quitar("encargo", "id", limpiar.encargos);
    await quitar("actividad", "cliente_id", limpiar.clientes);
    await quitar("cliente", "id", limpiar.clientes);
    for (const id of limpiar.usuarios) {
      const { error } = await sb.auth.admin.deleteUser(id);
      if (error) errores.push(`usuario ${id}: ${error.message}`);
    }
    expect(errores).toEqual([]);
  });

  describe("mateo publica en simulación y el central lo ve según la RLS", () => {
    let db: Database.Database;
    let datos: string;
    let ids: Ids;
    let cookie: string;
    let tokenLocal: string;
    let pubId: string;

    beforeAll(async () => {
      ({ db, datos } = prepararApp());
      olvidarTokens();
      reiniciarLimites();
      ({ cookie, tokenLocal } = await entrarComo(MATEO));
      ids = { marca_id: HUGO, persona_id: MATEO.id };
    });

    it("entra por POST /api/sesion y elige el cliente Hugo", async () => {
      const r = await clientesRuta.GET(peticion("GET", "/api/central/clientes", { cookie }));
      expect(r.status).toBe(200);
      expect((await r.json()).clientes).toEqual([{ id: HUGO, nombre: "Hugo · Digital Guidance", rol: "clipper" }]);
      const p = await clientesRuta.PUT(peticion("PUT", "/api/central/clientes", { cookie, cuerpo: { cliente_id: HUGO } }));
      expect(p.status).toBe(200);
      expect(await p.json()).toEqual({ activo: HUGO, rol: "clipper" });
      expect(db.prepare("SELECT nombre FROM marca WHERE id = ?").get(HUGO)).toEqual({ nombre: "Hugo · Digital Guidance" });
    });

    it("publica (Zernio simulado) y, al vaciar la bandeja, la publicación está en el central", async () => {
      // La cuenta ya está en este equipo: elegir cliente la bajó del central (B1), con su id de Zernio.
      expect(db.prepare("SELECT zernio_cuenta_id FROM cuenta_social WHERE id = ? AND eliminado_en IS NULL").get(CUENTA_MATEO)).toEqual({ zernio_cuenta_id: ZERNIO_CUENTA });
      const { version } = crearVersion(db, datos, ids);
      const p = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: version, cuenta_social_id: CUENTA_MATEO, tipo: "trial" } }));
      expect(p.status, await p.clone().text()).toBe(200);
      const r = await publicarRuta.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: (await p.json()).token_confirmacion } }));
      expect(r.status).toBe(201);
      const pub = (await r.json()).publicacion;
      pubId = pub.id;
      limpiar.publicaciones.push(pubId);
      limpiar.eventos.push(pubId);
      const v = await vaciarBandeja(db, (await tokenCentralDe(tokenLocal))!);
      const pendientes = db.prepare("SELECT tabla, ultimo_error FROM bandeja_central").all();
      expect(pendientes).toEqual([]);
      expect(v.fallidas).toBe(0);
      const { data } = await (await como(MATEO.email)).from("publicacion").select("id, cliente_id, persona_id, version_id, tipo, estado, zernio_post_id").eq("id", pubId);
      expect(data).toEqual([{ id: pubId, cliente_id: HUGO, persona_id: MATEO.id, version_id: version, tipo: "trial", estado: "pendiente", zernio_post_id: pub.zernio_post_id }]); // S2-2: «publicada» la pone metricas-hora al verla en Zernio
      const ev = await sb.from("evento_clip").select("tipo").eq("id", pubId);
      expect(ev.data).toEqual([{ tipo: "subido" }]);
    });

    it("ana (clipper de Fernando) no la ve", async () => {
      const { data, error } = await (await como("ana@prueba.local")).from("publicacion").select("id").eq("id", pubId);
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });

    it("hugo (usuario de Hugo) la ve y no puede insertar publicaciones", async () => {
      const hugo = await como("hugo@prueba.local");
      const { data } = await hugo.from("publicacion").select("id").eq("id", pubId);
      expect(data).toEqual([{ id: pubId }]);
      const yo = (await hugo.auth.getUser()).data.user!.id;
      const intento = await hugo.from("publicacion").insert({
        id: "01JINTEGRACIONHUGO00000000",
        cliente_id: HUGO,
        cuenta_social_id: CUENTA_MATEO,
        persona_id: yo,
        version_id: "x",
        huella_dhash: "x",
        tipo: "feed",
        estado: "publicada",
      });
      expect(intento.error?.code).toBe("42501");
    });
  });

  describe("encargos: navarro pide, solo la app de mateo lo hace", () => {
    let db: Database.Database;
    let datos: string;
    let valido: string;
    let ajeno: string;

    beforeAll(async () => {
      ({ db, datos } = prepararApp());
      olvidarTokens();
      reiniciarLimites();
      // Preparar datos (service_role): lo que mateo publicó arriba en esta misma cuenta fue hace un momento, y la regla de
      // 30 minutos (cuenta lo de todos los equipos, V2-FR-026) pararía el encargo; se pasa a hace 1 hora.
      if (limpiar.publicaciones.length) {
        const { error } = await sb.from("publicacion").update({ publicada_en: new Date(Date.now() - 3600_000).toISOString() }).in("id", limpiar.publicaciones);
        if (error) throw new Error(error.message);
      }
    });

    it("navarro crea dos encargos con ejecuta = mateo", async () => {
      const ids = { marca_id: HUGO, persona_id: MATEO.id };
      await entrarComo(MATEO); // crea la persona local de mateo (la cuenta y la versión son suyas)
      crearCuenta(db, ids, "mateo_hugo", CUENTA_MATEO);
      const { version } = crearVersion(db, datos, ids);
      const navarro = await como("navarro@prueba.local");
      const r = await navarro
        .from("encargo")
        .insert([
          { cliente_id: HUGO, pedido_por: NAVARRO_ID, ejecuta: MATEO.id, tipo: "publicar", datos: { version_id: version, cuenta_social_id: CUENTA_MATEO, tipo: "trial" } },
          { cliente_id: HUGO, pedido_por: NAVARRO_ID, ejecuta: MATEO.id, tipo: "publicar", datos: { version_id: "01JNOESTAENESTEEQUIPO00000", cuenta_social_id: CUENTA_MATEO, tipo: "trial" } },
        ])
        .select("id, estado");
      expect(r.error).toBeNull();
      expect(r.data!.map((e) => e.estado)).toEqual(["pendiente", "pendiente"]);
      [valido, ajeno] = r.data!.map((e) => e.id as string);
      limpiar.encargos.push(valido, ajeno);
    });

    it("el trabajador de lucia no los toma", async () => {
      const { tokenLocal } = await entrarComo(LUCIA);
      expect(await atenderEncargos(db, (await tokenCentralDe(tokenLocal))!)).toBe(0);
      const { data } = await sb.from("encargo").select("estado").in("id", [valido, ajeno]);
      expect(data!.map((e) => e.estado)).toEqual(["pendiente", "pendiente"]);
    });

    it("el de mateo los toma: el válido queda hecho y el otro fallido con su motivo", async () => {
      const { tokenLocal } = await entrarComo(MATEO);
      const token = (await tokenCentralDe(tokenLocal))!;
      expect(await atenderTodos(db, token)).toBe(2);
      const { data } = await (await como("navarro@prueba.local")).from("encargo").select("id, estado, resultado").in("id", [valido, ajeno]);
      const de = (id: string) => data!.find((e) => e.id === id)!;
      expect(de(valido).estado, JSON.stringify(de(valido).resultado)).toBe("hecho");
      const hecho = de(valido).resultado as { publicacion_id: string; zernio_post_id: string };
      expect(hecho.zernio_post_id).toBeTruthy();
      limpiar.publicaciones.push(hecho.publicacion_id);
      limpiar.eventos.push(hecho.publicacion_id);
      expect(de(ajeno).estado).toBe("fallido");
      expect(de(ajeno).resultado).toEqual({ motivo: "Esta versión no está en este equipo.", codigo: "version_no_esta" });
      // Y la publicación del encargo sube al central como las demás.
      await vaciarBandeja(db, token);
      expect(db.prepare("SELECT tabla, ultimo_error FROM bandeja_central").all()).toEqual([]);
      const pub = await sb.from("publicacion").select("persona_id, cliente_id").eq("id", hecho.publicacion_id);
      expect(pub.data).toEqual([{ persona_id: MATEO.id, cliente_id: HUGO }]);
      // Otra pasada ya no toma nada.
      expect(await atenderEncargos(db, token)).toBe(0);
    });
  });

  describe("paso de una base v1 con un superadmin creado con el script", () => {
    let db: Database.Database;
    let v1: Ids;
    let cookie: string;
    const email = `jefa-${Date.now()}@prueba.local`;

    beforeAll(async () => {
      let datos: string;
      ({ db, datos } = prepararApp());
      v1 = await sinCentral(() => crearBaseV1(db, datos));
      limpiar.clientes.push(v1.marca_id);
      const u = await sb.auth.admin.createUser({ email, password: CONTRASENA, email_confirm: true });
      if (u.error) throw new Error(u.error.message);
      limpiar.usuarios.push(u.data.user!.id);
      const salida = execFileSync("node", [SCRIPT_SUPERADMIN, email], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
      expect(salida).toContain("ya es superadmin");
      ({ cookie } = await entrarComo({ email, contrasena: CONTRASENA }));
    });

    const cifras = async () => {
      const cuenta = async (tabla: string, col: string, valores: string[]) => (await sb.from(tabla).select("id", { count: "exact", head: true }).in(col, valores)).count;
      const pubs = (await sb.from("publicacion").select("id").eq("cliente_id", v1.marca_id)).data!.map((p) => p.id as string);
      return {
        cliente: await cuenta("cliente", "id", [v1.marca_id]),
        cuentas: await cuenta("cuenta_social", "cliente_id", [v1.marca_id]),
        publicaciones: pubs.length,
        metricas: await cuenta("metrica", "publicacion_id", pubs),
      };
    };

    it("migra 1/2/3/6 y repetirlo no duplica", async () => {
      const r1 = await migrarRuta.POST(peticion("POST", "/api/central/migrar", { cookie, cuerpo: { marca_id: v1.marca_id } }));
      expect(r1.status).toBe(200);
      expect(await r1.json()).toEqual({ cliente_id: v1.marca_id, cuentas: 2, publicaciones: 3, metricas: 6 });
      expect(fallidas(db)).toEqual([]);
      expect(await cifras()).toEqual({ cliente: 1, cuentas: 2, publicaciones: 3, metricas: 6 });
      const r2 = await migrarRuta.POST(peticion("POST", "/api/central/migrar", { cookie, cuerpo: { marca_id: v1.marca_id } }));
      expect(r2.status).toBe(200);
      expect(fallidas(db)).toEqual([]);
      expect(await cifras()).toEqual({ cliente: 1, cuentas: 2, publicaciones: 3, metricas: 6 });
      const vistas = (await sb.from("metrica").select("vistas").in("publicacion_id", (await sb.from("publicacion").select("id").eq("cliente_id", v1.marca_id)).data!.map((p) => p.id))).data!;
      expect(vistas.map((m) => m.vistas).sort()).toEqual([100, 100, 100, 200, 200, 200]);
    });

    it("un no superadmin (mateo) → 403", async () => {
      const { cookie: c } = await entrarComo(MATEO);
      const r = await migrarRuta.POST(peticion("POST", "/api/central/migrar", { cookie: c, cuerpo: { marca_id: v1.marca_id } }));
      expect(r.status).toBe(403);
    });
  });
});
