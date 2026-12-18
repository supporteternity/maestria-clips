// Decisión 3.9 del dueño (DECISIONES-dueño-2026-12-16, sí): un Trial Reel pasado al feed (pasar_al_feed, al_feed_en)
// cobra como feed desde que pasa al feed, aunque los Trial no cuenten para el pago. Solo cuentan las vistas ganadas
// desde al_feed_en (las de antes eran de Trial) y cuenta como publicación del mes en que pasa al feed.
// Diseño: docs/superpowers/specs/2026-12-17-trial-al-feed-cobra-design.md.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda';

const LUCIA = '00000000-0000-4000-a000-000000000006';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const DIC = '2026-12-01';

const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const PUB = {
  // Publicado el 2-dic como Trial y pasado al feed el 12-dic.
  delMes: id('01JALFEEDDM'),
  // Publicado el 20-nov como Trial y pasado al feed el 8-dic.
  deNov: id('01JALFEEDNV'),
  // Pasado al feed en enero: en diciembre aún era Trial.
  deEnero: id('01JALFEEDEN'),
};

function trial(pid: string, publicada_en: string) {
  return { id: pid, cliente_id: HUGO, cuenta_social_id: CUENTA_LUCIA, persona_id: LUCIA, version_id: pid, huella_dhash: '0123456789abcdef', tipo: 'trial', estado: 'publicada', publicada_en };
}
function lectura(pid: string, n: number, leida_en: string, vistas: number) {
  return { id: `${pid.slice(0, 24)}M${n}`, publicacion_id: pid, leida_en, vistas };
}

async function ajustar(cambios: Record<string, unknown>) {
  const { error } = await clienteServicio().from('ajuste_global').update(cambios).eq('id', 'global');
  if (error) throw new Error(error.message);
}

async function pagoDeLucia(): Promise<{ vistas: number; publicaciones: number; importe: number }> {
  const luis = await entrarComo('luis@prueba.local');
  const r = await luis.rpc('calcular_pagos', { mes: DIC });
  if (r.error) throw new Error(r.error.message);
  const { data, error } = await clienteServicio()
    .from('pago_mes')
    .select('vistas, publicaciones, importe')
    .eq('cliente_id', HUGO)
    .eq('clipper_id', LUCIA)
    .eq('mes', DIC)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const f = (data ?? { vistas: 0, publicaciones: 0, importe: 0 }) as { vistas: number; publicaciones: number; importe: number };
  return { vistas: Number(f.vistas), publicaciones: Number(f.publicaciones), importe: Number(f.importe) };
}

async function alFeed(pid: string, cuando: string | null) {
  // service_role: la prueba fija la hora; en la app lo marca pasar_al_feed con now().
  const { error } = await clienteServicio().from('publicacion').update({ al_feed_en: cuando }).eq('id', pid);
  if (error) throw new Error(error.message);
}

// Lo que dejó otra prueba en tarifa_mes (un cambio con sesión en este mes) fijaría trials_cuentan_pago de diciembre:
// se aparta y se vuelve a poner al acabar, para que valga ajuste_global.
let tarifas: Record<string, unknown>[] = [];

beforeAll(async () => {
  const sb = clienteServicio();
  const t = await sb.from('tarifa_mes').select('*').gte('mes', DIC);
  if (t.error) throw new Error(t.error.message);
  tarifas = t.data ?? [];
  if (tarifas.length) await sb.from('tarifa_mes').delete().gte('mes', DIC);
  const r1 = await sb.from('publicacion').insert([
    trial(PUB.delMes, '2026-12-02T12:00:00Z'),
    trial(PUB.deNov, '2026-11-20T12:00:00Z'),
    trial(PUB.deEnero, '2026-12-03T12:00:00Z'),
  ]);
  if (r1.error) throw new Error(r1.error.message);
  const r2 = await sb.from('metrica').insert([
    lectura(PUB.delMes, 1, '2026-12-03T12:00:00Z', 1000),
    lectura(PUB.delMes, 2, '2026-12-10T12:00:00Z', 3000),
    lectura(PUB.delMes, 3, '2026-12-20T12:00:00Z', 7000),
    lectura(PUB.deNov, 1, '2026-11-25T12:00:00Z', 500),
    lectura(PUB.deNov, 2, '2026-12-05T12:00:00Z', 800),
    lectura(PUB.deNov, 3, '2026-12-25T12:00:00Z', 2000),
    lectura(PUB.deEnero, 1, '2026-12-20T12:00:00Z', 9000),
  ]);
  if (r2.error) throw new Error(r2.error.message);
  await ajustar({ tarifa_por_mil: 1, trials_cuentan_pago: false });
});

afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('pago_mes').delete().eq('cliente_id', HUGO).eq('clipper_id', LUCIA).eq('mes', DIC);
  await sb.from('publicacion').delete().in('id', Object.values(PUB));
  await ajustar({ tarifa_por_mil: 1, trials_cuentan_pago: true });
  if (tarifas.length) await sb.from('tarifa_mes').upsert(tarifas);
});

describe('calcular_pagos: un Trial pasado al feed cobra como feed desde al_feed_en', () => {
  it('sin pasar al feed y con los Trial fuera del pago, no cuentan', async () => {
    await ajustar({ trials_cuentan_pago: false });
    const sin = await pagoDeLucia();
    await alFeed(PUB.deEnero, '2027-01-05T12:00:00Z');
    expect(await pagoDeLucia()).toEqual(sin);
  });

  it('pasado al feed: solo las vistas desde al_feed_en, y cuenta como publicación del mes en que pasa', async () => {
    await ajustar({ trials_cuentan_pago: false });
    await alFeed(PUB.delMes, null);
    await alFeed(PUB.deNov, null);
    const antes = await pagoDeLucia();
    await alFeed(PUB.delMes, '2026-12-12T12:00:00Z');
    await alFeed(PUB.deNov, '2026-12-08T12:00:00Z');
    const despues = await pagoDeLucia();
    // delMes: 7.000 − 3.000 (última lectura antes del 12-dic) = 4.000; deNov: 2.000 − 800 = 1.200. deEnero, nada.
    expect(despues.vistas - antes.vistas).toBe(5200);
    expect(despues.publicaciones - antes.publicaciones).toBe(2);
    expect(despues.importe - antes.importe).toBeCloseTo(5.2, 2);
  });

  it('sin ninguna lectura antes de pasar al feed, cuentan todas sus vistas (como un feed)', async () => {
    await ajustar({ trials_cuentan_pago: false });
    await alFeed(PUB.delMes, null);
    const antes = await pagoDeLucia();
    await alFeed(PUB.delMes, '2026-12-02T13:00:00Z');
    expect((await pagoDeLucia()).vistas - antes.vistas).toBe(7000);
  });

  it('con trials_cuentan_pago = true, pasar al feed no cambia nada (ya cuentan todas como Trial)', async () => {
    await ajustar({ trials_cuentan_pago: true });
    await alFeed(PUB.delMes, null);
    await alFeed(PUB.deNov, null);
    const antes = await pagoDeLucia();
    await alFeed(PUB.delMes, '2026-12-12T12:00:00Z');
    await alFeed(PUB.deNov, '2026-12-08T12:00:00Z');
    expect(await pagoDeLucia()).toEqual(antes);
    await ajustar({ trials_cuentan_pago: false });
  });
});
