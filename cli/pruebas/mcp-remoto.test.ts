// F6 · «Terminada cuando»: desde Claude Code contra el central LOCAL. Habla con la función `mcp` servida
// (supabase functions serve) por HTTP con el cliente MCP oficial (@modelcontextprotocol/sdk, el transporte HTTP que usa
// «claude mcp add --transport http …») y con `mclips login --clave` + `mclips metricas --cliente hugo --dias 7`.
// Se salta sin MCLIPS_MCP_REMOTO_URL. Se ejecuta con cli/pruebas/mcp-remoto.sh (candado, db reset, serve y parada).
// Solo contra 127.0.0.1: nunca un Supabase real.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ejecutarCli } from '../src/cli.ts';

// sin-red.ts tapa el fetch global en cada prueba: esta, a propósito, habla con el local. Se guarda antes.
const fetchReal = globalThis.fetch;
const API = process.env.MCLIPS_MCP_REMOTO_URL;
const CENTRAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../central');
const NAVARRO = '00000000-0000-4000-a000-000000000003';
const MATEO = '00000000-0000-4000-a000-000000000005';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const PUB_MATEO = '01JPUBHUGOMATEO000000000';
const marca = `f6-${Date.now()}`;
const METRICA = `01JMETF6${String(Date.now()).slice(-18)}`;

let anon = '';
let servicio = '';
let carpeta = '';

async function pedir(ruta: string, init: RequestInit & { clave?: string } = {}) {
  const { clave, ...resto } = init;
  const r = await fetchReal(`${API}${ruta}`, {
    ...resto,
    headers: { apikey: clave ?? servicio, Authorization: `Bearer ${clave ?? servicio}`, 'Content-Type': 'application/json', ...(resto.headers ?? {}) },
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`${ruta}: ${r.status} ${texto}`);
  return texto ? JSON.parse(texto) : null;
}

async function jwtDe(email: string): Promise<string> {
  const r = await fetchReal(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: anon, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'prueba-1234' }),
  });
  return ((await r.json()) as { access_token: string }).access_token;
}

async function crearClave(nombre: string, permisos: string[], persona = NAVARRO): Promise<string> {
  const jwt = await jwtDe('fernando@prueba.local');
  const r = await fetchReal(`${API}/rest/v1/rpc/crear_clave_mcp`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ persona, nombre: `${marca} ${nombre}`, permisos, dias: 30 }),
  });
  if (!r.ok) throw new Error(`crear_clave_mcp: ${r.status} ${await r.text()}`);
  return (await r.json()) as string;
}

async function conectar(clave: string): Promise<Client> {
  const cliente = new Client({ name: 'prueba-claude-code', version: '1.0.0' });
  const transporte = new StreamableHTTPClientTransport(new URL(`${API}/functions/v1/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${clave}` } },
    fetch: fetchReal,
  });
  await cliente.connect(transporte);
  return cliente;
}

const actividadDe = (nombre: string) =>
  pedir(`/rest/v1/actividad?clave_nombre=eq.${encodeURIComponent(`${marca} ${nombre}`)}&select=quien,tipo,resultado,cliente_id,persona_id,rol&order=creado_en`) as Promise<
    { quien: string; tipo: string; resultado: string; cliente_id: string | null; persona_id: string; rol: string | null }[]
  >;
const encargosDe = (nombre: string) =>
  pedir(`/rest/v1/encargo?datos->>clave=eq.${encodeURIComponent(`${marca} ${nombre}`)}&select=estado,ejecuta,pedido_por,tipo,datos`) as Promise<{ estado: string; ejecuta: string; pedido_por: string; tipo: string }[]>;

const texto = (r: unknown) => ((r as { content: { text: string }[] }).content ?? []).map((c) => c.text).join('\n');

