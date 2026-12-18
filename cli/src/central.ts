// mclips contra el central (v2, V2-FR-053): `mclips login --central <url>` (pide la clave sin eco; MCLIPS_CLAVE para scripts) guarda el login en
// <MCLIPS_CONFIG_DIR o ~/.mclips>/central.json (permisos 600) y, mientras exista, los comandos van a la herramienta
// del MCP remoto (/functions/v1/mcp) con X-Mclips-Quien: claude_cli. `mclips logout` lo borra y mclips vuelve a la app
// local de este equipo (v1), que sigue igual.
// - La clave solo viaja a un central por https (o por http si es este equipo) y nunca se imprime: se enseña mc_live_••••XXXX.
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface EntornoCentral {
  env: Record<string, string | undefined>;
  fetch?: Fetch;
  salida: (t: string) => void;
  error: (t: string) => void;
  /** Pide la clave por la terminal sin eco (tanda 2 §12); null si no hay terminal. */
  leerClave?: (pregunta: string) => Promise<string | null>;
}

export interface LoginCentral {
  central: string;
  clave: string;
}

const HOSTS_LOCALES = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function rutaLogin(env: Record<string, string | undefined>): string | null {
  // F10 · Windows: allí la carpeta personal está en USERPROFILE (HOME no suele existir).
  const personal = env.HOME?.trim() || env.USERPROFILE?.trim() || '';
  const carpeta = env.MCLIPS_CONFIG_DIR?.trim() || (personal ? path.join(personal, '.mclips') : '');
  return carpeta ? path.join(carpeta, 'central.json') : null;
}

export function leerLogin(env: Record<string, string | undefined>): LoginCentral | null {
  const ruta = rutaLogin(env);
  if (!ruta || !existsSync(ruta)) return null;
  try {
    const d = JSON.parse(readFileSync(ruta, 'utf8')) as Partial<LoginCentral>;
    return typeof d.central === 'string' && typeof d.clave === 'string' ? { central: d.central, clave: d.clave } : null;
  } catch {
    return null;
  }
}

export const tapada = (clave: string) => `mc_live_••••${clave.slice(-4)}`;

class ErrorCentral extends Error {
  readonly codigo: string;
  readonly salida: number;
  constructor(codigo: string, mensaje: string, salida = 1) {
    super(mensaje);
    this.codigo = codigo;
    this.salida = salida;
  }
}

function endpoint(central: string): string {
  let u: URL;
  try {
    u = new URL(central);
  } catch {
    throw new ErrorCentral('url_mala', `La dirección del central no es válida: ${central}`, 2);
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && HOSTS_LOCALES.has(u.hostname))) {
    throw new ErrorCentral('url_no_segura', 'El central va por https (solo este equipo puede ir por http): la clave no viaja sin cifrar.', 2);
  }
  const base = u.href.replace(/\/+$/, '');
  return base.endsWith('/functions/v1/mcp') ? base : `${base}/functions/v1/mcp`;
}

interface ResultadoHerramienta {
  texto: string;
  datos: unknown;
}

