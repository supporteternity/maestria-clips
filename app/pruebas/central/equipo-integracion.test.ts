// F2 y Review Focus 1 contra el central LOCAL (oleada 2, agente 61). Cliente real de supabase-js, sin el doble. Se salta
// sin MCLIPS_CENTRAL_URL. Cómo se ejecuta (siempre dentro del candado, con el reset en el mismo comando):
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     npx vitest run pruebas/central/equipo-integracion.test.ts'
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { entrarComo } from "../central-fixtura";
import { reiniciarLimites } from "@/lib/limite";
import { conSesion, ok } from "@/lib/api";
import { tokenCentralDe, enPruebaDe } from "@/lib/central/sesion-central";
import * as sesion from "@/app/api/sesion/route";
import * as invitar from "@/app/api/central/equipo/invitar/route";
import * as equipo from "@/app/api/central/equipo/route";
import * as solicitudes from "@/app/api/central/solicitudes/route";
import * as aprobar from "@/app/api/central/solicitudes/[id]/aprobar/route";
import * as clientesAdmin from "@/app/api/central/clientes-admin/route";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const HUGO = "01JCJ0HN000000000000000000";
const CONTRASENA = "prueba-1234";
const persona = (n: number, nombre: string) => ({ id: `00000000-0000-4000-a000-00000000000${n}`, email: `${nombre}@prueba.local`, contrasena: CONTRASENA });
const FERNANDO = persona(1, "fernando");
const LUIS = persona(2, "luis");
const NAVARRO = persona(3, "navarro");
const LUCIA = persona(6, "lucia");
const marca = `${Date.now()}`;
const correo = (n: string) => `${n}-${marca}@prueba.local`;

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

const verContexto = conSesion("prueba.contexto", async (_req, ctx) => ok({ rol_central: ctx.rol_central }));

