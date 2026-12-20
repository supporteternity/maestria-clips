// Metas por cuenta (19-dic, opción A): las cambian superadmin, admin y director del cliente; el admin de clippers y el
// clipper no (aunque editen la cuenta); las lee quien ve la cuenta. publicaciones_hoy_cuentas: lo de hoy de todo el
// equipo en las cuentas que quien llama ve, sin carruseles.
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO, CRIS } from './ayuda.ts';

const MATEO = '01JCUENTAHUGOMATEO0000000';
const LUCIA = '01JCUENTAHUGOLUCIA0000000';
const OFICIAL = '01JCUENTAHUGOOFICIAL00000';
const PUB_EXTRA = ['01JPUBMETACUENTA00000001', '01JPUBMETACUENTA00000002', '01JPUBMETACUENTA00000003'];

async function poner(email: string, id: string, cambios: Record<string, unknown>) {
  const c = await entrarComo(email);
  return c.from('cuenta_social').update(cambios).eq('id', id).select('id');
}

async function metas(id: string) {
  const { data } = await clienteServicio().from('cuenta_social').select('meta_reels_dia, meta_trials_dia').eq('id', id).single();
  return data;
}

afterAll(async () => {
  const s = clienteServicio();
  await s.from('cuenta_social').update({ meta_reels_dia: null, meta_trials_dia: null }).in('id', [MATEO, LUCIA, OFICIAL]);
  await s.from('publicacion').delete().in('id', PUB_EXTRA);
});

describe('metas por cuenta', () => {
  it('admin, director y superadmin las cambian; nacen vacías', async () => {
    expect(await metas(MATEO)).toEqual({ meta_reels_dia: null, meta_trials_dia: null });
    expect((await poner('luis@prueba.local', MATEO, { meta_reels_dia: 2, meta_trials_dia: 3 })).error).toBeNull();
    expect(await metas(MATEO)).toEqual({ meta_reels_dia: 2, meta_trials_dia: 3 });
    expect((await poner('navarro@prueba.local', MATEO, { meta_reels_dia: 4 })).error).toBeNull();
    expect((await poner('fernando@prueba.local', MATEO, { meta_trials_dia: null })).error).toBeNull();
    expect(await metas(MATEO)).toEqual({ meta_reels_dia: 4, meta_trials_dia: null });
  });

  it('el admin de clippers y el clipper no (42501), aunque sigan editando otras cosas de la cuenta', async () => {
    expect((await poner('coord@prueba.local', LUCIA, { meta_reels_dia: 1 })).error?.code).toBe('42501');
    expect((await poner('lucia@prueba.local', LUCIA, { meta_trials_dia: 1 })).error?.code).toBe('42501');
    expect((await poner('lucia@prueba.local', LUCIA, { compartida: false })).error).toBeNull();
    expect(await metas(LUCIA)).toEqual({ meta_reels_dia: null, meta_trials_dia: null });
  });

  it('el clipper no crea una cuenta con metas', async () => {
    const c = await entrarComo('mateo@prueba.local');
    const { error } = await c
      .from('cuenta_social')
      .insert({ id: '01JCUENTAMETACLIPPER00000', cliente_id: HUGO, red: 'youtube', usuario: 'meta.mateo', clipper_id: '00000000-0000-4000-a000-000000000005', meta_reels_dia: 2 });
    expect(error?.code).toBe('42501');
  });

  it('fuera de 0–50 lo rechaza el check', async () => {
    expect((await poner('luis@prueba.local', OFICIAL, { meta_reels_dia: 51 })).error?.code).toBe('23514');
    expect((await poner('luis@prueba.local', OFICIAL, { meta_trials_dia: -1 })).error?.code).toBe('23514');
  });

  it('las lee quien ve la cuenta', async () => {
    await poner('luis@prueba.local', OFICIAL, { meta_reels_dia: 5 });
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.from('cuenta_social').select('meta_reels_dia').eq('id', OFICIAL)).data).toEqual([{ meta_reels_dia: 5 }]);
    const ana = await entrarComo('ana@prueba.local');
    expect((await ana.from('cuenta_social').select('meta_reels_dia').eq('id', OFICIAL)).data).toEqual([]);
  });
});

describe('publicaciones_hoy_cuentas', () => {
  const hoy = async (email: string, cliente = HUGO) => {
    const c = await entrarComo(email);
    const { data, error } = await c.rpc('publicaciones_hoy_cuentas', { cliente, zona: 'UTC' });
    expect(error).toBeNull();
    return ((data ?? []) as { id: string; cuenta_social_id: string; tipo: string }[]).map((p) => `${p.cuenta_social_id}:${p.tipo}`).sort();
  };

  it('todo el equipo en las cuentas que ve quien llama; sin carruseles ni pendientes ni de ayer', async () => {
    const s = clienteServicio();
    const base = { cliente_id: HUGO, version_id: '01JVERSEMILLA0000000000001', huella_dhash: '0123456789abcdef', estado: 'publicada' };
    const ayer = new Date(Date.now() - 36 * 3600_000).toISOString();
    expect(
      (
        await s.from('publicacion').insert([
          // Lucía publica en la cuenta compartida: Mateo también lo ve en su objetivo.
          { ...base, id: PUB_EXTRA[0], cuenta_social_id: OFICIAL, persona_id: '00000000-0000-4000-a000-000000000006', tipo: 'feed', publicada_en: new Date().toISOString() },
          { ...base, id: PUB_EXTRA[1], cuenta_social_id: OFICIAL, persona_id: '00000000-0000-4000-a000-000000000006', tipo: 'carrusel', publicada_en: new Date().toISOString() },
          { ...base, id: PUB_EXTRA[2], cuenta_social_id: OFICIAL, persona_id: '00000000-0000-4000-a000-000000000006', tipo: 'trial', publicada_en: ayer },
        ])
      ).error,
    ).toBeNull();
    expect(await hoy('luis@prueba.local')).toEqual([`${LUCIA}:feed`, `${MATEO}:trial`, `${OFICIAL}:feed`]);
    expect(await hoy('coord@prueba.local')).toEqual([`${LUCIA}:feed`, `${MATEO}:trial`, `${OFICIAL}:feed`]);
    expect(await hoy('mateo@prueba.local')).toEqual([`${MATEO}:trial`, `${OFICIAL}:feed`]);
    expect(await hoy('ana@prueba.local')).toEqual([]);
    expect(await hoy('ana@prueba.local', CRIS)).toEqual(['01JCUENTACRISANA00000000:feed']);
  });
});