async function llamarHerramienta(login: LoginCentral, nombre: string, args: Record<string, unknown>, f: Fetch): Promise<ResultadoHerramienta> {
  let r: Response;
  try {
    r = await f(endpoint(login.central), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${login.clave}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'X-Mclips-Quien': 'claude_cli',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nombre, arguments: args } }),
    });
  } catch (e) {
    if (e instanceof ErrorCentral) throw e;
    throw new ErrorCentral('central_no_responde', `No pude hablar con el central en ${login.central}. Comprueba la conexión.`);
  }
  const cuerpo = (await r.json().catch(() => null)) as {
    error?: { codigo?: string; mensaje?: string; message?: string };
    result?: { content?: { text?: string }[]; structuredContent?: unknown; isError?: boolean };
  } | null;
  if (r.status === 401) throw new ErrorCentral(cuerpo?.error?.codigo ?? 'clave_mala', `${cuerpo?.error?.mensaje ?? 'La clave no entra.'} Pide otra al superadmin y repite «mclips login».`);
  if (r.status === 429) throw new ErrorCentral('demasiadas_peticiones', cuerpo?.error?.mensaje ?? 'Demasiadas peticiones: espera un minuto.');
  if (!r.ok || !cuerpo) throw new ErrorCentral('error_central', `El central respondió con un error (${r.status}).`);
  if (cuerpo.error) throw new ErrorCentral('error_central', cuerpo.error.message ?? cuerpo.error.mensaje ?? 'Error del central.');
  const texto = cuerpo.result?.content?.map((c) => c.text ?? '').join('\n') ?? '';
  if (cuerpo.result?.isError) {
    const codigo = (cuerpo.result.structuredContent as { error?: { codigo?: string } } | undefined)?.error?.codigo ?? 'error_herramienta';
    throw new ErrorCentral(codigo, texto || 'La herramienta falló.');
  }
  return { texto, datos: cuerpo.result?.structuredContent ?? null };
}

/** `mclips login --central <url>`: la clave se pide sin eco; MCLIPS_CLAVE sirve para scripts (--clave sigue valiendo, con aviso; C7-4). */
export async function login(argv: string[], e: EntornoCentral): Promise<number> {
  let clave = e.env.MCLIPS_CLAVE?.trim();
  let central = e.env.MCLIPS_CENTRAL?.trim();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--clave') {
      clave = argv[++i]?.trim();
      // C7-4: como en el resto de mclips (cli.ts), --clave se acepta con aviso: queda en el historial y en `ps`.
      e.error('--clave está obsoleto: la clave queda en el historial. Usa la variable MCLIPS_CLAVE.\n');
    }
    else if (argv[i] === '--central') central = argv[++i]?.trim();
    else {
      e.error(`Opción desconocida para «mclips login»: ${argv[i].startsWith('mc_live_') ? '***' : argv[i]}\n`);
      return 2;
    }
  }
  if (!clave && central && e.leerClave) clave = (await e.leerClave('Clave mc_live_… (no se ve al escribirla): '))?.trim();
  try {
    if (!central) throw new ErrorCentral('falta_dato', 'Falta --central <url> (la dirección de tu central de Maestria Clips).', 2);
    if (!clave?.startsWith('mc_live_')) throw new ErrorCentral('falta_dato', 'Falta la clave mc_live_… (créala el superadmin en «Claude CLI y MCP»).', 2);
    const ruta = rutaLogin(e.env);
    if (!ruta) throw new ErrorCentral('sin_carpeta', 'No sé dónde guardar el login: falta HOME (USERPROFILE en Windows) o MCLIPS_CONFIG_DIR.', 2);
    const nuevo = { central: central.replace(/\/+$/, ''), clave };
    const r = await llamarHerramienta(nuevo, 'clientes', {}, e.fetch ?? (globalThis.fetch as Fetch));
    mkdirSync(path.dirname(ruta), { recursive: true, mode: 0o700 });
    writeFileSync(ruta, `${JSON.stringify(nuevo)}\n`, { mode: 0o600 });
    chmodSync(ruta, 0o600);
    e.salida(`Conectado a ${nuevo.central} con la clave ${tapada(clave)}.\n${r.texto ? `${r.texto}\n` : ''}Para volver a la app de este equipo: mclips logout\n`);
    return 0;
  } catch (err) {
    const x = err instanceof ErrorCentral ? err : new ErrorCentral('error_inesperado', 'Error inesperado en mclips.');
    e.error(`${x.message.split(clave ?? '\u0000').join('***')}\n`);
    return x.salida;
  }
}

interface EntradaTerminal extends NodeJS.EventEmitter {
  isTTY?: boolean;
  setRawMode(modo: boolean): unknown;
  setEncoding?(c: BufferEncoding): unknown;
  resume(): unknown;
  pause(): unknown;
}

