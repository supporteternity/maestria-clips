// Auditoría del modo central 20-dic · hallazgos 1 y 20 (20261230000100_publicacion_cuenta_propia.sql):
// · 1: un clipper solo crea publicaciones en su cuenta o en una compartida, no en la privada de un compañero, y no con
//   una fecha a más de 60 días (bloquearía las reglas de 10 al día y 30–45 min de esa cuenta).
// · 20: publicaciones_de_cuenta(_con_feed) solo cruza con otras cuentas por red + usuario si la propia tiene
//   zernio_cuenta_id (si no, cualquiera podría dar de alta el usuario de otra marca y ver su historial).
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/publicacion-cuenta-propia.test.ts"
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000'; // privada de Mateo
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const OFICIAL = '01JCUENTAHUGOOFICIAL00000'; // compartida

const ahora = Date.now();
const enDias = (d: number) => new Date(ahora + d * 86_400_000).toISOString();
let n = 0;
const nuevoId = (p: string) => `${p}${ahora}${String(++n).padStart(3, '0')}`.slice(0, 26).padEnd(26, '0');

const pubs: string[] = [];
const cuentas: string[] = [];
afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('publicacion').delete().in('id', pubs);
  await sb.from('cuenta_social').delete().in('id', cuentas);
});

const pub = (cuenta: string, extra: Record<string, unknown> = {}) => {
  const id = nuevoId('01JPUBP');
  pubs.push(id);
  return {
    id,
    cliente_id: HUGO,
    cuenta_social_id: cuenta,
    persona_id: ID.lucia,
    version_id: nuevoId('01JVERP'),
    huella_dhash: '0123456789abcdef',
    tipo: 'feed',
    estado: 'pendiente',
    publicada_en: enDias(0.1),
    ...extra,
  };
};

describe('hallazgo 1 · el clipper publica solo en su cuenta o en una compartida', () => {
  it('lucía (clipper con check) no crea una publicación en la cuenta privada de Mateo', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('publicacion').insert(pub(CUENTA_MATEO))).error?.code).toBe('42501');
  });

  it('sí en la suya y en la compartida', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('publicacion').insert(pub(CUENTA_LUCIA))).error).toBeNull();
    expect((await lucia.from('publicacion').insert(pub(OFICIAL))).error).toBeNull();
  });

  it('una fecha a 2 años se rechaza con authenticated; el servicio sí la escribe', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('publicacion').insert(pub(CUENTA_LUCIA, { publicada_en: enDias(730) }))).error?.code).toBe('22023');
    const ok = pub(CUENTA_LUCIA, { publicada_en: enDias(50) });
    expect((await lucia.from('publicacion').insert(ok)).error).toBeNull();
    // Tampoco moviéndola después con un update.
    expect((await lucia.from('publicacion').update({ publicada_en: enDias(730) }).eq('id', ok.id)).error?.code).toBe('22023');
    expect((await clienteServicio().from('publicacion').insert(pub(CUENTA_LUCIA, { publicada_en: enDias(730) }))).error).toBeNull();
  });
});

describe('hallazgo 20 y M2 · con otro cliente no se cruza (ni por red + usuario ni por id de Zernio)', () => {
  const sufijo = `${ahora}`.slice(-8);
  const PROPIA = `01JCPROPIAHUGO${sufijo}`.padEnd(25, '0');
  const AJENA = `01JCAJENACRIS0${sufijo}`.padEnd(25, '0');
  const PUB_AJENA = `01JPAJENA0000${sufijo}`.padEnd(26, '0');

  beforeAll(async () => {
    const sb = clienteServicio();
    // Mateo (clipper) da de alta en Hugo, compartida, el usuario de una marca que tiene otro cliente.
    const c = await sb.from('cuenta_social').insert([
      { id: PROPIA, cliente_id: HUGO, red: 'instagram', usuario: `marca${sufijo}`, clipper_id: null, compartida: true },
      { id: AJENA, cliente_id: CRIS, red: 'instagram', usuario: `MARCA${sufijo}`, clipper_id: ID.ana, compartida: false },
    ]);
    if (c.error) throw new Error(c.error.message);
    cuentas.push(PROPIA, AJENA);
    const p = await sb.from('publicacion').insert({
      id: PUB_AJENA, cliente_id: CRIS, cuenta_social_id: AJENA, persona_id: ID.ana, version_id: 'v-ajena',
      huella_dhash: 'ajena', tipo: 'feed', estado: 'publicada', publicada_en: enDias(-1),
    });
    if (p.error) throw new Error(p.error.message);
    pubs.push(PUB_AJENA);
  });

  const ver = async (fn: string) => {
    const mateo = await entrarComo('mateo@prueba.local');
    const r = await mateo.rpc(fn, { cuenta: PROPIA, desde: enDias(-30) });
    if (r.error) throw new Error(r.error.message);
    return (r.data as { id: string }[]).map((f) => f.id);
  };

  it('sin zernio_cuenta_id, ni publicaciones_de_cuenta ni _con_feed dan las del otro cliente', async () => {
    expect(await ver('publicaciones_de_cuenta')).not.toContain(PUB_AJENA);
    expect(await ver('publicaciones_de_cuenta_con_feed')).not.toContain(PUB_AJENA);
  });

  it('con zernio_cuenta_id solo en la propia, tampoco: de otro cliente cruza solo por el mismo id (M2, 20261231000800)', async () => {
    expect((await clienteServicio().from('cuenta_social').update({ zernio_cuenta_id: `zc-propia-${sufijo}` }).eq('id', PROPIA)).error).toBeNull();
    expect(await ver('publicaciones_de_cuenta')).not.toContain(PUB_AJENA);
    expect(await ver('publicaciones_de_cuenta_con_feed')).not.toContain(PUB_AJENA);
  });

  it('ni con el mismo zernio_cuenta_id en las dos: de otro cliente no cruza nunca (el id es texto libre, 20261231000900)', async () => {
    expect((await clienteServicio().from('cuenta_social').update({ zernio_cuenta_id: `zc-propia-${sufijo}` }).eq('id', AJENA)).error).toBeNull();
    expect(await ver('publicaciones_de_cuenta')).not.toContain(PUB_AJENA);
    expect(await ver('publicaciones_de_cuenta_con_feed')).not.toContain(PUB_AJENA);
  });
});
