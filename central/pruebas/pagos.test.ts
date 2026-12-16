// F5b (A7): metas diarias, pagos por clipper y mes, y Ajustes globales. Llaman al servidor sin la app.
// Pago = vistas ganadas en el mes (última lectura del mes − última anterior al mes) × tarifa por 1.000 del mes.
// Review Focus 4: un mes cerrado no cambia nunca; el mes abierto usa la tarifa vigente.
// Decisión del dueño (15-dic, B2): cuentan solo `feed` y, con trials_cuentan_pago, `trial`. Fijados y carruseles no.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  ana: '00000000-0000-4000-a000-000000000007',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const CUENTA_ANA = '01JCUENTACRISANA00000000';
const NOV = '2026-11-01';
const DIC = '2026-12-01';

const sufijo = `${Date.now()}`.slice(-8);
const id = (p: string) => `${p}${sufijo}`.padEnd(26, '0').slice(0, 26);
const PUB = {
  mateoFeed: id('01JPAGOMF'), mateoTrial: id('01JPAGOMT'), luciaFeed: id('01JPAGOLF'), anaTrial: id('01JPAGOAT'),
  mateoFijado: id('01JPAGOMX'), mateoCarrusel: id('01JPAGOMC'),
};
const EVENTOS = [id('01JPAGOEV1'), id('01JPAGOEV2'), id('01JPAGOEV3')];
// D2: eventos de mateo sembrados como los manda la app (bandeja.ts): «subido» con el id de la publicación y «editado»
// con el id del trabajo de versiones.
const EVENTOS_MATEO = { subido1: id('01JPAGOMS1'), subido2: id('01JPAGOMS2'), editado1: id('01JPAGOME1'), editado2: id('01JPAGOME2') };

function publicacion(pid: string, cliente: string, cuenta: string, persona: string, tipo: string, publicada_en: string) {
  return { id: pid, cliente_id: cliente, cuenta_social_id: cuenta, persona_id: persona, version_id: pid, huella_dhash: '0123456789abcdef', tipo, estado: 'publicada', publicada_en };
}
function lectura(pid: string, n: number, leida_en: string, vistas: number) {
  return { id: `${pid.slice(0, 24)}M${n}`, publicacion_id: pid, leida_en, vistas };
}

async function fila(cliente: string, clipper: string, mes: string) {
  const { data, error } = await clienteServicio()
    .from('pago_mes')
    .select('vistas, publicaciones, tarifa_por_mil, importe, estado')
    .eq('cliente_id', cliente)
    .eq('clipper_id', clipper)
    .eq('mes', mes)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { vistas: number; publicaciones: number; tarifa_por_mil: number; importe: number; estado: string } | null;
}

