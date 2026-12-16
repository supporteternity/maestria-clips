// C4 (auditoría del plan v2, 16-dic tarde): en modo de ubicación 'global' el central guarda CUÁL es la ubicación global
// en `ajuste_global.ubicacion_global` (jsonb, el mismo formato que `cuenta_social.ubicacion`). La lee cualquiera con
// sesión; la cambia solo quien cambia `ajuste_global` (el superadmin, RLS ajuste_global_editar).
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo } from './ayuda.ts';

const NEWARK = { id: 'U-NEWARK', ciudad: 'Newark', estado: 'New Jersey', pais: 'Estados Unidos', codigo: 'US', latitud: 40.7357, longitud: -74.1724 };

async function poner(valor: unknown) {
  const fernando = await entrarComo('fernando@prueba.local');
  return fernando.from('ajuste_global').update({ ubicacion_global: valor }).eq('id', 'global').select('ubicacion_global');
}

afterAll(async () => {
  await clienteServicio().from('ajuste_global').update({ ubicacion_global: null, ubicacion_modo: 'por_cuenta' }).eq('id', 'global');
});

describe('ajuste_global.ubicacion_global', () => {
  it('empieza vacía y la lee cualquiera con sesión', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const { data, error } = await mateo.from('ajuste_global').select('ubicacion_global').eq('id', 'global').single();
    expect(error).toBeNull();
    expect(data).toEqual({ ubicacion_global: null });
  });

  it('el superadmin la guarda con el formato de cuenta_social.ubicacion y la puede quitar', async () => {
    const r = await poner(NEWARK);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ ubicacion_global: NEWARK }]);
    const sin = await poner(null);
    expect(sin.data).toEqual([{ ubicacion_global: null }]);
  });

  it('nadie más la cambia (la RLS no devuelve filas)', async () => {
    for (const email of ['hugo@prueba.local', 'luis@prueba.local', 'mateo@prueba.local']) {
      const sb = await entrarComo(email);
      const { data } = await sb.from('ajuste_global').update({ ubicacion_global: NEWARK }).eq('id', 'global').select('id');
      expect(data ?? []).toEqual([]);
    }
    const { data } = await clienteServicio().from('ajuste_global').select('ubicacion_global').eq('id', 'global').single();
    expect(data).toEqual({ ubicacion_global: null });
  });

  it('rechaza lo que no es una ubicación: sin ciudad o país, coordenadas fuera de rango o no objeto', async () => {
    const malas: unknown[] = [
      'Newark',
      [NEWARK],
      { ...NEWARK, ciudad: '' },
      { ...NEWARK, pais: undefined },
      { ...NEWARK, latitud: 91 },
      { ...NEWARK, longitud: -181 },
      { ...NEWARK, latitud: '40' },
    ];
    for (const m of malas) expect((await poner(m)).error, JSON.stringify(m)).not.toBeNull();
  });
});
