// R5 (20261218001800_recuentos_solo_publicadas.sql): con lo programado en el central (T4), una publicación pendiente
// (programada, con su hora en publicada_en) o fallida no es una publicación hecha. resumen_clippers, metas_hoy,
// calcular_pagos (número de publicaciones) y ganado_en/metricas_por («publicados») cuentan solo estado = 'publicada'.
// Contra el Supabase local; datos en marzo de 2027 (un mes sin nada más) y limpieza al final.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const MARZO = '2027-03-01';
const DESDE = '2027-03-01T00:00:00Z';
const HASTA = '2027-04-01T00:00:00Z';

const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const PUB = {
  trialHecho: id('01JR5TH'), trialProgramado: id('01JR5TP'), trialFallido: id('01JR5TF'),
  feedHecho: id('01JR5FH'), feedProgramado: id('01JR5FP'), feedFallido: id('01JR5FF'),
  hoyProgramado: id('01JR5HP'), hoyEnCurso: id('01JR5HC'), hoyFallido: id('01JR5HF'),
};
const MIAS = Object.values(PUB);

function pub(pid: string, tipo: string, estado: string, publicada_en: string | null) {
  return { id: pid, cliente_id: HUGO, cuenta_social_id: CUENTA_MATEO, persona_id: MATEO, version_id: pid, huella_dhash: '0123456789abcdef', tipo, estado, publicada_en };
}

async function trialsHoyDeMateo(): Promise<number> {
  const { data, error } = await (await entrarComo('mateo@prueba.local')).rpc('metas_hoy', { persona: MATEO, zona: 'UTC' });
  if (error) throw new Error(error.message);
  return (data as { trials: number }[])[0].trials;
}

let trialsAntes = 0;

beforeAll(async () => {
  trialsAntes = await trialsHoyDeMateo();
  const ahora = new Date().toISOString();
  const r = await clienteServicio().from('publicacion').insert([
    pub(PUB.trialHecho, 'trial', 'publicada', '2027-03-10T12:00:00Z'),
    pub(PUB.trialProgramado, 'trial', 'pendiente', '2027-03-11T12:00:00Z'),
    pub(PUB.trialFallido, 'trial', 'fallida', '2027-03-12T12:00:00Z'),
    pub(PUB.feedHecho, 'feed', 'publicada', '2027-03-13T12:00:00Z'),
    pub(PUB.feedProgramado, 'feed', 'pendiente', '2027-03-14T12:00:00Z'),
    pub(PUB.feedFallido, 'feed', 'fallida', '2027-03-15T12:00:00Z'),
    pub(PUB.hoyProgramado, 'trial', 'pendiente', ahora),
    pub(PUB.hoyEnCurso, 'trial', 'pendiente', null),
    pub(PUB.hoyFallido, 'trial', 'fallida', ahora),
  ]);
  if (r.error) throw new Error(r.error.message);
  // Una lectura en la fallida (p. ej. la subió una lectura vieja): tampoco suma vistas.
  const m = await clienteServicio().from('metrica').insert([
    { id: `${PUB.trialHecho.slice(0, 24)}M1`, publicacion_id: PUB.trialHecho, leida_en: '2027-03-20T12:00:00Z', vistas: 100 },
    { id: `${PUB.trialFallido.slice(0, 24)}M1`, publicacion_id: PUB.trialFallido, leida_en: '2027-03-20T12:00:00Z', vistas: 7000 },
  ]);
  if (m.error) throw new Error(m.error.message);
});

afterAll(async () => {
  const s = clienteServicio();
  await s.from('pago_mes').delete().eq('mes', MARZO);
  await s.from('metrica').delete().in('publicacion_id', MIAS);
  await s.from('publicacion').delete().in('id', MIAS);
});

describe('recuentos: solo lo publicado (R5)', () => {
  it('resumen_clippers: trials y vistas de Mateo sin programadas ni fallidas', async () => {
    const { data, error } = await (await entrarComo('navarro@prueba.local')).rpc('resumen_clippers', { cliente: HUGO, desde: DESDE, hasta: HASTA });
    if (error) throw new Error(error.message);
    const mateo = (data as { persona_id: string; trials: number; vistas: number }[]).find((f) => f.persona_id === MATEO)!;
    expect(mateo.trials).toBe(1);
    expect(Number(mateo.vistas)).toBe(100);
  });

  it('metas_hoy: los trials de hoy no cuentan las programadas, en curso ni fallidas', async () => {
    expect(await trialsHoyDeMateo()).toBe(trialsAntes);
  });

  it('metricas_por: «publicados» de Mateo solo las publicadas', async () => {
    const { data, error } = await (await entrarComo('navarro@prueba.local')).rpc('metricas_por', { cliente: HUGO, desde: DESDE, hasta: HASTA, por: 'clipper' });
    if (error) throw new Error(error.message);
    const mateo = (data as { clave: string; publicados: number; vistas: number }[]).find((f) => f.clave === MATEO)!;
    expect(mateo.publicados).toBe(2);
    expect(Number(mateo.vistas)).toBe(100);
  });

  it('ganado_en: no da filas de programadas ni fallidas', async () => {
    const { data, error } = await (await entrarComo('navarro@prueba.local')).rpc('ganado_en', { cliente: HUGO, desde: DESDE, hasta: HASTA });
    if (error) throw new Error(error.message);
    const ids = (data as { publicacion_id: string }[]).map((f) => f.publicacion_id);
    expect(ids).toContain(PUB.trialHecho);
    expect(ids).toContain(PUB.feedHecho);
    for (const p of [PUB.trialProgramado, PUB.trialFallido, PUB.feedProgramado, PUB.feedFallido]) expect(ids).not.toContain(p);
  });

  it('calcular_pagos: el número de publicaciones del mes solo cuenta las publicadas', async () => {
    const s = clienteServicio();
    const t = await s.rpc('tarifa_del_mes', { mes: MARZO });
    if (t.error) throw new Error(t.error.message);
    const conTrials = Boolean((t.data as { trials_cuentan_pago: boolean }[])[0]?.trials_cuentan_pago);
    const r = await s.rpc('calcular_pagos', { mes: MARZO });
    if (r.error) throw new Error(r.error.message);
    const { data, error } = await s.from('pago_mes').select('publicaciones, vistas').eq('cliente_id', HUGO).eq('clipper_id', MATEO).eq('mes', MARZO).single();
    if (error) throw new Error(error.message);
    expect(data!.publicaciones).toBe(conTrials ? 2 : 1);
    expect(Number(data!.vistas)).toBe(conTrials ? 100 : 0);
  });
});
