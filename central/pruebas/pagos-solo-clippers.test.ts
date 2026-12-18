// Auditoría del plan v2 (18-dic), decisión del dueño: calcular_pagos solo paga a clippers. Lo que publica el director
// (o admin, o admin de clippers) no genera pago_mes. Migración: 20261225000200_pagos_solo_clippers.sql.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/pagos-solo-clippers.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, HUGO } from './ayuda.ts';

const NAVARRO = '00000000-0000-4000-a000-000000000003'; // director de Hugo
const MATEO = '00000000-0000-4000-a000-000000000005'; // clipper de Hugo
const CUENTA_OFICIAL = '01JCUENTAHUGOOFICIAL00000';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const MES = '2026-10-01';
const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const PUB = { director: id('01JPSCDIR'), clipper: id('01JPSCCLI') };

afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('pago_mes').delete().eq('mes', MES);
  await sb.from('metrica').delete().in('publicacion_id', Object.values(PUB));
  await sb.from('publicacion').delete().in('id', Object.values(PUB));
});

describe('calcular_pagos: solo clippers', () => {
  it('el director publica en la cuenta oficial y no cobra; el clipper, sí', async () => {
    const sb = clienteServicio();
    const pub = (pid: string, cuenta: string, persona: string) => ({
      id: pid, cliente_id: HUGO, cuenta_social_id: cuenta, persona_id: persona, version_id: pid,
      huella_dhash: '0123456789abcdef', tipo: 'feed', estado: 'publicada', publicada_en: '2026-10-05T12:00:00Z',
    });
    expect((await sb.from('publicacion').insert([pub(PUB.director, CUENTA_OFICIAL, NAVARRO), pub(PUB.clipper, CUENTA_MATEO, MATEO)])).error).toBeNull();
    expect((await sb.from('metrica').insert([
      { id: `${PUB.director.slice(0, 24)}M1`, publicacion_id: PUB.director, leida_en: '2026-10-20T12:00:00Z', vistas: 5000 },
      { id: `${PUB.clipper.slice(0, 24)}M1`, publicacion_id: PUB.clipper, leida_en: '2026-10-20T12:00:00Z', vistas: 3000 },
    ])).error).toBeNull();
    const r = await sb.rpc('calcular_pagos', { mes: MES });
    expect(r.error).toBeNull();
    const { data } = await sb.from('pago_mes').select('clipper_id, vistas').eq('cliente_id', HUGO).eq('mes', MES);
    expect(data!.map((x) => x.clipper_id)).toEqual([MATEO]);
    expect(data![0].vistas).toBe(3000);
  });
});
