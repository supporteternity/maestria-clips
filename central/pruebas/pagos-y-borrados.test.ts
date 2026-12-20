// Auditoría del modo central (20-dic), hallazgos 7 y 11. Migración: 20261230000300_pagos_y_borrados.sql.
// · 7: calcular_pagos pone a cero la fila «abierto» de quien ya no cuenta ese mes (publicaciones borradas o ya no es
//   clipper). Las cerradas o pagadas no se tocan.
// · 11: borrar a alguien en Auth falla mientras tenga pagos o publicaciones, y no borra nada.
// Usa junio y julio de 2025, que no toca ninguna otra prueba, y lo deja todo como estaba.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/pagos-y-borrados.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const LUCIA = '00000000-0000-4000-a000-000000000006';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const JUN = '2025-06-01';
const JUL = '2025-07-01';
const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const PUB = { mateo: id('01JPYBMAT'), lucia: id('01JPYBLUC'), luciaDir: id('01JPYBLDI'), cerrada: id('01JPYBCER'), borrar: id('01JPYBBOR') };
const usuarios: string[] = [];

const sb = () => clienteServicio();

async function publicar(pid: string, cuenta: string, persona: string, cuando: string, vistas: number) {
  const pub = {
    id: pid, cliente_id: HUGO, cuenta_social_id: cuenta, persona_id: persona, version_id: pid,
    huella_dhash: '0123456789abcdef', tipo: 'feed', estado: 'publicada', publicada_en: cuando,
  };
  expect((await sb().from('publicacion').insert(pub)).error).toBeNull();
  const lectura = { id: `${pid.slice(0, 24)}M1`, publicacion_id: pid, leida_en: cuando.replace(/T.*/, 'T20:00:00Z'), vistas };
  expect((await sb().from('metrica').insert(lectura)).error).toBeNull();
}

async function calcular(mes: string) {
  const r = await sb().rpc('calcular_pagos', { mes });
  expect(r.error).toBeNull();
}

async function fila(clipper: string, mes: string) {
  const { data, error } = await sb().from('pago_mes')
    .select('vistas, publicaciones, importe, estado').eq('cliente_id', HUGO).eq('clipper_id', clipper).eq('mes', mes).single();
  expect(error).toBeNull();
  return data as { vistas: number; publicaciones: number; importe: number; estado: string };
}

const borrarPub = async (pid: string) =>
  expect((await sb().from('publicacion').update({ eliminado_en: new Date().toISOString() }).eq('id', pid)).error).toBeNull();

afterAll(async () => {
  const s = sb();
  await s.from('membresia').update({ rol: 'clipper' }).eq('id', '01JMEMBLUCIA0000000000000');
  await s.from('pago_mes').delete().in('mes', [JUN, JUL]);
  await s.from('metrica').delete().in('publicacion_id', Object.values(PUB));
  await s.from('publicacion').delete().in('id', Object.values(PUB));
  for (const u of usuarios) {
    await s.from('pago_mes').delete().eq('clipper_id', u);
    await s.from('publicacion').delete().eq('persona_id', u);
    await s.auth.admin.deleteUser(u);
  }
});

describe('calcular_pagos pone a cero a quien deja de contar (hallazgo 7)', () => {
  it('si se borran sus publicaciones del mes, su fila abierta queda a 0', async () => {
    await publicar(PUB.mateo, CUENTA_MATEO, MATEO, '2025-06-05T12:00:00Z', 4000);
    await calcular(JUN);
    expect((await fila(MATEO, JUN)).vistas).toBe(4000);
    await borrarPub(PUB.mateo);
    await calcular(JUN);
    const f = await fila(MATEO, JUN);
    expect(f).toMatchObject({ vistas: 0, publicaciones: 0, estado: 'abierto' });
    expect(Number(f.importe)).toBe(0);
  });

  // 20-dic (dueño): se paga lo publicado SIENDO clipper (20261231000500). Antes, dejar de ser clipper ponía la fila a 0.
  it('un clipper que recalcula no pone a cero a los demás; si alguien deja de ser clipper, cobra lo que publicó siendo clipper y nada más', async () => {
    await publicar(PUB.lucia, CUENTA_LUCIA, LUCIA, '2025-06-06T12:00:00Z', 2000);
    await calcular(JUN);
    expect((await fila(LUCIA, JUN)).vistas).toBe(2000);
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.rpc('calcular_pagos', { mes: JUN })).error).toBeNull();
    expect((await fila(LUCIA, JUN)).vistas).toBe(2000);

    expect((await sb().from('membresia').update({ rol: 'director' }).eq('id', '01JMEMBLUCIA0000000000000')).error).toBeNull();
    await publicar(PUB.luciaDir, CUENTA_LUCIA, LUCIA, '2025-06-07T12:00:00Z', 9000);
    await calcular(JUN);
    expect(await fila(LUCIA, JUN)).toMatchObject({ vistas: 2000, publicaciones: 1, estado: 'abierto' });
  });

  it('una fila cerrada no cambia', async () => {
    await publicar(PUB.cerrada, CUENTA_MATEO, MATEO, '2025-07-05T12:00:00Z', 3000);
    await calcular(JUL);
    expect((await sb().from('pago_mes').update({ estado: 'cerrado' })
      .eq('cliente_id', HUGO).eq('clipper_id', MATEO).eq('mes', JUL)).error).toBeNull();
    await borrarPub(PUB.cerrada);
    await calcular(JUL);
    expect(await fila(MATEO, JUL)).toMatchObject({ vistas: 3000, publicaciones: 1, estado: 'cerrado' });
  });
});

describe('borrar en Auth a alguien con pagos o publicaciones falla (hallazgo 11)', () => {
  async function nuevoUsuario(nombre: string): Promise<string> {
    const { data, error } = await sb().auth.admin.createUser({
      email: `${nombre}${sufijo}@prueba.local`, password: 'prueba-1234', email_confirm: true,
    });
    expect(error).toBeNull();
    usuarios.push(data.user!.id);
    return data.user!.id;
  }

  const sigue = async (persona: string) =>
    (await sb().from('persona').select('id').eq('id', persona)).data!.length;

  it('con publicaciones: no se borra ni la persona ni la publicación', async () => {
    const u = await nuevoUsuario('conpub');
    await publicar(PUB.borrar, CUENTA_MATEO, u, '2025-06-07T12:00:00Z', 10);
    expect((await sb().auth.admin.deleteUser(u)).error).not.toBeNull();
    expect(await sigue(u)).toBe(1);
    expect((await sb().from('publicacion').select('id').eq('id', PUB.borrar)).data!.length).toBe(1);
  });

  it('con pagos: no se borra ni la persona ni el pago', async () => {
    const u = await nuevoUsuario('conpago');
    expect((await sb().from('pago_mes').insert({
      cliente_id: CRIS, clipper_id: u, mes: JUL, vistas: 1000, tarifa_por_mil: 1, importe: 1, estado: 'pagado',
    })).error).toBeNull();
    expect((await sb().auth.admin.deleteUser(u)).error).not.toBeNull();
    expect(await sigue(u)).toBe(1);
    expect((await sb().from('pago_mes').select('id').eq('clipper_id', u)).data!.length).toBe(1);
  });

  it('sin pagos ni publicaciones se sigue pudiendo borrar', async () => {
    const u = await nuevoUsuario('limpio');
    expect((await sb().auth.admin.deleteUser(u)).error).toBeNull();
    expect(await sigue(u)).toBe(0);
  });
});
