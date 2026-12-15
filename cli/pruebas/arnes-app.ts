// Arnés de la prueba de contrato CLI ↔ app: arranca la app compilada (next start) en un puerto libre de 127.0.0.1,
// con MCLIPS_SIMULAR=1 y los datos en una carpeta temporal, y ejecuta el `mclips` de verdad contra ella.
// No modifica la app: usa la carpeta MCLIPS_APP_DIR (por defecto, app/ de este repositorio) tal como está.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RAIZ = path.resolve(AQUI, '../..');
export const APP = path.resolve(process.env.MCLIPS_APP_DIR ?? path.join(RAIZ, 'app'));
const MCLIPS = path.resolve(AQUI, '../mclips.ts');
// `sin-red.ts` sustituye el fetch global en cada prueba; el arnés habla solo con 127.0.0.1, así que guarda el real al importarse.
const fetchReal = globalThis.fetch;

/** Una petición HTTP sin keep-alive (conexión nueva cada vez). Con fetch, el socket se reutilizaba entre peticiones; con
 *  `spawnSync` de mclips en medio (bloquean el bucle de eventos) y la máquina cargada, la siguiente petición iba por un
 *  socket que next start ya había cerrado y salía con ECONNRESET (FR-025 de contrato-app-noche, 3 de 3 veces). */
export function pedirSinKeepAlive(
  url: string,
  metodo: string,
  cabeceras: Record<string, string>,
  cuerpo?: string,
): Promise<{ status: number; texto: string }> {
  return new Promise((resolve, reject) => {
    const q = httpRequest(url, { method: metodo, headers: cabeceras, agent: false }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (t: string) => (texto += t));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, texto }));
      res.on('error', reject);
    });
    q.on('error', reject);
    q.end(cuerpo);
  });
}

/** Por qué no se puede arrancar la app (null si se puede). */
export function motivoSinApp(): string | null {
  if (!existsSync(path.join(APP, 'node_modules', 'next'))) return `la app de ${APP} no tiene dependencias (npm ci en app/)`;
  if (!existsSync(path.join(APP, '.next', 'BUILD_ID'))) return `la app de ${APP} no está compilada (npx next build en app/)`;
  return null;
}

/** Rutas de la API (carpetas bajo src/app/api) que todavía no existen en la app. */
export function rutasQueFaltan(...rutas: string[]): string[] {
  return rutas.filter((r) => !existsSync(path.join(APP, 'src', 'app', 'api', r, 'route.ts')));
}

/** Desplazamiento fijo de cada archivo de contrato (y del arnés de cli/arnes) sobre MCLIPS_ARNES_PUERTO: con varios workers, cada uno arranca su
 *  app en su propio puerto y no chocan. Un archivo nuevo que arranque la app añade aquí el suyo. */
export const DESPLAZAMIENTO_CONTRATO = { 'contrato-app': 0, 'contrato-app-noche': 1, arnes: 2 } as const;

/** Puerto de la app del arnés: MCLIPS_ARNES_PUERTO + desplazamiento si está puesta; si no, uno libre al azar (como antes). */
export async function puertoDelArnes(env: Record<string, string | undefined> = process.env, desplazamiento = 0): Promise<number> {
  const p = Number(env.MCLIPS_ARNES_PUERTO) + desplazamiento;
  return Number.isInteger(p) && p > 0 && p < 65536 && env.MCLIPS_ARNES_PUERTO ? p : puertoLibre();
}

async function puertoLibre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
}

export interface AppArrancada {
  url: string;
  datos: string;
  cookie: string;
  /** Clave de CLI creada por la propia app (null si la ruta aún no existe). */
  clave: string | null;
  parar(): void;
  pedir(metodo: string, ruta: string, cuerpo?: unknown, cabeceras?: Record<string, string>): Promise<{ status: number; datos: any }>;
  mclips(args: string[], env?: Record<string, string>): { codigo: number | null; salida: string; errores: string };
}

/** Email y contraseña de prueba, solo para la base temporal de esta prueba. */
const CUENTA_PRUEBA = { email: 'arnes@mclips.test', contrasena: 'contrasena-del-arnes-de-prueba' };