// Publicaciones de mateo en Hugo de esos tipos publicadas en diciembre (la semilla publica un trial «hoy»).
async function delMesDeMateo(tipos: string[]) {
  const { count, error } = await clienteServicio()
    .from('publicacion')
    .select('id', { count: 'exact', head: true })
    .eq('cliente_id', HUGO).eq('persona_id', ID.mateo).in('tipo', tipos).is('eliminado_en', null)
    .gte('publicada_en', '2026-12-01T00:00:00Z').lt('publicada_en', '2027-01-01T00:00:00Z');
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function ajustar(cambios: Record<string, unknown>) {
  const { error } = await clienteServicio().from('ajuste_global').update(cambios).eq('id', 'global');
  if (error) throw new Error(error.message);
}

beforeAll(async () => {
  const sb = clienteServicio();
  const hoy = new Date().toISOString();
  const r1 = await sb.from('publicacion').insert([
    publicacion(PUB.mateoFeed, HUGO, CUENTA_MATEO, ID.mateo, 'feed', '2026-11-10T12:00:00Z'),
    publicacion(PUB.mateoTrial, HUGO, CUENTA_MATEO, ID.mateo, 'trial', '2026-12-05T12:00:00Z'),
    publicacion(PUB.luciaFeed, HUGO, CUENTA_LUCIA, ID.lucia, 'feed', '2026-11-15T12:00:00Z'),
    publicacion(PUB.anaTrial, CRIS, CUENTA_ANA, ID.ana, 'trial', hoy),
    publicacion(PUB.mateoFijado, HUGO, CUENTA_MATEO, ID.mateo, 'fijado', '2026-11-12T12:00:00Z'),
    publicacion(PUB.mateoCarrusel, HUGO, CUENTA_MATEO, ID.mateo, 'carrusel', '2026-12-08T12:00:00Z'),
  ]);
  if (r1.error) throw new Error(r1.error.message);
  const r2 = await sb.from('metrica').insert([
    lectura(PUB.mateoFeed, 1, '2026-11-30T12:00:00Z', 1000),
    lectura(PUB.mateoFeed, 2, '2026-12-10T12:00:00Z', 2000),
    lectura(PUB.mateoFeed, 3, '2026-12-31T12:00:00Z', 4000),
    lectura(PUB.mateoTrial, 1, '2026-12-20T12:00:00Z', 500),
    lectura(PUB.luciaFeed, 1, '2026-11-20T12:00:00Z', 2000),
    lectura(PUB.luciaFeed, 2, '2026-12-10T12:00:00Z', 2500),
    lectura(PUB.mateoFijado, 1, '2026-11-30T12:00:00Z', 100),
    lectura(PUB.mateoFijado, 2, '2026-12-20T12:00:00Z', 800),
    lectura(PUB.mateoCarrusel, 1, '2026-12-20T12:00:00Z', 300),
  ]);
  if (r2.error) throw new Error(r2.error.message);
  await ajustar({ tarifa_por_mil: 1, trials_cuentan_pago: true });
});

afterAll(async () => {
  const sb = clienteServicio();
  await sb.from('pago_mes').delete().in('mes', [NOV, DIC]);
  // cerrar_mes apunta el cierre (C7): se quita para que la prueba se pueda repetir sin db reset.
  await sb.from('mes_cerrado').delete().in('mes', [NOV, DIC]);
  await sb.from('publicacion').delete().in('id', Object.values(PUB));
  await sb.from('evento_clip').delete().in('id', [...EVENTOS, ...Object.values(EVENTOS_MATEO)]);
  await ajustar({ tarifa_por_mil: 1, trials_cuentan_pago: true, umbral_pegando: 10000 });
});

describe('calcular_pagos: vistas ganadas en el mes', () => {
  it('una publicación de noviembre con 1.000 al 30-nov y 4.000 al 31-dic paga 3.000 en diciembre', async () => {
    await ajustar({ trials_cuentan_pago: false });
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('calcular_pagos', { mes: DIC })).error).toBeNull();
    expect(await fila(HUGO, ID.mateo, DIC)).toMatchObject({ vistas: 3000, tarifa_por_mil: 1, importe: 3, estado: 'abierto' });
  });

  it('con trials_cuentan_pago = true también cuentan los Trial Reels (feed + trials)', async () => {
    await ajustar({ trials_cuentan_pago: true });
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('calcular_pagos', { mes: DIC })).error).toBeNull();
    expect(await fila(HUGO, ID.mateo, DIC)).toMatchObject({ vistas: 3500, importe: 3.5 });
  });

  it('con trials_cuentan_pago = false los trials no cuentan', async () => {
    await ajustar({ trials_cuentan_pago: false });
    const luis = await entrarComo('luis@prueba.local');
    await luis.rpc('calcular_pagos', { mes: DIC });
    expect((await fila(HUGO, ID.mateo, DIC))!.vistas).toBe(3000);
    await ajustar({ trials_cuentan_pago: true });
  });

  it('un fijado y un carrusel con vistas ganadas en el mes no suman al pago (ni a publicaciones); el feed sí', async () => {
    await ajustar({ trials_cuentan_pago: false });
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('calcular_pagos', { mes: DIC })).error).toBeNull();
    // Diciembre de mateo: feed 4000 − 1000 = 3000; fijado (+700) y carrusel (+300) fuera; trial fuera con el ajuste a false.
    expect(await fila(HUGO, ID.mateo, DIC)).toMatchObject({ vistas: 3000, importe: 3, publicaciones: await delMesDeMateo(['feed']) });
    // Noviembre: solo la primera lectura del feed (1000); la del fijado (100) no cuenta.
    await luis.rpc('calcular_pagos', { mes: NOV });
    expect(await fila(HUGO, ID.mateo, NOV)).toMatchObject({ vistas: 1000, publicaciones: 1 });
    await ajustar({ trials_cuentan_pago: true });
  });

  it('con trials_cuentan_pago = true cuentan feed + trial, pero fijado y carrusel siguen fuera', async () => {
    await ajustar({ trials_cuentan_pago: true });
    const luis = await entrarComo('luis@prueba.local');
    await luis.rpc('calcular_pagos', { mes: DIC });
    expect(await fila(HUGO, ID.mateo, DIC)).toMatchObject({ vistas: 3500, importe: 3.5, publicaciones: await delMesDeMateo(['feed', 'trial']) });
  });

  it('el primer mes cuenta desde 0 (sin lectura anterior)', async () => {
    const luis = await entrarComo('luis@prueba.local');
    await luis.rpc('calcular_pagos', { mes: NOV });
    expect(await fila(HUGO, ID.lucia, NOV)).toMatchObject({ vistas: 2000, importe: 2 });
    expect((await fila(HUGO, ID.mateo, NOV))!.vistas).toBe(1000);
  });
});