/** Lee una línea de la terminal en modo crudo, sin escribir lo tecleado (tanda 2 §12). null sin terminal o con Ctrl-C/Ctrl-D. */
export function leerClaveSinEco(pregunta: string, entrada: EntradaTerminal, salida: { write(t: string): unknown }): Promise<string | null> {
  if (!entrada.isTTY) return Promise.resolve(null);
  salida.write(pregunta);
  entrada.setRawMode(true);
  entrada.setEncoding?.('utf8');
  entrada.resume();
  let texto = '';
  return new Promise((resolver) => {
    let acabado = false;
    const fin = (r: string | null) => {
      if (acabado) return;
      acabado = true;
      entrada.off('data', alLeer);
      entrada.off('end', alCerrar);
      // 'error' se deja escuchado: uno que llegue después no debe tumbar el proceso.
      entrada.setRawMode(false);
      entrada.pause();
      salida.write('\n');
      resolver(r);
    };
    const alLeer = (trozo: string | Buffer) => {
      for (const c of String(trozo)) {
        if (c === '\r' || c === '\n') return fin(texto);
        if (c === '\u0003' || c === '\u0004') return fin(null);
        if (c === '\u007f' || c === '\b') texto = texto.slice(0, -1);
        else texto += c;
      }
    };
    // La entrada se cierra o falla antes de Intro: como Ctrl-D, sin colgarse.
    const alCerrar = () => fin(null);
    entrada.on('data', alLeer);
    entrada.on('end', alCerrar);
    entrada.on('error', alCerrar);
  });
}

export function logout(e: EntornoCentral): number {
  const ruta = rutaLogin(e.env);
  if (ruta && existsSync(ruta)) rmSync(ruta);
  e.salida('Sin login de central: mclips vuelve a hablar con la app de este equipo.\n');
  return 0;
}

interface Comando {
  palabras: string[];
  herramienta: string;
  uso: string;
  opciones: Record<string, { campo: string; tipo?: 'entero' }>;
  /** --confirmar va sin valor: confirmar: true. */
  confirma?: boolean;
}

const CLIENTE = { '--cliente': { campo: 'cliente' } };
const COMANDOS: Comando[] = [
  { palabras: ['clientes'], herramienta: 'clientes', uso: 'mclips clientes', opciones: {} },
  { palabras: ['metricas'], herramienta: 'metricas', uso: 'mclips metricas --cliente <cliente> [--dias 7]', opciones: { ...CLIENTE, '--dias': { campo: 'dias', tipo: 'entero' } } },
  // U2: los version_id que ya conoce el central (publicaciones y encargos de versiones hechos), para «publicar --version».
  { palabras: ['versiones'], herramienta: 'versiones', uso: 'mclips versiones --cliente <cliente> [--dias 30]', opciones: { ...CLIENTE, '--dias': { campo: 'dias', tipo: 'entero' } } },
  // Hallazgo 12b: estado y resultado de un encargo (sin --id, los últimos) y lo que el central sabe de los brutos.
  { palabras: ['encargo'], herramienta: 'encargo', uso: 'mclips encargo --cliente <cliente> [--id <encargo>]', opciones: { ...CLIENTE, '--id': { campo: 'id' } } },
  { palabras: ['brutos'], herramienta: 'brutos', uso: 'mclips brutos --cliente <cliente> [--dias 30]', opciones: { ...CLIENTE, '--dias': { campo: 'dias', tipo: 'entero' } } },
  { palabras: ['clippers'], herramienta: 'clippers', uso: 'mclips clippers --cliente <cliente>', opciones: CLIENTE },
  { palabras: ['cuentas'], herramienta: 'cuentas', uso: 'mclips cuentas --cliente <cliente>', opciones: CLIENTE },
  { palabras: ['logs'], herramienta: 'logs', uso: 'mclips logs --cliente <cliente>', opciones: CLIENTE },
  {
    palabras: ['versiones', 'crear'],
    herramienta: 'crear_versiones',
    // Hallazgo 12a: con --estilo, la app edita el clip con ese estilo validado y saca las versiones del clip editado; el motor
    // hace 5 y --cuantas (1–5) dice con cuántas se queda.
    uso: 'mclips versiones crear --cliente <cliente> --bruto <archivo|id> [--estilo <estilo>] [--palabra <palabra>] [--cuantas 1-5] [--confirmar]',
    opciones: { ...CLIENTE, '--bruto': { campo: 'bruto' }, '--estilo': { campo: 'estilo' }, '--palabra': { campo: 'palabra' }, '--cuantas': { campo: 'cuantas', tipo: 'entero' } },
    confirma: true,
  },
  {
    palabras: ['publicar'],
    herramienta: 'publicar',
    uso: 'mclips publicar --cliente <cliente> --cuenta <id> --version <id> [--tipo trial|feed] [--descripcion <texto>] [--confirmar]',
    opciones: { ...CLIENTE, '--cuenta': { campo: 'cuenta' }, '--version': { campo: 'version' }, '--tipo': { campo: 'tipo' }, '--descripcion': { campo: 'descripcion' } },
    confirma: true,
  },
];

