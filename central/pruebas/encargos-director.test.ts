// Decisión 3.3 del dueño (DECISIONES-dueño-2026-12-16, sí): el director ve TODOS los encargos de su cliente, no solo
// los que pidió él. Leer, no cambiar: el estado lo sigue cambiando solo quien lo ejecuta. Los demás roles no cambian.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda';

const ID = {
  fernando: '00000000-0000-4000-a000-000000000001',
  luis: '00000000-0000-4000-a000-000000000002',
  mateo: '00000000-0000-4000-a000-000000000005',
  ana: '00000000-0000-4000-a000-000000000007',
};
const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const ENC = { deLuis: id('01JENCDIRLUIS'), deCris: id('01JENCDIRCRIS') };

async function ve(email: string): Promise<string[]> {
  const c = await entrarComo(email);
  const { data, error } = await c.from('encargo').select('id').in('id', Object.values(ENC));
  if (error) throw new Error(error.message);
  return (data ?? []).map((f: { id: string }) => f.id).sort();
}

beforeAll(async () => {
  const r = await clienteServicio().from('encargo').insert([
    // Pedido por el admin de Hugo para Mateo: no lo pidió Navarro (director de Hugo).
    { id: ENC.deLuis, cliente_id: HUGO, pedido_por: ID.luis, ejecuta: ID.mateo, tipo: 'publicar', datos: {} },
    // De otro cliente: Navarro no es nada en Fernando.
    { id: ENC.deCris, cliente_id: CRIS, pedido_por: ID.fernando, ejecuta: ID.ana, tipo: 'publicar', datos: {} },
  ]);
  if (r.error) throw new Error(r.error.message);
});

afterAll(async () => {
  await clienteServicio().from('encargo').delete().in('id', Object.values(ENC));
});

describe('encargo_leer: el director ve los de su cliente', () => {
  it('navarro (director de Hugo) ve el encargo que pidió el admin, y no el de otro cliente', async () => {
    expect(await ve('navarro@prueba.local')).toEqual([ENC.deLuis]);
  });

  it('el director no puede cambiar su estado (solo quien lo ejecuta)', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    const r = await navarro.from('encargo').update({ estado: 'hecho' }).eq('id', ENC.deLuis).select('id');
    expect(r.data ?? []).toEqual([]);
    const { data } = await clienteServicio().from('encargo').select('estado').eq('id', ENC.deLuis).single();
    expect(data).toEqual({ estado: 'pendiente' });
  });

  it('los demás roles siguen igual: la clipper que no lo ejecuta, el admin de clippers y el usuario no lo ven', async () => {
    expect(await ve('lucia@prueba.local')).toEqual([]);
    expect(await ve('coord@prueba.local')).toEqual([]);
    expect(await ve('hugo@prueba.local')).toEqual([]);
    expect(await ve('mateo@prueba.local')).toEqual([ENC.deLuis]);
    expect(await ve('luis@prueba.local')).toEqual([ENC.deLuis]);
    expect(await ve('fernando@prueba.local')).toEqual([ENC.deCris, ENC.deLuis].sort());
  });
});
