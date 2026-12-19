// Meta por persona (diseño 2026-12-19): una meta propia pisa a la global en metas_hoy. Solo la fijan el superadmin, el
// admin o director de un cliente donde la persona es clipper y el admin de clippers para sus clippers. Nadie la suya.
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo } from './ayuda.ts';

const ID = {
  coord: '00000000-0000-4000-a000-000000000004',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};

async function metas(persona: string) {
  const { data, error } = await clienteServicio().rpc('metas_hoy', { persona, zona: 'UTC' });
  expect(error).toBeNull();
  const f = (Array.isArray(data) ? data[0] : data) as { meta_clips: number; meta_trials: number };
  return { clips: f.meta_clips, trials: f.meta_trials };
}

async function globales() {
  const { data } = await clienteServicio().from('ajuste_global').select('meta_clips_dia, meta_trials_dia').eq('id', 'global').single();
  return { clips: data!.meta_clips_dia as number, trials: data!.meta_trials_dia as number };
}

async function fijar(email: string, persona: string, clips: number | null, trials: number | null) {
  const c = await entrarComo(email);
  return c.rpc('fijar_meta_persona', { persona, clips, trials });
}

afterAll(async () => {
  for (const p of [ID.mateo, ID.lucia, ID.ana, ID.coord]) await fijar('fernando@prueba.local', p, null, null);
});

describe('meta por persona', () => {
  it('la meta propia pisa a la global; solo clips deja los trials de la global; null y null vuelve a la global', async () => {
    const g = await globales();
    expect((await fijar('coord@prueba.local', ID.mateo, 7, 3)).error).toBeNull();
    expect(await metas(ID.mateo)).toEqual({ clips: 7, trials: 3 });
    expect((await fijar('coord@prueba.local', ID.mateo, 9, null)).error).toBeNull();
    expect(await metas(ID.mateo)).toEqual({ clips: 9, trials: g.trials });
    expect((await fijar('coord@prueba.local', ID.mateo, null, null)).error).toBeNull();
    expect(await metas(ID.mateo)).toEqual(g);
    const { count } = await clienteServicio().from('meta_persona').select('*', { count: 'exact', head: true }).eq('persona_id', ID.mateo);
    expect(count).toBe(0);
  });

  it('el admin de clippers solo fija la de sus clippers', async () => {
    expect((await fijar('coord@prueba.local', ID.lucia, 4, 4)).error).toBeNull();
    expect((await fijar('coord@prueba.local', ID.ana, 4, 4)).error?.code).toBe('42501');
  });

  it('nadie fija la suya: ni el clipper ni el admin de clippers', async () => {
    expect((await fijar('mateo@prueba.local', ID.mateo, 1, 1)).error?.code).toBe('42501');
    expect((await fijar('coord@prueba.local', ID.coord, 1, 1)).error?.code).toBe('42501');
  });

  it('admin y director del cliente sí; de otro cliente no; el superadmin sí', async () => {
    expect((await fijar('luis@prueba.local', ID.lucia, 2, 2)).error).toBeNull();
    expect((await fijar('navarro@prueba.local', ID.lucia, 3, 3)).error).toBeNull();
    expect(await metas(ID.lucia)).toEqual({ clips: 3, trials: 3 });
    expect((await fijar('luis@prueba.local', ID.ana, 2, 2)).error?.code).toBe('42501');
    expect((await fijar('fernando@prueba.local', ID.ana, 6, 6)).error).toBeNull();
  });

  it('valores fuera de 0–1000 dan 22023', async () => {
    expect((await fijar('luis@prueba.local', ID.lucia, -1, 2)).error?.code).toBe('22023');
    expect((await fijar('luis@prueba.local', ID.lucia, 2, 1001)).error?.code).toBe('22023');
  });

  it('la tabla no se escribe directo; la lee quien puede ver las metas de esa persona', async () => {
    const luis = await entrarComo('luis@prueba.local');
    const { error } = await luis.from('meta_persona').insert({ persona_id: ID.mateo, meta_clips_dia: 1 });
    expect(error).not.toBeNull();
    await fijar('luis@prueba.local', ID.lucia, 5, 5);
    expect((await luis.from('meta_persona').select('meta_clips_dia').eq('persona_id', ID.lucia)).data).toEqual([{ meta_clips_dia: 5 }]);
    const ana = await entrarComo('ana@prueba.local');
    expect((await ana.from('meta_persona').select('meta_clips_dia').eq('persona_id', ID.lucia)).data).toEqual([]);
  });
});
