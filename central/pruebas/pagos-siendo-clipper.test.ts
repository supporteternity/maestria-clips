// Decisión del dueño (20-dic, auditoría §5.1): se paga solo lo que se publicó SIENDO clipper. La membresía es una fila
// por persona y cliente que cambia de rol, así que la publicación guarda al crearse si su autor era clipper
// (publicacion.por_clipper). Migración: 20261231000500_pago_siendo_clipper.sql.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/pagos-siendo-clipper.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda.ts';

const NAVARRO = '00000000-0000-4000-a000-000000000003'; // director de Hugo
const MATEO = '00000000-0000-4000-a000-000000000005'; // clipper de Hugo
const CUENTA_OFICIAL = '01JCUENTAHUGOOFICIAL00000';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const MES = '2026-09-01';
const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const PUB = { director: id('01JPSKDIR'), clipper: id('01JPSKCLI') };

const pub = (pid: string, cuenta: string, persona: string) => ({
  id: pid, cliente_id: HUGO, cuenta_social_id: cuenta, persona_id: persona, version_id: pid,
  huella_dhash: '0123456789abcdef', tipo: 'feed', estado: 'publicada', publicada_en: '2026-09-05T12:00:00Z',
});
const metrica = (pid: string, vistas: number) => ({ id: `${pid.slice(0, 24)}M1`, publicacion_id: pid, leida_en: '2026-09-20T12:00:00Z', vistas });
const ponerRol = async (persona: string, rol: string) =>
  expect((await clienteServicio().from('membresia').update({ rol }).eq('persona_id', persona).eq('cliente_id', HUGO)).error).toBeNull();

afterAll(async () => {
  await ponerRol(NAVARRO, 'director');
  await ponerRol(MATEO, 'clipper');
  const sb = clienteServicio();
  await sb.from('pago_mes').delete().eq('mes', MES);
  await sb.from('metrica').delete().in('publicacion_id', Object.values(PUB));
  await sb.from('publicacion').delete().in('id', Object.values(PUB));
});

describe('calcular_pagos: solo lo publicado siendo clipper', () => {
  it('el director que después pasa a clipper no cobra lo que publicó de director; el clipper que deja de serlo sí cobra lo suyo', async () => {
    const sb = clienteServicio();
    expect((await sb.from('publicacion').insert([pub(PUB.director, CUENTA_OFICIAL, NAVARRO), pub(PUB.clipper, CUENTA_MATEO, MATEO)])).error).toBeNull();
    expect((await sb.from('metrica').insert([metrica(PUB.director, 5000), metrica(PUB.clipper, 3000)])).error).toBeNull();
    const { data: marcas } = await sb.from('publicacion').select('id, por_clipper').in('id', Object.values(PUB));
    expect(Object.fromEntries(marcas!.map((m) => [m.id, m.por_clipper]))).toEqual({ [PUB.director]: false, [PUB.clipper]: true });

    // Los roles cambian después de publicar.
    await ponerRol(NAVARRO, 'clipper');
    await ponerRol(MATEO, 'director');

    expect((await sb.rpc('calcular_pagos', { mes: MES })).error).toBeNull();
    const { data } = await sb.from('pago_mes').select('clipper_id, vistas').eq('cliente_id', HUGO).eq('mes', MES);
    expect(data!.filter((x) => x.vistas > 0).map((x) => [x.clipper_id, x.vistas])).toEqual([[MATEO, 3000]]);
  });

  it('por_clipper no lo cambia una sesión de la app (el director lo intenta en su publicación y no cambia)', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    await ponerRol(NAVARRO, 'director');
    await navarro.from('publicacion').update({ por_clipper: true }).eq('id', PUB.director);
    const { data } = await clienteServicio().from('publicacion').select('por_clipper').eq('id', PUB.director).single();
    expect(data!.por_clipper).toBe(false);
  });
});
