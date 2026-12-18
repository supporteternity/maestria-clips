// F6 · `mclips login --central <url>` (clave sin eco o MCLIPS_CLAVE) (--clave sigue valiendo, con aviso; C7-4) y las acciones contra el MCP remoto del central (V2-FR-053).
// Con un fetch falso. Sin login guardado, mclips sigue hablando con la app local (v1) igual que antes.
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PassThrough } from 'node:stream';
import { ejecutarCli } from '../src/cli.ts';
import { leerClaveSinEco } from '../src/central.ts';

const CLAVE = 'mc_live_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789wXyZ';
const CENTRAL = 'http://127.0.0.1:54321';

interface Llamada {
  url: string;
  cabeceras: Record<string, string>;
  cuerpo: { method: string; params?: { name?: string; arguments?: Record<string, unknown> } } | null;
}

let carpeta: string;
beforeEach(() => {
  carpeta = mkdtempSync(path.join(tmpdir(), 'mclips-central-'));
});
afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

type Responder = (l: Llamada) => { estado?: number; cuerpo: unknown };

const resultado = (text: string, structuredContent: unknown, isError = false) => ({
  cuerpo: { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text }], structuredContent, ...(isError ? { isError: true } : {}) } },
});

async function correr(argv: string[], responder: Responder = () => resultado('ok', {}), env: Record<string, string> = {}, leerClave?: (pregunta: string) => Promise<string | null>) {
  const llamadas: Llamada[] = [];
  const f = async (url: string, init?: RequestInit) => {
    const cabeceras: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (cabeceras[k] = v));
    const l: Llamada = { url, cabeceras, cuerpo: init?.body ? JSON.parse(String(init.body)) : null };
    llamadas.push(l);
    const r = responder(l);
    return new Response(JSON.stringify(r.cuerpo), { status: r.estado ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  let salida = '';
  let errores = '';
  const codigo = await ejecutarCli(argv, { env: { MCLIPS_CONFIG_DIR: carpeta, ...env }, fetch: f, salida: (t) => (salida += t), error: (t) => (errores += t), leerClave });
  return { codigo, salida, errores, llamadas };
}

const archivo = () => path.join(carpeta, 'central.json');

describe('mclips login --clave', () => {
  it('comprueba la clave contra /functions/v1/mcp, la guarda solo para ti (600) y no la imprime', async () => {
    const r = await correr(['login', '--clave', CLAVE, '--central', CENTRAL], () =>
      resultado('Hugo · Digital Guidance', { clientes: [{ id: 'J', nombre: 'Hugo · Digital Guidance', rol: 'director' }] }),
    );
    expect(r.codigo).toBe(0);
    expect(r.llamadas[0].url).toBe(`${CENTRAL}/functions/v1/mcp`);
    expect(r.llamadas[0].cabeceras.authorization).toBe(`Bearer ${CLAVE}`);
    expect(r.llamadas[0].cabeceras['x-mclips-quien']).toBe('claude_cli');
    expect(r.llamadas[0].cuerpo).toMatchObject({ method: 'tools/call', params: { name: 'clientes' } });
    expect(JSON.parse(readFileSync(archivo(), 'utf8'))).toEqual({ central: CENTRAL, clave: CLAVE });
    expect(statSync(archivo()).mode & 0o777).toBe(0o600);
    expect(r.salida + r.errores).not.toContain(CLAVE);
    expect(r.salida).toContain('mc_live_••••wXyZ');
    expect(r.salida).toContain('Hugo · Digital Guidance');
  });

  it('una clave que el central no deja entrar (401): no guarda nada', async () => {
    const r = await correr(['login', '--clave', CLAVE, '--central', CENTRAL], () => ({ estado: 401, cuerpo: { error: { codigo: 'clave_revocada', mensaje: 'Esta clave está revocada.' } } }));
    expect(r.codigo).toBe(1);
    expect(r.errores).toContain('revocada');
    expect(existsSync(archivo())).toBe(false);
  });

  it('sin mc_live_, o un central por http que no es este equipo: no llama a nadie', async () => {
    expect((await correr(['login', '--clave', 'mclips_vieja', '--central', CENTRAL])).llamadas).toHaveLength(0);
    const r = await correr(['login', '--clave', CLAVE, '--central', 'http://ejemplo.com']);
    expect(r.codigo).toBe(2);
    expect(r.errores).toContain('https');
    expect(r.llamadas).toHaveLength(0);
  });

  it('la clave también puede venir de MCLIPS_CLAVE (así no queda en el historial)', async () => {
    const r = await correr(['login', '--central', CENTRAL], () => resultado('', { clientes: [] }), { MCLIPS_CLAVE: CLAVE });
    expect(r.codigo).toBe(0);
    expect(JSON.parse(readFileSync(archivo(), 'utf8')).clave).toBe(CLAVE);
    expect(r.errores).not.toContain('obsoleto');
  });

  it('C7-4: con --clave entra igual, pero avisa por stderr de que queda en el historial (sin repetir la clave)', async () => {
    const r = await correr(['login', '--clave', CLAVE, '--central', CENTRAL], () => resultado('', { clientes: [] }));
    expect(r.codigo).toBe(0);
    expect(r.errores).toContain('--clave está obsoleto: la clave queda en el historial. Usa la variable MCLIPS_CLAVE.');
    expect(r.errores).not.toContain(CLAVE);
  });

  it('tanda 2 §12: sin MCLIPS_CLAVE ni --clave, la pide por la terminal y no la repite', async () => {
    const preguntas: string[] = [];
    const r = await correr(['login', '--central', CENTRAL], () => resultado('', { clientes: [] }), {}, async (p) => (preguntas.push(p), `${CLAVE}\n`));
    expect(r.codigo).toBe(0);
    expect(preguntas).toHaveLength(1);
    expect(JSON.parse(readFileSync(archivo(), 'utf8')).clave).toBe(CLAVE);
    expect(r.salida + r.errores).not.toContain(CLAVE);
  });

  it('tanda 2 §12: con MCLIPS_CLAVE no pregunta', async () => {
    let preguntado = false;
    await correr(['login', '--central', CENTRAL], () => resultado('', { clientes: [] }), { MCLIPS_CLAVE: CLAVE }, async () => ((preguntado = true), null));
    expect(preguntado).toBe(false);
  });

  it('tanda 2 §12: leerClaveSinEco lee en modo crudo sin escribir lo tecleado, con borrar, y deja la terminal como estaba', async () => {
    const entrada = Object.assign(new PassThrough(), { isTTY: true, modos: [] as boolean[], setRawMode(m: boolean) { this.modos.push(m); return this; } });
    let escrito = '';
    const p = leerClaveSinEco('Clave: ', entrada, { write: (t: string) => ((escrito += t), true) });
    entrada.write('mc_live_x');
    entrada.write('Y\u007fZ\r');
    expect(await p).toBe('mc_live_xZ');
    expect(escrito).toBe('Clave: \n');
    expect(entrada.modos).toEqual([true, false]);
  });

  it('tanda 2 §12: si la entrada se cierra o falla antes de Intro, no se cuelga (null, como Ctrl-D) y deja la terminal como estaba', async () => {
    for (const cerrar of [(e: PassThrough) => e.end(), (e: PassThrough) => e.destroy(new Error('EIO'))]) {
      const entrada = Object.assign(new PassThrough(), { isTTY: true, modos: [] as boolean[], setRawMode(m: boolean) { this.modos.push(m); return this; } });
      const p = leerClaveSinEco('Clave: ', entrada, { write: () => true });
      entrada.write('mc_live_a');
      cerrar(entrada);
      expect(await p).toBeNull();
      expect(entrada.modos).toEqual([true, false]);
      expect(entrada.listenerCount('data') + entrada.listenerCount('end')).toBe(0);
    }
  });

  it('tanda 2 §12: sin terminal (tubería) no pregunta', async () => {
    const entrada = Object.assign(new PassThrough(), { isTTY: false, setRawMode() { return this; } });
    expect(await leerClaveSinEco('Clave: ', entrada, { write: () => true })).toBeNull();
  });
});

describe('con login de central', () => {
  beforeEach(async () => {
    await correr(['login', '--clave', CLAVE, '--central', CENTRAL], () => resultado('', { clientes: [] }));
  });

  it('mclips metricas --cliente hugo --dias 7 → herramienta metricas del MCP remoto', async () => {
    const r = await correr(['metricas', '--cliente', 'hugo', '--dias', '7'], () => resultado('Hugo · últimos 7 días: 2 publicaciones, 2000 vistas', { vistas: 2000 }));
    expect(r.codigo).toBe(0);
    expect(r.llamadas[0].cuerpo).toMatchObject({ method: 'tools/call', params: { name: 'metricas', arguments: { cliente: 'hugo', dias: 7 } } });
    expect(r.salida).toContain('2000 vistas');
  });

  it('--json saca structuredContent', async () => {
    const r = await correr(['metricas', '--cliente', 'hugo', '--json'], () => resultado('x', { vistas: 5 }));
    expect(JSON.parse(r.salida)).toEqual({ vistas: 5 });
  });

  it('publicar: sin --confirmar es vista previa; con --confirmar manda confirmar: true', async () => {
    const r1 = await correr(['publicar', '--cliente', 'hugo', '--cuenta', 'C1', '--version', 'V1']);
    expect(r1.llamadas[0].cuerpo!.params!.arguments).toEqual({ cliente: 'hugo', cuenta: 'C1', version: 'V1' });
    const r2 = await correr(['publicar', '--cliente', 'hugo', '--cuenta', 'C1', '--version', 'V1', '--tipo', 'feed', '--confirmar']);
    expect(r2.llamadas[0].cuerpo!.params!.arguments).toEqual({ cliente: 'hugo', cuenta: 'C1', version: 'V1', tipo: 'feed', confirmar: true });
  });

  it('versiones crear --bruto --estilo → crear_versiones', async () => {
    const r = await correr(['versiones', 'crear', '--cliente', 'hugo', '--bruto', 'video.mp4', '--estilo', 'viral2']);
    expect(r.llamadas[0].cuerpo!.params).toEqual({ name: 'crear_versiones', arguments: { cliente: 'hugo', bruto: 'video.mp4', estilo: 'viral2' } });
  });

  it('U2 · versiones --cliente --dias → herramienta versiones (para elegir el version_id de publicar); «versiones crear» sigue igual', async () => {
    const r = await correr(['versiones', '--cliente', 'hugo', '--dias', '30'], () => resultado('VER-1 · trial · publicada', { publicaciones: [{ version_id: 'VER-1' }] }));
    expect(r.codigo).toBe(0);
    expect(r.llamadas[0].cuerpo!.params).toEqual({ name: 'versiones', arguments: { cliente: 'hugo', dias: 30 } });
    expect(r.salida).toContain('VER-1');
    const c = await correr(['versiones', 'crear', '--cliente', 'hugo', '--bruto', 'v.mp4']);
    expect(c.llamadas[0].cuerpo!.params!.name).toBe('crear_versiones');
    expect((await correr(['ayuda'])).salida).toContain('mclips versiones --cliente <cliente>');
  });

  it('hallazgo 12a · versiones crear --estilo --palabra --cuantas → crear_versiones con los tres; la ayuda dice 1–5', async () => {
    const r = await correr(['versiones', 'crear', '--cliente', 'hugo', '--bruto', 'v.mp4', '--estilo', 'Salvaje', '--palabra', 'GUIA', '--cuantas', '2']);
    expect(r.llamadas[0].cuerpo!.params).toEqual({ name: 'crear_versiones', arguments: { cliente: 'hugo', bruto: 'v.mp4', estilo: 'Salvaje', palabra: 'GUIA', cuantas: 2 } });
    expect((await correr(['ayuda'])).salida).toContain('[--cuantas 1-5]');
  });

  it('hallazgo 12b · encargo --cliente [--id] → herramienta encargo; brutos --cliente [--dias] → herramienta brutos', async () => {
    const e = await correr(['encargo', '--cliente', 'hugo', '--id', 'E1'], () => resultado('Encargo E1 (crear_versiones): hecho. Versiones: V1, V2.', { encargo: { id: 'E1' } }));
    expect(e.llamadas[0].cuerpo!.params).toEqual({ name: 'encargo', arguments: { cliente: 'hugo', id: 'E1' } });
    expect(e.salida).toContain('V1, V2');
    const b = await correr(['brutos', '--cliente', 'hugo', '--dias', '30']);
    expect(b.llamadas[0].cuerpo!.params).toEqual({ name: 'brutos', arguments: { cliente: 'hugo', dias: 30 } });
    const ayuda = (await correr(['ayuda'])).salida;
    expect(ayuda).toContain('mclips encargo --cliente <cliente> [--id <encargo>]');
    expect(ayuda).toContain('mclips brutos --cliente <cliente>');
  });

  it('sin permiso: sale con 1 y lo dice por stderr', async () => {
    const r = await correr(['publicar', '--cliente', 'hugo', '--cuenta', 'C1', '--version', 'V1', '--confirmar'], () =>
      resultado('No tienes permiso para publicar con esta clave.', { error: { codigo: 'sin_permiso' } }, true),
    );
    expect(r.codigo).toBe(1);
    expect(r.errores).toContain('No tienes permiso');
  });

  it('un comando que el central no tiene: lo dice y no llama', async () => {
    const r = await correr(['clips']);
    expect(r.codigo).toBe(2);
    expect(r.errores).toContain('mclips logout');
    expect(r.llamadas).toHaveLength(0);
  });

  it('mclips logout borra el login y mclips vuelve a la app local', async () => {
    expect((await correr(['logout'])).codigo).toBe(0);
    expect(existsSync(archivo())).toBe(false);
    const r = await correr(['metricas', 'PUB1'], () => ({ cuerpo: { vistas: 1 } }), { MCLIPS_CLAVE: 'mclips_local_0123456789abcdef', MCLIPS_URL: 'http://127.0.0.1:4317' });
    expect(r.llamadas[0].url).toContain('http://127.0.0.1:4317/api/metricas');
  });
});

describe('sin login de central (modo local, v1)', () => {
  it('mclips metricas <publicacion> sigue yendo a la app local', async () => {
    const r = await correr(['metricas', 'PUB1'], () => ({ cuerpo: { vistas: 1 } }), { MCLIPS_CLAVE: 'mclips_local_0123456789abcdef', MCLIPS_URL: 'http://127.0.0.1:4317' });
    expect(r.codigo).toBe(0);
    expect(r.llamadas[0].url).toContain('http://127.0.0.1:4317/api/metricas');
  });
});

describe('F10 · Windows: dónde se guarda el login', () => {
  it('sin HOME (Windows) usa USERPROFILE; HOME y MCLIPS_CONFIG_DIR siguen mandando', async () => {
    const { rutaLogin } = await import('../src/central.ts');
    expect(rutaLogin({ USERPROFILE: 'C:\\Users\\ana' })).toBe(path.join('C:\\Users\\ana', '.mclips', 'central.json'));
    expect(rutaLogin({ HOME: '/Users/ana', USERPROFILE: 'C:\\Users\\ana' })).toBe(path.join('/Users/ana', '.mclips', 'central.json'));
    expect(rutaLogin({ MCLIPS_CONFIG_DIR: '/cfg', USERPROFILE: 'C:\\Users\\ana' })).toBe(path.join('/cfg', 'central.json'));
    expect(rutaLogin({})).toBeNull();
  });
});
