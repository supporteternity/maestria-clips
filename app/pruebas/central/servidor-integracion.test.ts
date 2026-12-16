// A11 · F1b contra el Supabase LOCAL: «Preparar mi Supabase» aplica de verdad todas las migraciones del central, en orden,
// sobre un esquema public vacío. La «API de gestión» es la simulada, pero cada consulta va a Postgres del local por
// pg-meta (/pg/query, como Studio). Nunca la API de gestión real.
// VACÍA public Y DEJA EL LOCAL SIN SEMILLA: por eso se salta salvo con MCLIPS_PRUEBA_SERVIDOR_VACIO=1 (y
// MCLIPS_CENTRAL_URL / MCLIPS_CENTRAL_ANON). Así la suite de la app con el central puesto no rompe la base de los demás.
// Se corre sola, dentro del candado y con `supabase db reset` antes y después (el de después, aunque falle):
//   bash central/scripts/candado.sh bash -c 'cd central && supabase db reset && cd ../app && \
//     eval "$(cd ../central && supabase status -o env | sed -n "s/^API_URL=/export MCLIPS_CENTRAL_URL=/p; s/^ANON_KEY=/export MCLIPS_CENTRAL_ANON=/p")" && \
//     MCLIPS_PRUEBA_SERVIDOR_VACIO=1 npx vitest run pruebas/central/servidor-integracion.test.ts; r=$?; \
//     cd ../central && supabase db reset; exit $r'
import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, it, expect, beforeAll } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { apiGestionSimulada, crearClienteGestion, type ApiSimulada } from "@/lib/central/gestion-supabase";
import { leerPaquete, preparar, vistaPrevia, hayPersonas } from "@/lib/central/servidor";

const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
const ANON = process.env.MCLIPS_CENTRAL_ANON;
// Permiso explícito para vaciar public del local (ver cabecera).
const VACIO_PERMITIDO = process.env.MCLIPS_PRUEBA_SERVIDOR_VACIO === "1";
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");
const REF = "localsupabaseprueba";
const REF20 = `${REF}x`; // 20 letras, como una referencia de verdad
const TOKEN = "sbp_local_falso_0000000000_000000";

function claveServicio(): string {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY");
  return clave;
}

async function sqlLocal(consulta: string): Promise<{ filas: unknown[] } | { error: string }> {
  const servicio = claveServicio();
  const r = await fetch(`${URL_CENTRAL}/pg/query`, {
    method: "POST",
    headers: { apikey: servicio, Authorization: `Bearer ${servicio}`, "content-type": "application/json" },
    body: JSON.stringify({ query: consulta }),
  });
  const cuerpo = (await r.json()) as unknown;
  if (!r.ok) return { error: (cuerpo as { message?: string }).message ?? JSON.stringify(cuerpo) };
  return { filas: cuerpo as unknown[] };
}

const VACIAR = `drop schema public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;`;

describe.skipIf(!URL_CENTRAL || !ANON || !VACIO_PERMITIDO)("Preparar contra el Supabase local", () => {
  let api: ApiSimulada;
  const paquete = leerPaquete(path.join(CARPETA_CENTRAL, "supabase"));
  const cliente = () => crearClienteGestion({ token: TOKEN, fetch: api.fetch });

  beforeAll(async () => {
    const r = await sqlLocal(VACIAR);
    if ("error" in r) throw new Error(`No pude vaciar public: ${r.error}`);
    // Límite pequeño a propósito: las migraciones grandes van troceadas contra Postgres de verdad.
    api = apiGestionSimulada({ ref: REF20, token: TOKEN, ejecutarSql: sqlLocal, limiteBytes: 6000 });
  });

  it("en un proyecto vacío, la vista previa pide todas las migraciones", async () => {
    const v = await vistaPrevia(cliente(), REF20, paquete);
    expect(v.version_actual).toBeNull();
    expect(v.migraciones_pendientes).toEqual(paquete.migraciones.map((m) => m.nombre));
    expect(v.tablas).toEqual(expect.arrayContaining(["persona", "membresia", "version_esquema"]));
  });

  it("preparar aplica todas en orden y las apunta en version_esquema", async () => {
    const r = await preparar(cliente(), REF20, paquete);
    expect(r.migraciones).toEqual(paquete.migraciones.map((m) => m.nombre));
    const filas = await sqlLocal("select nombre from public.version_esquema where tipo = 'migracion' order by aplicada_en, nombre");
    expect("filas" in filas && (filas.filas as { nombre: string }[]).map((f) => f.nombre)).toEqual(paquete.migraciones.map((m) => m.nombre));
    const tablas = await sqlLocal("select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name in ('persona','cliente','membresia','encargo','conexion_zernio')");
    expect("filas" in tablas && (tablas.filas[0] as { n: number }).n).toBe(5);
    // Algún trozo fue más pequeño que la migración entera: se troceó de verdad.
    expect(api.estado.sql.some((s) => !s.startsWith("begin;") && s.includes("create policy"))).toBe(true);
    // Aplica todas las migraciones troceadas contra Postgres de verdad: con el Mac cargado pasa de los 30 s de serie
    // (en todas.sh se vio 30,4 s y el caso siguiente caía en cadena).
  }, 180_000);

  it("preparar otra vez no manda nada que cambie el proyecto", async () => {
    const antes = api.escrituras().length;
    const r = await preparar(cliente(), REF20, paquete);
    expect(r.migraciones).toEqual([]);
    expect(api.escrituras().length).toBe(antes);
    expect((await vistaPrevia(cliente(), REF20, paquete)).al_dia).toBe(true);
  });

  it("la primera cuenta que se registra queda superadmin y activa; la siguiente, pendiente", async () => {
    expect(await hayPersonas(cliente(), REF20)).toBe(false);
    const anon = createClient(URL_CENTRAL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
    const sello = Date.now();
    const a = await anon.auth.signUp({ email: `primera-${sello}@prueba.local`, password: "prueba-1234-larga" });
    expect(a.error).toBeNull();
    const b = await createClient(URL_CENTRAL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } }).auth.signUp({
      email: `segunda-${sello}@prueba.local`,
      password: "prueba-1234-larga",
    });
    expect(b.error).toBeNull();
    const filas = await sqlLocal(`select email, es_superadmin, estado from public.persona where email like '%-${sello}@prueba.local' order by email`);
    expect("filas" in filas && filas.filas).toEqual([
      { email: `primera-${sello}@prueba.local`, es_superadmin: true, estado: "activa" },
      { email: `segunda-${sello}@prueba.local`, es_superadmin: false, estado: "pendiente" },
    ]);
    expect(await hayPersonas(cliente(), REF20)).toBe(true);
  });
});