describe('cerrar_mes y la tarifa (Review Focus 4)', () => {
  it('director no cierra: 42501', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    expect((await navarro.rpc('cerrar_mes', { mes: NOV })).error?.code).toBe('42501');
  });

  it('no se cierra un mes que no ha acabado: 22023', async () => {
    const luis = await entrarComo('luis@prueba.local');
    const esteMes = new Date().toISOString().slice(0, 7) + '-01';
    expect((await luis.rpc('cerrar_mes', { mes: esteMes })).error?.code).toBe('22023');
  });

  it('cambiar la tarifa tras cerrar no cambia ese mes; el siguiente usa la nueva', async () => {
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('cerrar_mes', { mes: NOV })).error).toBeNull();
    expect(await fila(HUGO, ID.lucia, NOV)).toMatchObject({ vistas: 2000, tarifa_por_mil: 1, importe: 2, estado: 'cerrado' });

    const fernando = await entrarComo('fernando@prueba.local');
    const { error } = await fernando.from('ajuste_global').update({ tarifa_por_mil: 2 }).eq('id', 'global');
    expect(error).toBeNull();

    // Una lectura nueva de noviembre que llega tarde tampoco cambia el mes cerrado.
    await clienteServicio().from('metrica').insert(lectura(PUB.luciaFeed, 3, '2026-11-29T12:00:00Z', 2200));
    await luis.rpc('calcular_pagos', { mes: NOV });
    expect(await fila(HUGO, ID.lucia, NOV)).toMatchObject({ vistas: 2000, tarifa_por_mil: 1, importe: 2, estado: 'cerrado' });

    await luis.rpc('calcular_pagos', { mes: DIC });
    // C7: la lectura tardía cuenta en el mes en que llega (no en diciembre si llega en otro mes), así que no es la base
    // de diciembre. Diciembre de lucia: 2500 − 2000 (lo pagado en noviembre) = 500. Antes salía 300: los 200 de la
    // lectura tardía no se pagaban nunca. T6·9 (20261218001700): la tarifa cambiada en diciembre vale desde enero, así
    // que diciembre sigue a 1 por mil: 500 × 1 / 1000.
    expect(await fila(HUGO, ID.lucia, DIC)).toMatchObject({ vistas: 500, tarifa_por_mil: 1, importe: 0.5, estado: 'abierto' });
    await ajustar({ tarifa_por_mil: 1 });
  });

  it('marcar_pagado: solo superadmin o admin, y solo un mes cerrado', async () => {
    const { data } = await clienteServicio().from('pago_mes').select('id, clipper_id, mes').eq('cliente_id', HUGO).in('mes', [NOV, DIC]);
    const filas = data as { id: string; clipper_id: string; mes: string }[];
    const nov = filas.find((f) => f.clipper_id === ID.lucia && f.mes === NOV)!;
    const dic = filas.find((f) => f.clipper_id === ID.lucia && f.mes === DIC)!;
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.rpc('marcar_pagado', { pago: nov.id })).error?.code).toBe('42501');
    const luis = await entrarComo('luis@prueba.local');
    expect((await luis.rpc('marcar_pagado', { pago: dic.id })).error?.code).toBe('22023');
    expect((await luis.rpc('marcar_pagado', { pago: nov.id })).error).toBeNull();
    expect((await fila(HUGO, ID.lucia, NOV))!.estado).toBe('pagado');
  });
});

describe('pago_mes: quién lo ve', () => {
  it('mateo solo ve su fila', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const { data, error } = await mateo.from('pago_mes').select('clipper_id').in('mes', [NOV, DIC]);
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(0);
    expect(new Set(data!.map((f) => f.clipper_id))).toEqual(new Set([ID.mateo]));
  });

  it('el director ve las de su cliente; hugo (usuario) no ve ninguna', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    const { data } = await navarro.from('pago_mes').select('clipper_id').eq('cliente_id', HUGO).eq('mes', NOV);
    expect(new Set(data!.map((f) => f.clipper_id))).toEqual(new Set([ID.mateo, ID.lucia]));
    const hugo = await entrarComo('hugo@prueba.local');
    expect((await hugo.from('pago_mes').select('id')).data).toEqual([]);
  });

  it('nadie escribe pago_mes a mano (solo por las funciones)', async () => {
    const luis = await entrarComo('luis@prueba.local');
    const { data } = await luis.from('pago_mes').update({ importe: 999 }).eq('cliente_id', HUGO).select('id');
    expect(data ?? []).toEqual([]);
    const { error } = await luis.from('pago_mes').insert({ cliente_id: HUGO, clipper_id: ID.mateo, mes: '2026-10-01', vistas: 1, tarifa_por_mil: 1, importe: 1, estado: 'abierto' });
    expect(error).not.toBeNull();
  });
});

