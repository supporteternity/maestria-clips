// Auditoría 20-dic (agente central), hallazgo nuevo A1: borrar en el panel de Supabase una fila de cuenta_social se
// llevaba en cascada sus publicaciones y sus métricas (lo cobrado deja de existir y el mes abierto se recalcula a 0).
// Migración: 20261231000100_cuenta_con_publicaciones.sql. Es el mismo caso que el hallazgo 11 (persona) para la cuenta.
// · Borrar una cuenta con publicaciones falla y no borra nada.
// · Una cuenta sin publicaciones se sigue pudiendo borrar.
// · Borrar un cliente sigue arrastrando sus cuentas y publicaciones (decisión del hallazgo 11, no cambia).
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/cuenta-con-publicaciones.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, HUGO } from './ayuda.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const sb = () => clienteServicio();
const clientes: string[] = [];
const cuentas: string[] = [];

async function cuenta(cliente: string, nombre: string): Promise<string> {
  const cid = id(`01JCCP${nombre}`);
  const r = await sb().from('cuenta_social').insert({ id: cid, cliente_id: cliente, red: 'instagram', usuario: `@${nombre}${sufijo}`, clipper_id: MATEO });
  expect(r.error).toBeNull();
  cuentas.push(cid);
  return cid;
}

async function publicacion(cliente: string, cuentaId: string, nombre: string): Promise<string> {
  const pid = id(`01JPCP${nombre}`);
  const r = await sb().from('publicacion').insert({
    id: pid, cliente_id: cliente, cuenta_social_id: cuentaId, persona_id: MATEO, version_id: pid,
    huella_dhash: '0123456789abcdef', tipo: 'feed', estado: 'publicada', publicada_en: '2025-08-05T12:00:00Z',
  });
  expect(r.error).toBeNull();
  const m = await sb().from('metrica').insert({ id: `${pid.slice(0, 24)}M1`, publicacion_id: pid, leida_en: '2025-08-05T20:00:00Z', vistas: 100 });
  expect(m.error).toBeNull();
  return pid;
}

const cuantas = async (tabla: string, columna: string, valor: string) =>
  (await sb().from(tabla).select('id').eq(columna, valor)).data!.length;

afterAll(async () => {
  const s = sb();
  for (const c of cuentas) {
    const pubs = (await s.from('publicacion').select('id').eq('cuenta_social_id', c)).data ?? [];
    await s.from('metrica').delete().in('publicacion_id', pubs.map((p) => p.id));
    await s.from('publicacion').delete().eq('cuenta_social_id', c);
    await s.from('cuenta_social').delete().eq('id', c);
  }
  for (const c of clientes) await s.from('cliente').delete().eq('id', c);
});

describe('borrar una cuenta_social con publicaciones (hallazgo nuevo A1)', () => {
  it('falla y no se lleva la publicación ni sus métricas', async () => {
    const c = await cuenta(HUGO, 'conpub');
    const p = await publicacion(HUGO, c, 'conpub');
    expect((await sb().from('cuenta_social').delete().eq('id', c)).error).not.toBeNull();
    expect(await cuantas('cuenta_social', 'id', c)).toBe(1);
    expect(await cuantas('publicacion', 'id', p)).toBe(1);
    expect(await cuantas('metrica', 'publicacion_id', p)).toBe(1);
  });

  it('sin publicaciones se sigue pudiendo borrar', async () => {
    const c = await cuenta(HUGO, 'sinpub');
    expect((await sb().from('cuenta_social').delete().eq('id', c)).error).toBeNull();
    expect(await cuantas('cuenta_social', 'id', c)).toBe(0);
  });

  it('borrar el cliente sigue arrastrando sus cuentas, publicaciones y métricas', async () => {
    const cli = id('01JCLICP');
    expect((await sb().from('cliente').insert({ id: cli, nombre: `Cliente ${sufijo}` })).error).toBeNull();
    clientes.push(cli);
    const c = await cuenta(cli, 'delcli');
    const p = await publicacion(cli, c, 'delcli');
    expect((await sb().from('cliente').delete().eq('id', cli)).error).toBeNull();
    expect(await cuantas('cuenta_social', 'id', c)).toBe(0);
    expect(await cuantas('publicacion', 'id', p)).toBe(0);
    expect(await cuantas('metrica', 'publicacion_id', p)).toBe(0);
  });
});
