// Ayudas de las pruebas del central: leen la URL y las claves del Supabase local
// con `supabase status -o env` (nunca de un proyecto real).
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const CONTRASENA_PRUEBA = 'prueba-1234';
export const HUGO = '01JCJ0HN000000000000000000';
export const CRIS = '01JCCR1S000000000000000000';

type Entorno = { url: string; anon: string; servicio: string };
let entorno: Entorno | null = null;

function leerEntorno(): Entorno {
  if (entorno) return entorno;
  const carpeta = join(dirname(fileURLToPath(import.meta.url)), '..');
  // Con el Mac cargado, la comprobación de salud de la base a veces tarda más de 2 s y status falla: se reintenta.
  let salida = '';
  for (let intento = 1; ; intento++) {
    try {
      salida = execFileSync('supabase', ['status', '-o', 'env', '--workdir', carpeta], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      break;
    } catch (e) {
      if (intento >= 6) throw e;
      execFileSync('sleep', ['5']);
    }
  }
  const valores: Record<string, string> = {};
  for (const linea of salida.split('\n')) {
    const m = /^([A-Z_]+)="?(.*?)"?$/.exec(linea.trim());
    if (m) valores[m[1]] = m[2];
  }
  const url = valores.API_URL;
  const anon = valores.ANON_KEY ?? valores.PUBLISHABLE_KEY;
  const servicio = valores.SERVICE_ROLE_KEY ?? valores.SECRET_KEY;
  if (!url || !anon || !servicio) {
    throw new Error('supabase status no da API_URL, ANON_KEY o SERVICE_ROLE_KEY: ¿está arrancado?');
  }
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    throw new Error(`Solo se prueba contra el local, no contra ${url}`);
  }
  entorno = { url, anon, servicio };
  return entorno;
}

const opciones = { auth: { persistSession: false, autoRefreshToken: false } };

export function clienteAnonimo(): SupabaseClient {
  const { url, anon } = leerEntorno();
  return createClient(url, anon, opciones);
}

export function clienteServicio(): SupabaseClient {
  const { url, servicio } = leerEntorno();
  return createClient(url, servicio, opciones);
}

const sesiones = new Map<string, SupabaseClient>();

export async function entrarComo(email: string): Promise<SupabaseClient> {
  const ya = sesiones.get(email);
  if (ya) return ya;
  const cliente = clienteAnonimo();
  const { error } = await cliente.auth.signInWithPassword({ email, password: CONTRASENA_PRUEBA });
  if (error) throw new Error(`No se pudo entrar como ${email}: ${error.message}`);
  sesiones.set(email, cliente);
  return cliente;
}

export async function idDe(email: string): Promise<string> {
  const cliente = await entrarComo(email);
  const { data, error } = await cliente.auth.getUser();
  if (error || !data.user) throw new Error(`Sin usuario para ${email}`);
  return data.user.id;
}