describe('metas_hoy', () => {
  it('cuenta los clips editados hoy (sin repetir clip) y los Trial Reels de hoy', async () => {
    const ana = await entrarComo('ana@prueba.local');
    const antes = (await ana.rpc('metas_hoy', { persona: ID.ana })).data![0];
    const { error } = await clienteServicio().from('evento_clip').insert([
      { id: EVENTOS[0], cliente_id: CRIS, persona_id: ID.ana, clip_id: `c1${sufijo}`, tipo: 'editado' },
      { id: EVENTOS[1], cliente_id: CRIS, persona_id: ID.ana, clip_id: `c1${sufijo}`, tipo: 'editado' },
      { id: EVENTOS[2], cliente_id: CRIS, persona_id: ID.ana, clip_id: `c2${sufijo}`, tipo: 'editado' },
    ]);
    expect(error).toBeNull();
    const { data, error: e2 } = await ana.rpc('metas_hoy', { persona: ID.ana });
    expect(e2).toBeNull();
    expect(data![0]).toEqual({ clips: antes.clips + 2, trials: antes.trials, meta_clips: 5, meta_trials: 10 });
    expect(antes.trials).toBeGreaterThanOrEqual(1); // su Trial Reel de hoy
  });

  // D2: «Clips hoy» salía 0/5 tras sembrar 2 eventos «subido». Es lo esperado: el clip de la meta diaria es «un clip
  // con sus versiones generadas ese día» (spec 002, decisión del diseñador), que la app manda como «editado» al acabar
  // una pasada de versiones (alTerminarVersiones). «subido» (alQuedarPublicada) va a los KPIs, no a la meta de clips.
  it('para mateo, con la zona del navegador, «subido» no suma a la meta de clips y «editado» sí', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const zona = 'Europe/Madrid';
    const antes = (await mateo.rpc('metas_hoy', { persona: ID.mateo, zona })).data![0];
    const sb = clienteServicio();
    const ev = (eid: string, clip: string, tipo: 'subido' | 'editado') =>
      ({ id: eid, cliente_id: HUGO, persona_id: ID.mateo, clip_id: `${clip}${sufijo}`, tipo, ocurrido_en: new Date().toISOString() });
    expect((await sb.from('evento_clip').insert([
      ev(EVENTOS_MATEO.subido1, 'm1', 'subido'), ev(EVENTOS_MATEO.subido2, 'm2', 'subido'),
    ])).error).toBeNull();
    const trasSubir = (await mateo.rpc('metas_hoy', { persona: ID.mateo, zona })).data![0];
    expect(trasSubir.clips).toBe(antes.clips);
    expect((await sb.from('evento_clip').insert([
      ev(EVENTOS_MATEO.editado1, 'm1', 'editado'), ev(EVENTOS_MATEO.editado2, 'm2', 'editado'),
    ])).error).toBeNull();
    const { data, error } = await mateo.rpc('metas_hoy', { persona: ID.mateo, zona });
    expect(error).toBeNull();
    expect(data![0].clips).toBe(antes.clips + 2);
  });

  it('otro clipper no lee las metas ajenas; el superadmin sí', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.rpc('metas_hoy', { persona: ID.ana })).error?.code).toBe('42501');
    const fernando = await entrarComo('fernando@prueba.local');
    expect((await fernando.rpc('metas_hoy', { persona: ID.ana })).error).toBeNull();
  });
});

describe('Ajustes globales', () => {
  it('solo el superadmin los edita', async () => {
    for (const email of ['luis@prueba.local', 'mateo@prueba.local']) {
      const sb = await entrarComo(email);
      const { data } = await sb.from('ajuste_global').update({ umbral_pegando: 1 }).eq('id', 'global').select('id');
      expect(data ?? []).toEqual([]);
    }
    const fernando = await entrarComo('fernando@prueba.local');
    const { data } = await fernando.from('ajuste_global').update({ umbral_pegando: 20000 }).eq('id', 'global').select('umbral_pegando');
    expect(data).toEqual([{ umbral_pegando: 20000 }]);
  });

  it('valores fuera de rango se rechazan', async () => {
    const fernando = await entrarComo('fernando@prueba.local');
    expect((await fernando.from('ajuste_global').update({ tarifa_por_mil: -1 }).eq('id', 'global')).error).not.toBeNull();
    expect((await fernando.from('ajuste_global').update({ ubicacion_modo: 'otra' }).eq('id', 'global')).error).not.toBeNull();
  });
});
