// Ayudas de las pruebas contra el central LOCAL (oleada 2): clave de servicio, sesión de una persona de la semilla y
// «equipos» (cada uno, su SQLite en memoria y su carpeta de datos, como un Mac de verdad). Nunca contra un proyecto real.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type Database from "better-sqlite3";
import { fijarBase } from "@/lib/base";
import { baseDePrueba } from "../ayuda";

export const URL_CENTRAL = process.env.MCLIPS_CENTRAL_URL;
export const ANON = process.env.MCLIPS_CENTRAL_ANON;
const CARPETA_CENTRAL = path.resolve(__dirname, "../../../central");

export const CONTRASENA = "prueba-1234";
export const HUGO = "01JCJ0HN000000000000000000";
export const CRIS = "01JCCR1S000000000000000000";
export const CUENTA_MATEO = "01JCUENTAHUGOMATEO0000000";
export const CUENTA_LUCIA = "01JCUENTAHUGOLUCIA0000000";
export const CUENTA_OFICIAL = "01JCUENTAHUGOOFICIAL00000"; // compartida
export const PUB_MATEO = "01JPUBHUGOMATEO000000000";
export const PUB_LUCIA = "01JPUBHUGOLUCIA000000000";
export const PUB_ANA = "01JPUBCRISANA0000000000";
/** Id de cuenta de Zernio de las respuestas grabadas (listar-cuentas.json). */
export const ZERNIO_CUENTA = "66b2e19d8c3f5a7e9d0b1c2d";

export interface Persona {
  id: string;
  email: string;
  contrasena: string;
}
const p = (n: number, nombre: string): Persona => ({ id: `00000000-0000-4000-a000-00000000000${n}`, email: `${nombre}@prueba.local`, contrasena: CONTRASENA });
/** Las 8 personas de `central/supabase/seed.sql`. */
export const SEMILLA = {
  fernando: p(1, "fernando"),
  luis: p(2, "luis"),
  navarro: p(3, "navarro"),
  coord: p(4, "coord"),
  mateo: p(5, "mateo"),
  lucia: p(6, "lucia"),
  ana: p(7, "ana"),
  hugo: p(8, "hugo"),
};

/** Clave de servicio del local (supabase status), para preparar datos y limpiar. Nunca de un proyecto real. */
export function servicio(): SupabaseClient {
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(URL_CENTRAL ?? "")) throw new Error(`Solo contra el local, no contra ${URL_CENTRAL}`);
  const salida = execFileSync("supabase", ["status", "-o", "env", "--workdir", CARPETA_CENTRAL], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const clave = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1];
  if (!clave) throw new Error("supabase status no da SERVICE_ROLE_KEY: ¿está arrancado el local?");
  return createClient(URL_CENTRAL!, clave, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Cliente de supabase-js con la sesión de una persona (sin pasar por la app): lo que vería quien llama al servidor. */
export async function como(email: string, contrasena = CONTRASENA): Promise<SupabaseClient> {
  const c = createClient(URL_CENTRAL!, ANON!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: contrasena });
  if (error) throw new Error(`No entra ${email}: ${error.message}`);
  return c;
}

/** Un equipo (un Mac): su base local y su carpeta de datos. */
export interface Equipo {
  nombre: string;
  db: Database.Database;
  datos: string;
}

export function nuevoEquipo(nombre: string): Equipo {
  return { nombre, db: baseDePrueba(), datos: fs.mkdtempSync(path.join(os.tmpdir(), `mclips-${nombre}-`)) };
}

/** Pone este equipo como «la app abierta» (base y carpeta de datos) y ejecuta `f`. Las pruebas van una detrás de otra. */
export function en<T>(e: Equipo, f: () => T): T {
  fijarBase(e.db);
  process.env.MCLIPS_DATOS = e.datos;
  return f();
}
