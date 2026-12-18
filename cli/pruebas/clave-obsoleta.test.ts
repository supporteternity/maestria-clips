// --clave está obsoleto (13-dic): la clave queda en el historial del shell y en `ps`.
// Se sigue aceptando esta versión, pero avisa por stderr (sin repetir la clave) y ya no se sugiere en ningún texto.
import { describe, expect, it } from 'vitest';
import { ejecutarCli, ayuda } from '../src/cli.ts';
import { crearApi, ErrorMclips } from '../src/api.ts';
import { apiFalsa, CLAVE_PRUEBA, ENTORNO } from './api-falsa.ts';

const AVISO = '--clave está obsoleto: la clave queda en el historial. Usa la variable MCLIPS_CLAVE.';
const SIN_CLAVE_EN_ENV = { MCLIPS_URL: ENTORNO.MCLIPS_URL };

async function correr(argv: string[], env: Record<string, string> = SIN_CLAVE_EN_ENV) {
  const f = apiFalsa(() => ({ cuerpo: { nombre: 'Marca' } }));
  let salida = '';
  let errores = '';
  const codigo = await ejecutarCli(argv, { env, fetch: f.fetch, salida: (t) => (salida += t), error: (t) => (errores += t) });
  return { codigo, salida, errores, llamadas: f.llamadas };
}

describe('mclips · --clave obsoleto', () => {
  it('--clave <clave> sigue funcionando, pero avisa por stderr sin repetir la clave', async () => {
    const r = await correr(['marca', 'ver', '--clave', CLAVE_PRUEBA]);
    expect(r.codigo).toBe(0);
    expect(r.llamadas[0].cabeceras.authorization).toBe(`Bearer ${CLAVE_PRUEBA}`);
    expect(r.errores).toContain(AVISO);
    expect(r.errores).not.toContain(CLAVE_PRUEBA);
    expect(r.salida).not.toContain('obsoleto');
  });

  it('con --json la salida sigue siendo JSON limpio: el aviso va solo a stderr', async () => {
    const r = await correr(['--json', '--clave', CLAVE_PRUEBA, 'marca', 'ver']);
    expect(r.codigo).toBe(0);
    expect(JSON.parse(r.salida)).toEqual({ nombre: 'Marca' });
    expect(r.errores).toContain(AVISO);
    expect(r.errores).not.toContain(CLAVE_PRUEBA);
  });

  it('--clave=<clave> (forma que mclips no lee) también avisa, sin repetir la clave', async () => {
    const r = await correr(['marca', 'ver', `--clave=${CLAVE_PRUEBA}`]);
    expect(r.codigo).not.toBe(0);
    expect(r.errores).toContain(AVISO);
    expect(r.errores).not.toContain(CLAVE_PRUEBA);
    expect(r.llamadas).toHaveLength(0);
  });

  it('con MCLIPS_CLAVE no hay aviso', async () => {
    const r = await correr(['marca', 'ver'], ENTORNO);
    expect(r.codigo).toBe(0);
    expect(r.errores).toBe('');
  });

  it('la ayuda ya no ofrece --clave y sí MCLIPS_CLAVE', () => {
    expect(ayuda()).not.toContain('--clave');
    expect(ayuda()).toContain('MCLIPS_CLAVE');
  });

  it('el error de «falta la clave» sugiere solo MCLIPS_CLAVE', () => {
    let e: unknown;
    try {
      crearApi({ base: ENTORNO.MCLIPS_URL, clave: undefined, quien: 'claude_cli', fetch: apiFalsa().fetch });
    } catch (err) {
      e = err;
    }
    expect(e).toBeInstanceOf(ErrorMclips);
    expect((e as Error).message).toContain('MCLIPS_CLAVE');
    expect((e as Error).message).not.toContain('--clave');
  });
});

describe('C7-4 · la pantalla de Sistema no enseña --clave', () => {
  it('el ejemplo de «mclips login» de GSistema no lleva la clave delante (tanda 2 §12: la pide sin eco)', async () => {
    const { readFileSync } = await import('node:fs');
    const texto = readFileSync(new URL('../../app/src/componentes/GSistema.tsx', import.meta.url), 'utf8');
    expect(texto).not.toMatch(/mclips login[^`\n]*--clave/);
    expect(texto).toContain('`mclips login --central ${central}');
  });
});