describe.skipIf(!API)('MCP remoto contra el central local (función mcp servida)', () => {
  let soloLectura = '';
  let revocada = '';

  beforeAll(async () => {
    if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(API ?? '')) throw new Error(`Solo contra el local, no contra ${API}`);
    const salida = execFileSync('supabase', ['status', '-o', 'env', '--workdir', CENTRAL], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    anon = /^ANON_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1] ?? '';
    servicio = /^SERVICE_ROLE_KEY="?([^"\n]+)"?$/m.exec(salida)?.[1] ?? '';
    carpeta = mkdtempSync(path.join(tmpdir(), 'mclips-f6-'));
    await pedir('/rest/v1/metrica', { method: 'POST', body: JSON.stringify({ id: METRICA, publicacion_id: PUB_MATEO, leida_en: new Date().toISOString(), vistas: 1234, likes: 56 }) });
    soloLectura = await crearClave('solo lectura', ['leer_metricas']);
    revocada = await crearClave('revocada', ['leer_metricas']);
    const [fila] = (await pedir(`/rest/v1/clave_mcp?nombre=eq.${encodeURIComponent(`${marca} revocada`)}&select=id`)) as { id: string }[];
    const jwt = await jwtDe('fernando@prueba.local');
    const r = await fetchReal(`${API}/rest/v1/rpc/revocar_clave_mcp`, {
      method: 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: fila.id }),
    });
    expect(r.ok).toBe(true);
  }, 60_000);

  afterAll(async () => {
    if (!servicio) return;
    await pedir(`/rest/v1/encargo?datos->>clave=like.${encodeURIComponent(`${marca}*`)}`, { method: 'DELETE' });
    await pedir(`/rest/v1/actividad?clave_nombre=like.${encodeURIComponent(`${marca}*`)}`, { method: 'DELETE' });
    await pedir(`/rest/v1/clave_mcp?nombre=like.${encodeURIComponent(`${marca}*`)}`, { method: 'DELETE' });
    await pedir(`/rest/v1/metrica?id=eq.${METRICA}`, { method: 'DELETE' });
    if (carpeta) rmSync(carpeta, { recursive: true, force: true });
  });

  it('la clave de solo lectura de navarro ve las métricas de Hugo por MCP; publicar dice «sin permiso»', async () => {
    const c = await conectar(soloLectura);
    const nombres = (await c.listTools()).tools.map((t) => t.name);
    expect(nombres).toEqual(expect.arrayContaining(['metricas', 'publicar', 'clippers', 'cuentas', 'crear_versiones', 'logs']));

    const m = await c.callTool({ name: 'metricas', arguments: { cliente: 'hugo', dias: 7 } });
    expect(m.isError).toBeFalsy();
    expect(m.structuredContent).toMatchObject({ cliente_id: '01JCJ0HN000000000000000000', publicaciones: 2, vistas: 1234, likes: 56 });
    expect(texto(m)).toContain('1234 vistas');

    const p = await c.callTool({ name: 'publicar', arguments: { cliente: 'hugo', cuenta: CUENTA_MATEO, version: 'V1', confirmar: true } });
    expect(p.isError).toBe(true);
    expect(texto(p)).toContain('No tienes permiso');
    expect(await encargosDe('solo lectura')).toEqual([]);
    await c.close();

    const log = await actividadDe('solo lectura');
    expect(log).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ quien: 'claude_mcp', tipo: 'mcp.metricas', resultado: 'ok', rol: 'director', persona_id: NAVARRO, cliente_id: '01JCJ0HN000000000000000000' }),
        expect.objectContaining({ quien: 'claude_mcp', tipo: 'mcp.publicar', resultado: 'sin_permiso' }),
      ]),
    );
  });

  it('la clave revocada no entra (401) y el intento queda en Logs', async () => {
    await expect(conectar(revocada)).rejects.toThrow();
    const r = await fetchReal(`${API}/functions/v1/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${revocada}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(r.status).toBe(401);
    expect((await actividadDe('revocada')).map((a) => a.resultado)).toContain('revocada');
  });

  it('publicar con permiso: sin confirmar es vista previa; con confirmar: true, encargo pendiente para mateo', async () => {
    const clave = await crearClave('publica', ['leer_metricas', 'publicar']);
    const c = await conectar(clave);
    const previa = await c.callTool({ name: 'publicar', arguments: { cliente: 'hugo', cuenta: CUENTA_MATEO, version: 'V1' } });
    expect(previa.structuredContent).toMatchObject({ vista_previa: true });
    expect(await encargosDe('publica')).toEqual([]);
    const hecho = await c.callTool({ name: 'publicar', arguments: { cliente: 'hugo', cuenta: CUENTA_MATEO, version: 'V1', confirmar: true } });
    expect(hecho.structuredContent).toMatchObject({ estado: 'pendiente' });
    expect(await encargosDe('publica')).toEqual([expect.objectContaining({ estado: 'pendiente', tipo: 'publicar', ejecuta: MATEO, pedido_por: NAVARRO })]);
    await c.close();
  });

  it('mateo (clipper en prueba en la semilla) con clave de publicar: «Sin permiso: en prueba, envíalo a revisión», sin encargo', async () => {
    const clave = await crearClave('mateo publica', ['publicar'], MATEO);
    const c = await conectar(clave);
    const r = await c.callTool({ name: 'publicar', arguments: { cliente: 'hugo', cuenta: CUENTA_MATEO, version: 'V1', confirmar: true } });
    expect(r.isError).toBe(true);
    expect(texto(r)).toMatch(/^Sin permiso: en prueba, envíalo a revisión/);
    expect(await encargosDe('mateo publica')).toEqual([]);
    await c.close();
  });

  it('mclips login --clave + mclips metricas --cliente hugo --dias 7 contra el local (en Logs como claude_cli)', async () => {
    let salida = '';
    let errores = '';
    const e = { env: { MCLIPS_CONFIG_DIR: carpeta }, fetch: fetchReal, salida: (t: string) => (salida += t), error: (t: string) => (errores += t) };
    expect(await ejecutarCli(['login', '--clave', soloLectura, '--central', API!], e)).toBe(0);
    expect(salida).toContain('Hugo · Digital Guidance');
    salida = '';
    expect(await ejecutarCli(['metricas', '--cliente', 'hugo', '--dias', '7'], e)).toBe(0);
    expect(errores).toBe('');
    expect(salida).toContain('2 publicaciones, 1234 vistas');
    expect(await ejecutarCli(['publicar', '--cliente', 'hugo', '--cuenta', CUENTA_MATEO, '--version', 'V1', '--confirmar'], e)).toBe(1);
    expect(errores).toContain('No tienes permiso');
    expect((await actividadDe('solo lectura')).filter((a) => a.quien === 'claude_cli').map((a) => a.tipo)).toEqual(
      expect.arrayContaining(['mcp.clientes', 'mcp.metricas', 'mcp.publicar']),
    );
  });

  it('61 llamadas en un minuto: la 61 da 429', async () => {
    const clave = await crearClave('rapida', ['leer_metricas']);
    const estados: number[] = [];
    for (let i = 0; i < 61; i++) {
      const r = await fetchReal(`${API}/functions/v1/mcp`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${clave}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: i, method: 'ping' }),
      });
      await r.text();
      estados.push(r.status);
    }
    expect(estados.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(estados[60]).toBe(429);
  }, 60_000);
});