export function ayudaCentral(login: LoginCentral): string {
  return [
    `mclips · conectado al central ${login.central} con la clave ${tapada(login.clave)}`,
    '',
    ...COMANDOS.map((c) => `  ${c.uso}`),
    '',
    'Sin --confirmar, publicar y crear versiones solo enseñan la vista previa. Con --confirmar se piden como encargo.',
    'Opciones: --json · mclips logout (volver a la app de este equipo)',
    '',
  ].join('\n');
}

/** Un comando con login de central. */
export async function ejecutarCentral(argv: string[], loginGuardado: LoginCentral, e: EntornoCentral): Promise<number> {
  const json = argv.includes('--json');
  const resto = argv.filter((t) => t !== '--json');
  if (!resto.length || ['ayuda', '--ayuda', '-h', '--help'].includes(resto[0])) {
    e.salida(ayudaCentral(loginGuardado));
    return 0;
  }
  const tapar = (t: string) => t.split(loginGuardado.clave).join('***');
  const c = COMANDOS.filter((x) => x.palabras.every((p, i) => resto[i] === p)).sort((a, b) => b.palabras.length - a.palabras.length)[0];
  if (!c) {
    e.error(tapar(`Con login de central, mclips no tiene «${resto.join(' ')}». Lo de este equipo, tras «mclips logout».\n\n${ayudaCentral(loginGuardado)}`));
    return 2;
  }
  const args: Record<string, unknown> = {};
  const tokens = resto.slice(c.palabras.length);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--confirmar' && c.confirma) {
      args.confirmar = true;
      continue;
    }
    const o = c.opciones[t];
    const v = tokens[i + 1];
    if (!o || v === undefined || v.startsWith('--')) {
      e.error(tapar(`${o ? `Falta el valor de ${t}` : `Opción desconocida: ${t}`}. Uso: ${c.uso}\n`));
      return 2;
    }
    if (o.tipo === 'entero') {
      const n = Number(v);
      if (!Number.isInteger(n)) {
        e.error(`${t} va con un número entero. Uso: ${c.uso}\n`);
        return 2;
      }
      args[o.campo] = n;
    } else args[o.campo] = v;
    i++;
  }
  try {
    const r = await llamarHerramienta(loginGuardado, c.herramienta, args, e.fetch ?? (globalThis.fetch as Fetch));
    e.salida(json ? `${JSON.stringify(r.datos, null, 2)}\n` : `${r.texto}\n`);
    return 0;
  } catch (err) {
    const x = err instanceof ErrorCentral ? err : new ErrorCentral('error_inesperado', 'Error inesperado en mclips.');
    e.error(tapar(json ? `${JSON.stringify({ error: { codigo: x.codigo, mensaje: x.message } }, null, 2)}\n` : `${x.message}\n`));
    return x.salida;
  }
}