export async function arrancarApp(desplazamiento = 0): Promise<AppArrancada> {
  const puerto = await puertoDelArnes(process.env, desplazamiento);
  const url = `http://127.0.0.1:${puerto}`;
  const datos = mkdtempSync(path.join(tmpdir(), 'mclips-contrato-'));
  const next = path.join(APP, 'node_modules', 'next', 'dist', 'bin', 'next');
  const hijo: ChildProcess = spawn(process.execPath, [next, 'start', '--hostname', '127.0.0.1', '--port', String(puerto)], {
    cwd: APP,
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', MCLIPS_SIMULAR: '1', MCLIPS_SEMILLA: '1',
      MCLIPS_DATOS: datos,
      // Las migraciones del repositorio (la app las busca en ../migraciones si no se le dice).
      MCLIPS_MIGRACIONES: process.env.MCLIPS_MIGRACIONES ?? path.join(RAIZ, 'migraciones'),
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let registro = '';
  hijo.stdout?.on('data', (d) => (registro += d));
  hijo.stderr?.on('data', (d) => (registro += d));

  const pedir: AppArrancada['pedir'] = async (metodo, ruta, cuerpo, cabeceras = {}) => {
    const r = await pedirSinKeepAlive(url + ruta, metodo, { 'content-type': 'application/json', ...cabeceras },
      cuerpo === undefined ? undefined : JSON.stringify(cuerpo));
    const texto = r.texto;
    let d: unknown = texto;
    try {
      d = JSON.parse(texto);
    } catch {
      /* texto */
    }
    return { status: r.status, datos: d as any };
  };

  // Espera a que responda (cualquier respuesta HTTP vale), hasta 60 s.
  const limite = Date.now() + 60_000;
  for (;;) {
    if (hijo.exitCode !== null) throw new Error(`La app se cerró al arrancar:\n${registro.slice(-2000)}`);
    try {
      await fetchReal(url + '/', { signal: AbortSignal.timeout(1000) });
      break;
    } catch {
      if (Date.now() > limite) {
        hijo.kill();
        throw new Error(`La app no respondió en 60 s:\n${registro.slice(-2000)}`);
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  // Sesión de la persona (la primera vez crea la cuenta en la base temporal).
  const r = await fetchReal(url + '/api/sesion', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(CUENTA_PRUEBA),
  });
  const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
  if (!r.ok || !cookie) {
    hijo.kill();
    throw new Error(`No se pudo abrir sesión en la app (${r.status}): ${await r.text()}\n${registro.slice(-2000)}`);
  }

  // Clave de CLI creada como lo haría la persona en Sistema → Claves de mclips y del MCP.
  let clave: string | null = null;
  if (!rutasQueFaltan('claves-cli').length) {
    const c = await pedir('POST', '/api/claves-cli', { nombre: 'arnes de contrato' }, { cookie });
    // PREGUNTA al subagente 1: el nombre del campo con la clave (se muestra una sola vez). Se aceptan «clave» o «secreto».
    clave = (c.datos?.clave ?? c.datos?.secreto ?? null) as string | null;
    if (c.status >= 300 || typeof clave !== 'string') {
      hijo.kill();
      throw new Error(`POST /api/claves-cli no devolvió la clave (${c.status}): ${JSON.stringify(c.datos).slice(0, 300)}`);
    }
  }

  return {
    url,
    datos,
    cookie,
    clave,
    pedir,
    parar: () => {
      hijo.kill('SIGTERM');
    },
    mclips: (args, env = {}) => {
      const s = spawnSync(process.execPath, [MCLIPS, ...args], {
        encoding: 'utf8',
        timeout: 30_000,
        // HOME en la carpeta temporal: el mclips nunca lee el ~/.mclips-clave de quien lanza las pruebas.
        env: { PATH: process.env.PATH ?? '', HOME: datos, MCLIPS_URL: url, ...(clave ? { MCLIPS_CLAVE: clave } : {}), ...env },
      });
      return { codigo: s.status, salida: s.stdout, errores: s.stderr };
    },
  };
}