describe.skipIf(!URL_CENTRAL || !ANON)("F2 contra el central local (agente 61)", () => {
  let sb: SupabaseClient;
  let db: Database.Database;
  const clientes: string[] = [];

  beforeAll(() => {
    sb = servicio();
  });

  beforeEach(() => {
    ({ db } = prepararApp());
    reiniciarLimites();
  });

  afterAll(async () => {
    if (!sb) return;
    await sb.from("membresia").update({ rol: "clipper", en_prueba: false }).eq("persona_id", LUCIA.id).eq("cliente_id", HUGO);
    const { data: usuarios } = await sb.from("persona").select("id").like("email", `%-${marca}@prueba.local`);
    for (const u of usuarios ?? []) await sb.auth.admin.deleteUser(u.id);
    await sb.from("solicitud_acceso").delete().like("email", `%-${marca}@prueba.local`);
    for (const id of clientes) await sb.from("cliente").delete().eq("id", id);
  });

  describe("invitar: la app y el servidor", () => {
    it("navarro (director) invita a un clipper desde la app: queda la invitación aprobada en el central", async () => {
      const { cookie } = await entrarComo(NAVARRO);
      const email = correo("clipper");
      const r = await invitar.POST(peticion("POST", "/api/central/equipo/invitar", { cookie, cuerpo: { email, rol: "clipper", cliente_id: HUGO } }));
      expect(r.status).toBe(200);
      const { data } = await sb.from("solicitud_acceso").select("estado, rol, cliente_id").eq("email", email).single();
      expect(data).toEqual({ estado: "aprobada", rol: "clipper", cliente_id: HUGO });
    });

    it("la app no deja a navarro invitar a un admin (403) y, si se salta la app, el central responde 42501", async () => {
      const { cookie } = await entrarComo(NAVARRO);
      const email = correo("admin");
      const r = await invitar.POST(peticion("POST", "/api/central/equipo/invitar", { cookie, cuerpo: { email, rol: "admin", cliente_id: HUGO } }));
      expect(r.status).toBe(403);
      const directo = await (await como(NAVARRO.email)).rpc("invitar", { email, cliente: HUGO, rol: "admin" });
      expect(directo.error?.code).toBe("42501");
      const { data } = await sb.from("solicitud_acceso").select("id").eq("email", email);
      expect(data).toEqual([]);
    });

    it("navarro ve el equipo de Hugo con nombres y roles", async () => {
      const { cookie } = await entrarComo(NAVARRO);
      const r = await equipo.GET(peticion("GET", "/api/central/equipo", { cookie }));
      expect(r.status).toBe(200);
      const personas = ((await r.json()) as { personas: { email: string; rol: string }[] }).personas;
      expect(personas.map((p) => `${p.email}:${p.rol}`)).toEqual(
        expect.arrayContaining(["luis@prueba.local:admin", "navarro@prueba.local:director", "coord@prueba.local:admin_clippers", "mateo@prueba.local:clipper", "lucia@prueba.local:clipper", "hugo@prueba.local:usuario"]),
      );
      expect(personas.some((p) => p.email === "ana@prueba.local")).toBe(false);
    });
  });

  describe("Pide acceso", () => {
    it("con el enlace del cliente crea la solicitud pendiente (con ese cliente); la persona no entra hasta que la aprueban", async () => {
      const email = correo("pide");
      // DECISIONES 3.8: el código del enlace que comparte navarro (director de Hugo).
      const codigo = (await (await como(NAVARRO.email)).rpc("enlace_pedir_acceso", { cliente: HUGO })).data as string;
      const r = await solicitudes.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Pide", email, contrasena: CONTRASENA, codigo } }));
      expect(r.status).toBe(201);
      expect(await r.json()).toEqual({ estado: "pendiente" });
      const { data: s } = await sb.from("solicitud_acceso").select("id, estado, cliente_id").eq("email", email).single();
      expect(s!.estado).toBe("pendiente");
      expect(s!.cliente_id).toBe(HUGO);

      const antes = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: CONTRASENA } }));
      expect(antes.status).toBe(403);
      expect(((await antes.json()) as { error: { codigo: string } }).error.codigo).toBe("cuenta_pendiente");

      const luis = await entrarComo(LUIS);
      const lista = await solicitudes.GET(peticion("GET", "/api/central/solicitudes", { cookie: luis.cookie }));
      expect(((await lista.json()) as { solicitudes: { id: string }[] }).solicitudes.map((x) => x.id)).toContain(s!.id);
      const a = await aprobar.POST(peticion("POST", `/api/central/solicitudes/${s!.id}/aprobar`, { cookie: luis.cookie, cuerpo: { rol: "usuario", cliente_id: HUGO } }), { params: Promise.resolve({ id: s!.id }) });
      expect(a.status).toBe(200);

      const despues = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: CONTRASENA } }));
      expect(despues.status).toBe(200);
    });

    it("quien ya estaba invitado entra al momento con el enlace, sin solicitud; sin enlace, no (S2-4: sin oráculo)", async () => {
      const email = correo("invitado");
      await (await como(NAVARRO.email)).rpc("invitar", { email, cliente: HUGO, rol: "clipper" });
      const sin = await solicitudes.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Invitado", email, contrasena: CONTRASENA } }));
      expect(((await sin.json()) as { error: { codigo: string } }).error.codigo).toBe("sin_enlace");
      const codigo = (await (await como(NAVARRO.email)).rpc("enlace_pedir_acceso", { cliente: HUGO })).data as string;
      const r = await solicitudes.POST(peticion("POST", "/api/central/solicitudes", { cuerpo: { nombre: "Invitado", email, contrasena: CONTRASENA, codigo } }));
      expect(await r.json()).toEqual({ estado: "activa" });
      expect((await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email, contrasena: CONTRASENA } }))).status).toBe(200);
    });
  });

  describe("Clientes: «Nuevo cliente» solo superadmin", () => {
    it("luis (admin) recibe 403; fernando lo crea", async () => {
      const luis = await entrarComo(LUIS);
      expect((await clientesAdmin.POST(peticion("POST", "/api/central/clientes-admin", { cookie: luis.cookie, cuerpo: { nombre: `Marca ${marca}` } }))).status).toBe(403);
      const cris = await entrarComo(FERNANDO);
      const r = await clientesAdmin.POST(peticion("POST", "/api/central/clientes-admin", { cookie: cris.cookie, cuerpo: { nombre: `Marca ${marca}` } }));
      expect(r.status).toBe(201);
      const { id } = (await r.json()) as { id: string };
      clientes.push(id);
      const { data } = await sb.from("cliente").select("nombre").eq("id", id).single();
      expect(data!.nombre).toBe(`Marca ${marca}`);
    });
  });

  describe("Review Focus 1: a lucía le cambian el check y el rol con la sesión abierta", () => {
    it("tras el siguiente refresco de sesión, en_prueba y ctx.rol_central son los nuevos", async () => {
      const { cookie, tokenLocal } = await entrarComo(LUCIA);
      expect(enPruebaDe(db, tokenLocal)).toBe(false); // la semilla: lucía tiene el check
      const ctx = async () => ((await (await verContexto(peticion("GET", "/api/prueba", { cookie }))).json()) as { rol_central: string }).rol_central;
      expect(await ctx()).toBe("clipper");

      // navarro le quita el check (aquí con service_role: «Dar/quitar el check» es de la fase F4a).
      expect((await sb.from("membresia").update({ en_prueba: true }).eq("persona_id", LUCIA.id).eq("cliente_id", HUGO)).error).toBeNull();
      expect(enPruebaDe(db, tokenLocal)).toBe(false); // aún sin refrescar
      db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
      expect(await tokenCentralDe(tokenLocal)).toBeTruthy();
      expect(enPruebaDe(db, tokenLocal)).toBe(true);

      // luis la cambia de rol con invitar (admin puede dar director).
      expect((await (await como(LUIS.email)).rpc("invitar", { email: LUCIA.email, cliente: HUGO, rol: "director" })).error).toBeNull();
      db.prepare("UPDATE sesion_central SET caduca_en = '2000-01-01T00:00:00.000Z'").run();
      await tokenCentralDe(tokenLocal);
      expect(await ctx()).toBe("director");
    });
  });
});
