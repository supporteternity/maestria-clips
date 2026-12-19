// Revisión de la tanda 3 (JF1, JF2, JF6): «mclips jugo <clip>» enseña la vista previa con el gasto (hasta 2N si hay que
// reintentar) y cómo confirmar; con el token lo lanza. Las instrucciones del MCP nombran sacar_jugo. Todo contra la API falsa.
import { describe, expect, it } from 'vitest';
import { crearApi } from '../src/api.ts';
import { ejecutarCli } from '../src/cli.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { crearServidorMcp } from '../src/servidor-mcp.ts';
import { apiFalsa, CLAVE_PRUEBA, ENTORNO } from './api-falsa.ts';

async function correr(argv: string[], responder?: Parameters<typeof apiFalsa>[0]) {
  const f = apiFalsa(responder);
  let salida = '';
  let errores = '';
  const codigo = await ejecutarCli(argv, { env: ENTORNO, fetch: f.fetch, salida: (t) => (salida += t), error: (t) => (errores += t) });
  return { codigo, salida, errores, llamadas: f.llamadas };
}

/** La vista previa del jugo como la da el servidor del contrato (§1). */
const VISTA = {
  partes: ['textos', 'guiones', 'carrusel'],
  redes: ['instagram'],
  gasto: { llamadas_claude: 3, llamadas_claude_max: 6, creditos: 0, codex: 'Los slides se generan después con Codex.', codex_codigo: 'slides_despues' },
  aviso: 'La transcripción pasa de 12000 caracteres: se usa el principio.',
  aviso_codigo: 'transcripcion_recortada',
  que_pasara: 'Saca textos, guiones y carrusel de este contenido: 3 llamadas a tu Claude (hasta 6 si hay que reintentar).',
  que_pasara_en: 'Gets texts, scripts and a carousel from this content: 3 calls to your Claude (up to 6 if a retry is needed).',
  token_confirmacion: 'tok-jugo',
  caduca_en: '2026-12-18T20:10:00Z',
};

describe('mclips jugo (JF1, JF2)', () => {
  it('sin token enseña la VISTA PREVIA, el gasto con el máximo, el aviso y cómo confirmar', async () => {
    const r = await correr(['jugo', 'C1'], () => ({ cuerpo: VISTA }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/jugo', cuerpo: { clip_id: 'C1' } });
    expect(r.salida).toContain('VISTA PREVIA');
    expect(r.salida).toContain('3 llamadas a tu Claude (hasta 6 si hay que reintentar)');
    expect(r.salida).toContain('Gasto: 3 llamadas a Claude');
    expect(r.salida).toContain('La transcripción pasa de 12000 caracteres');
    expect(r.salida).toContain('mclips jugo C1 --confirmar tok-jugo');
  });

  it('«(hasta 2N…)» sale una sola vez: en «Qué pasará», no repetido en «Gasto» (J4)', async () => {
    const r = await correr(['jugo', 'C1'], () => ({ cuerpo: VISTA }));
    expect(r.salida.match(/\(hasta/g)).toHaveLength(1);
  });

  it('«--confirmar <token>» lo lanza con el mismo clip', async () => {
    const r = await correr(['jugo', 'C1', '--confirmar', 'tok-jugo'], () => ({ status: 202, cuerpo: { jugo_id: 'J1', trabajo_id: 'T1' } }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/jugo', cuerpo: { clip_id: 'C1', confirmar: true, token_confirmacion: 'tok-jugo' } });
    expect(r.salida).toContain('J1');
  });
});

describe('MCP (JF6)', () => {
  it('las instrucciones nombran sacar_jugo entre lo que gasta', async () => {
    const f = apiFalsa();
    const servidor = crearServidorMcp(crearApi({ base: 'http://127.0.0.1:4317', clave: CLAVE_PRUEBA, quien: 'claude_mcp', fetch: f.fetch }));
    const [x, y] = InMemoryTransport.createLinkedPair();
    const cliente = new Client({ name: 'prueba', version: '0.0.0' });
    await Promise.all([servidor.connect(x), cliente.connect(y)]);
    expect(cliente.getInstructions()).toMatch(/sacar_jugo/);
    await cliente.close();
  });
});
