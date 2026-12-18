// T6 · seguridad y reglas del central (auditoría del 16-dic, hallazgo 1 y secciones 3 y 5). Llaman al servidor sin la
// app: la RLS, los disparadores y las funciones son la barrera que vale.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/seguridad.test.ts"
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  fernando: '00000000-0000-4000-a000-000000000001',
  luis: '00000000-0000-4000-a000-000000000002',
  navarro: '00000000-0000-4000-a000-000000000003',
  coord: '00000000-0000-4000-a000-000000000004',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
  hugo: '00000000-0000-4000-a000-000000000008',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const CUENTA_OFICIAL = '01JCUENTAHUGOOFICIAL00000';
const CUENTA_ANA = '01JCUENTACRISANA00000000';

const HORA = 3_600_000;
const ahora = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const hace = (h: number) => iso(ahora - h * HORA);

let n = 0;
// El contador con 3 cifras: con «1» y «10» seguidos de ceros saldría el mismo id.
const nuevoId = (prefijo: string) => `${prefijo}${ahora}${String(++n).padStart(3, '0')}`.slice(0, 26).padEnd(26, '0');

const creados: { tabla: string; id: string }[] = [];
async function crear(tabla: string, fila: Record<string, unknown>): Promise<string> {
  const id = (fila.id as string) ?? nuevoId('01JT6');
  const { error } = await clienteServicio().from(tabla).insert({ ...fila, id });
  if (error) throw new Error(`${tabla}: ${error.message}`);
  creados.push({ tabla, id });
  return id;
}

function pub(persona: string, cuenta: string, tipo: string, extra: Record<string, unknown> = {}) {
  return {
    cliente_id: HUGO,
    cuenta_social_id: cuenta,
    persona_id: persona,
    version_id: nuevoId('01JVT6'),
    huella_dhash: '0123456789abcdef',
    tipo,
    estado: 'publicada',
    publicada_en: hace(2),
    ...extra,
  };
}

afterAll(async () => {
  const sb = clienteServicio();
  for (const { tabla, id } of creados.reverse()) await sb.from(tabla).delete().eq('id', id);
});

describe('1 · métricas: solo las escribe el servicio', () => {
  it('el clipper no inserta ni cambia métricas de su publicación (no infla su pago)', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const base = { publicacion_id: '01JPUBHUGOMATEO000000000', leida_en: iso(ahora), vistas: 999999, likes: 0, comentarios: 0, compartidos: 0 };
    expect((await mateo.from('metrica').insert({ ...base, id: nuevoId('01JMETT6M') })).error).not.toBeNull();
    const deServicio = await crear('metrica', { ...base, vistas: 10 });
    const r = await mateo.from('metrica').update({ vistas: 999999 }).eq('id', deServicio).select('id');
    expect(r.data ?? []).toEqual([]);
    const { data } = await clienteServicio().from('metrica').select('vistas').eq('id', deServicio).single();
    expect(data!.vistas).toBe(10);
    // Y el upsert de la bandeja tampoco.
    expect((await mateo.from('metrica').upsert({ ...base, id: deServicio })).error).not.toBeNull();
  });

  it('el superadmin sube las métricas de la v1 de SUS publicaciones (migrar-v1), no las de otro', async () => {
    const pubFernando = await crear('publicacion', pub(ID.fernando, CUENTA_OFICIAL, 'feed'));
    const fernando = await entrarComo('fernando@prueba.local');
    const id = nuevoId('01JMETT6C');
    const fila = { id, publicacion_id: pubFernando, leida_en: hace(1), vistas: 50, likes: 1, comentarios: 0, compartidos: 0 };
    expect((await fernando.from('metrica').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'metrica', id });
    // Repetir el upsert (reintento de la bandeja) no falla.
    expect((await fernando.from('metrica').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    const ajena = { ...fila, id: nuevoId('01JMETT6X'), publicacion_id: '01JPUBHUGOMATEO000000000' };
    expect((await fernando.from('metrica').insert(ajena)).error).not.toBeNull();
  });
});

describe('2 · publicacion: columnas protegidas', () => {
  it('lucía (con check) publica, y repetir el mismo upsert no falla', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const id = nuevoId('01JPUBT6L');
    const fila = { ...pub(ID.lucia, CUENTA_LUCIA, 'feed'), id };
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'publicacion', id });
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    // S2-2 (20261224000100): de un clipper queda pendiente hasta que metricas-hora la confirma en Zernio (servicio).
    expect((await clienteServicio().from('publicacion').update({ estado: 'publicada' }).eq('id', id)).error).toBeNull();
    // Cambiar tipo o cuenta: no. Otra hora u otro estado: se queda como estaba. Un estado inventado: no.
    expect((await lucia.from('publicacion').upsert({ ...fila, tipo: 'trial' }, { onConflict: 'id' })).error).not.toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...fila, publicada_en: hace(500) }, { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...fila, estado: 'fallida' }, { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...fila, estado: 'x' }, { onConflict: 'id' })).error).not.toBeNull();
    expect((await lucia.from('publicacion').update({ cuenta_social_id: CUENTA_OFICIAL }).eq('id', id)).error).not.toBeNull();
    const { data } = await clienteServicio().from('publicacion').select('tipo, estado, cuenta_social_id, publicada_en').eq('id', id).single();
    expect(data).toMatchObject({ tipo: 'feed', estado: 'publicada', cuenta_social_id: CUENTA_LUCIA });
    expect(Date.parse(data!.publicada_en)).toBe(Date.parse(fila.publicada_en));
    // S2-1: borrarla ya publicada, no (era la puerta para volver a insertar el mismo post y cobrarlo otra vez).
    expect((await lucia.from('publicacion').upsert({ ...fila, eliminado_en: iso(ahora) }, { onConflict: 'id' })).error?.code).toBe('42501');
  });

  it('una pendiente recibe su hora real y su post (lo que hace la app al saberlo de Zernio; publicada la pone metricas-hora)', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const id = nuevoId('01JPUBT6P');
    const fila = { ...pub(ID.lucia, CUENTA_LUCIA, 'trial'), id, estado: 'pendiente', publicada_en: null };
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'publicacion', id });
    const hecha = { ...fila, estado: 'publicada', publicada_en: hace(1), zernio_post_id: 'post-t6' };
    expect((await lucia.from('publicacion').upsert(hecha, { onConflict: 'id' })).error).toBeNull();
  });

  it('no se crea ya pasada al feed ni en una cuenta de otro cliente', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const alFeed = { ...pub(ID.lucia, CUENTA_LUCIA, 'trial'), id: nuevoId('01JPUBT6F'), al_feed_en: iso(ahora) };
    expect((await lucia.from('publicacion').insert(alFeed)).error).not.toBeNull();
    const ajena = { ...pub(ID.lucia, CUENTA_ANA, 'feed'), id: nuevoId('01JPUBT6A') };
    expect((await lucia.from('publicacion').insert(ajena)).error).not.toBeNull();
  });
});

describe('3 · el admin de clippers solo ve a SUS clippers', () => {
  let pubMateo = '';
  let pubLucia = '';
  const mes = new Date(ahora).toISOString().slice(0, 7) + '-01';

  beforeAll(async () => {
    const sb = clienteServicio();
    // Lucía deja de ser de coord (vuelve a serlo al acabar): mateo sigue siendo suyo.
    const r = await sb.from('membresia').update({ responsable_id: null }).eq('id', '01JMEMBLUCIA0000000000000');
    if (r.error) throw new Error(r.error.message);
    pubMateo = await crear('publicacion', pub(ID.mateo, CUENTA_MATEO, 'feed', { publicada_en: hace(3) }));
    pubLucia = await crear('publicacion', pub(ID.lucia, CUENTA_LUCIA, 'feed', { publicada_en: hace(3) }));
    for (const [p, vistas] of [[pubMateo, 700], [pubLucia, 9000]] as const) {
      await crear('metrica', { publicacion_id: p, leida_en: hace(1), vistas, likes: 0, comentarios: 0, compartidos: 0 });
    }
    await crear('evento_clip', { cliente_id: HUGO, persona_id: ID.lucia, clip_id: nuevoId('clip'), tipo: 'editado', ocurrido_en: hace(1) });
    await crear('evento_clip', { cliente_id: HUGO, persona_id: ID.mateo, clip_id: nuevoId('clip'), tipo: 'editado', ocurrido_en: hace(1) });
  });

  afterAll(async () => {
    const sb = clienteServicio();
    await sb.from('membresia').update({ responsable_id: ID.coord }).eq('id', '01JMEMBLUCIA0000000000000');
    await sb.from('pago_mes').delete().eq('cliente_id', HUGO).eq('mes', mes);
  });

  it('publicaciones, métricas y eventos: los de mateo sí, los de lucía no', async () => {
    const coord = await entrarComo('coord@prueba.local');
    const pubs = ((await coord.from('publicacion').select('id, persona_id')).data ?? []) as { persona_id: string }[];
    expect(pubs.length).toBeGreaterThan(0);
    expect(new Set(pubs.map((p) => p.persona_id))).toEqual(new Set([ID.mateo]));
    const mets = ((await coord.from('metrica').select('publicacion_id').in('publicacion_id', [pubMateo, pubLucia])).data ?? []) as { publicacion_id: string }[];
    expect(mets.map((m) => m.publicacion_id)).toEqual([pubMateo]);
    const evs = ((await coord.from('evento_clip').select('persona_id').eq('cliente_id', HUGO)).data ?? []) as { persona_id: string }[];
    expect(new Set(evs.map((e) => e.persona_id))).toEqual(new Set([ID.mateo]));
    // El director sigue viendo todo el cliente.
    const navarro = await entrarComo('navarro@prueba.local');
    const deP = ((await navarro.from('publicacion').select('persona_id')).data ?? []) as { persona_id: string }[];
    expect(deP.map((p) => p.persona_id)).toEqual(expect.arrayContaining([ID.mateo, ID.lucia]));
  });

  it('metricas_por, kpis y vistas_por_dia cuentan solo a sus clippers', async () => {
    const coord = await entrarComo('coord@prueba.local');
    const desde = hace(24);
    const hasta = iso(ahora + 60_000);
    const por = await coord.rpc('metricas_por', { cliente: HUGO, desde, hasta, por: 'clipper' });
    expect(por.error).toBeNull();
    expect((por.data as { clave: string }[]).map((f) => f.clave)).toEqual([ID.mateo]);
    const k = await coord.rpc('kpis', { cliente: HUGO, desde, hasta });
    expect(k.error).toBeNull();
    const kp = await (await entrarComo('navarro@prueba.local')).rpc('kpis', { cliente: HUGO, desde, hasta });
    expect(Number((k.data as { vistas: number }[])[0].vistas)).toBeLessThan(Number((kp.data as { vistas: number }[])[0].vistas));
    const pd = await coord.rpc('vistas_por_dia', { cliente: HUGO, cortes: [desde, hasta], solo_trial: false });
    const pp = await (await entrarComo('navarro@prueba.local')).rpc('vistas_por_dia', { cliente: HUGO, cortes: [desde, hasta], solo_trial: false });
    expect(pd.error).toBeNull();
    expect(Number((pp.data as { vistas: number }[])[0].vistas) - Number((pd.data as { vistas: number }[])[0].vistas)).toBeGreaterThanOrEqual(9000);
  });

  it('pagos: calcular_pagos solo escribe los de sus clippers y pago_mes solo enseña esos', async () => {
    const sb = clienteServicio();
    await sb.from('pago_mes').delete().eq('cliente_id', HUGO).eq('mes', mes);
    const coord = await entrarComo('coord@prueba.local');
    expect((await coord.rpc('calcular_pagos', { mes })).error).toBeNull();
    const escritas = ((await sb.from('pago_mes').select('clipper_id').eq('cliente_id', HUGO).eq('mes', mes)).data ?? []) as { clipper_id: string }[];
    expect(escritas.map((f) => f.clipper_id)).toEqual([ID.mateo]);
    expect((await sb.rpc('calcular_pagos', { mes })).error).toBeNull();
    const vistas = ((await coord.from('pago_mes').select('clipper_id').eq('cliente_id', HUGO).eq('mes', mes)).data ?? []) as { clipper_id: string }[];
    expect(vistas.map((f) => f.clipper_id)).toEqual([ID.mateo]);
  });

  it('metas_hoy: las de mateo sí, las de lucía no', async () => {
    const coord = await entrarComo('coord@prueba.local');
    expect((await coord.rpc('metas_hoy', { persona: ID.mateo })).error).toBeNull();
    expect((await coord.rpc('metas_hoy', { persona: ID.lucia })).error?.code).toBe('42501');
  });
});

describe('4 · publicacion_crear: ni el admin de clippers ni el clipper en prueba, salvo encargo aprobado', () => {
  it('coord (admin de clippers) no publica', async () => {
    const coord = await entrarComo('coord@prueba.local');
    expect((await coord.from('publicacion').insert({ ...pub(ID.coord, CUENTA_OFICIAL, 'feed'), id: nuevoId('01JPUBT6K') })).error).not.toBeNull();
  });

  it('mateo (en prueba) no publica directo, ni con un encargo que se pide él mismo', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    const fila = { ...pub(ID.mateo, CUENTA_MATEO, 'trial'), id: nuevoId('01JPUBT6D') };
    expect((await mateo.from('publicacion').insert(fila)).error).not.toBeNull();
    const suyo = nuevoId('01JENCT6S');
    expect((await mateo.from('encargo').insert({
      id: suyo, cliente_id: HUGO, pedido_por: ID.mateo, ejecuta: ID.mateo, tipo: 'publicar',
      datos: { version_id: fila.version_id, cuenta_social_id: CUENTA_MATEO, tipo: 'trial' },
    })).error).toBeNull();
    creados.push({ tabla: 'encargo', id: suyo });
    expect((await mateo.from('publicacion').insert(fila)).error).not.toBeNull();
  });

  it('mateo publica lo que aprobó el director (aprobar_envio), y solo eso', async () => {
    const envio = await crear('envio_revision', {
      cliente_id: HUGO, clipper_id: ID.mateo, cuenta_social_id: CUENTA_MATEO, version_ids: [nuevoId('01JVT6E')],
      enlace_drive: 'https://drive.google.com/t6', tipo: 'trial',
    });
    const navarro = await entrarComo('navarro@prueba.local');
    const ap = await navarro.rpc('aprobar_envio', { envio });
    expect(ap.error).toBeNull();
    const encargos = ap.data as { id: string; datos: { version_id: string } }[];
    for (const e of encargos) creados.push({ tabla: 'encargo', id: e.id });
    const mateo = await entrarComo('mateo@prueba.local');
    const id = nuevoId('01JPUBT6E');
    const fila = { ...pub(ID.mateo, CUENTA_MATEO, 'trial'), id, version_id: encargos[0].datos.version_id, estado: 'pendiente', publicada_en: null };
    expect((await mateo.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'publicacion', id });
    // Cuando Zernio la da por publicada, el mismo upsert con la hora real.
    expect((await mateo.from('publicacion').upsert({ ...fila, estado: 'publicada', publicada_en: hace(1) }, { onConflict: 'id' })).error).toBeNull();
    // Otra cuenta, u otro tipo, no los aprobó nadie.
    expect((await mateo.from('publicacion').insert({ ...fila, id: nuevoId('01JPUBT6O'), cuenta_social_id: CUENTA_OFICIAL })).error).not.toBeNull();
    expect((await mateo.from('publicacion').insert({ ...fila, id: nuevoId('01JPUBT6T'), tipo: 'feed' })).error).not.toBeNull();
  });
});

describe('5 · pasar_al_feed', () => {
  let trial = '';
  beforeAll(async () => {
    trial = await crear('publicacion', pub(ID.lucia, CUENTA_LUCIA, 'trial', { publicada_en: hace(30) }));
  });

  it('ni el clipper, ni el admin de clippers, ni el usuario: 42501', async () => {
    for (const email of ['lucia@prueba.local', 'coord@prueba.local', 'hugo@prueba.local']) {
      const { error } = await (await entrarComo(email)).rpc('pasar_al_feed', { publicacion: trial });
      expect(error?.code, email).toBe('42501');
    }
  });

  it('el director lo pasa: queda al_feed_en y al_feed_por; repetir devuelve la misma hora', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    const r = await navarro.rpc('pasar_al_feed', { publicacion: trial });
    expect(r.error).toBeNull();
    const { data } = await clienteServicio().from('publicacion').select('tipo, al_feed_en, al_feed_por').eq('id', trial).single();
    expect(data!.tipo).toBe('trial');
    expect(data!.al_feed_por).toBe(ID.navarro);
    expect(Date.parse(r.data as string)).toBe(Date.parse(data!.al_feed_en as string));
    const otra = await (await entrarComo('luis@prueba.local')).rpc('pasar_al_feed', { publicacion: trial });
    expect(Date.parse(otra.data as string)).toBe(Date.parse(data!.al_feed_en as string));
  });

  it('el clipper no lo deshace con un upsert', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('publicacion').update({ al_feed_en: null }).eq('id', trial)).error).not.toBeNull();
  });

  it('publicaciones_de_cuenta_con_feed da al_feed_en (aviso 6:1)', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const { data, error } = await lucia.rpc('publicaciones_de_cuenta_con_feed', { cuenta: CUENTA_LUCIA, desde: hace(24 * 30) });
    expect(error).toBeNull();
    const f = (data as { id: string; tipo: string; al_feed_en: string | null }[]).find((x) => x.id === trial)!;
    expect(f.tipo).toBe('trial');
    expect(f.al_feed_en).not.toBeNull();
  });

  it('un reel de feed no se pasa al feed (22023); una que no existe, P0002', async () => {
    const feed = await crear('publicacion', pub(ID.lucia, CUENTA_LUCIA, 'feed'));
    const navarro = await entrarComo('navarro@prueba.local');
    expect((await navarro.rpc('pasar_al_feed', { publicacion: feed })).error?.code).toBe('22023');
    expect((await navarro.rpc('pasar_al_feed', { publicacion: 'NO-EXISTE' })).error?.code).toBe('P0002');
  });
});

describe('6 · solicitudes: cada uno las de SUS clientes', () => {
  const marca = `${ahora}`;
  afterAll(async () => {
    await clienteServicio().from('solicitud_acceso').delete().like('email', `%-t6-${marca}@prueba.local`);
  });

  it('el director de Hugo no ve las invitaciones de Fernando; el superadmin sí', async () => {
    const sb = clienteServicio();
    const deCris = nuevoId('01JSOLT6C');
    const deHugo = nuevoId('01JSOLT6J');
    await sb.from('solicitud_acceso').insert([
      { id: deCris, email: `c-t6-${marca}@prueba.local`, nombre: 'C', estado: 'aprobada', cliente_id: CRIS, rol: 'clipper' },
      { id: deHugo, email: `j-t6-${marca}@prueba.local`, nombre: 'J', estado: 'aprobada', cliente_id: HUGO, rol: 'clipper' },
    ]);
    const ver = async (email: string) =>
      (((await (await entrarComo(email)).from('solicitud_acceso').select('id').in('id', [deCris, deHugo])).data ?? []) as { id: string }[]).map((f) => f.id).sort();
    expect(await ver('navarro@prueba.local')).toEqual([deHugo]);
    expect(await ver('coord@prueba.local')).toEqual([deHugo]);
    expect(await ver('fernando@prueba.local')).toEqual([deCris, deHugo].sort());
  });

  it('una solicitud de Fernando no la rechaza el director de Hugo (42501); la de Hugo, sí', async () => {
    const sb = clienteServicio();
    const deCris = nuevoId('01JSOLT6R');
    const deHugo = nuevoId('01JSOLT6S');
    await sb.from('solicitud_acceso').insert([
      { id: deCris, email: `rc-t6-${marca}@prueba.local`, nombre: 'RC', cliente_id: CRIS },
      { id: deHugo, email: `rj-t6-${marca}@prueba.local`, nombre: 'RJ', cliente_id: HUGO },
    ]);
    const navarro = await entrarComo('navarro@prueba.local');
    expect((await navarro.rpc('rechazar_solicitud', { solicitud: deCris })).error?.code).toBe('42501');
    expect((await navarro.rpc('rechazar_solicitud', { solicitud: deHugo })).error).toBeNull();
  });
});

describe('7 · guardar_clave_zernio', () => {
  it('hugo (usuario) no guarda clave de Zernio: 42501', async () => {
    const hugo = await entrarComo('hugo@prueba.local');
    expect((await hugo.rpc('guardar_clave_zernio', { clave: 'zk_hugo' })).error?.code).toBe('42501');
    const { count } = await clienteServicio().from('conexion_zernio').select('id', { count: 'exact', head: true }).eq('persona_id', ID.hugo);
    expect(count).toBe(0);
  });
});

// 8 y 9 en un cliente propio de la prueba: así ninguna otra prueba les cambia los números.
describe('8 y 9 · «pegando» en 24 h y la tarifa del mes', () => {
  let cliente = '';
  let cuenta = '';
  const pubs: Record<string, string> = {};

  beforeAll(async () => {
    const sb = clienteServicio();
    cliente = await crear('cliente', { nombre: 'T6 pegando' });
    cuenta = await crear('cuenta_social', { cliente_id: cliente, red: 'instagram', usuario: `t6-${ahora}`, clipper_id: ID.lucia });
    await crear('membresia', { persona_id: ID.lucia, cliente_id: cliente, rol: 'clipper', en_prueba: false });
    const fila = (tipo: string) => ({ cliente_id: cliente, cuenta_social_id: cuenta, persona_id: ID.lucia, version_id: nuevoId('01JVT6P'), huella_dhash: 'x', tipo, estado: 'publicada', publicada_en: hace(100) });
    for (const k of ['lenta', 'justa', 'pega']) pubs[k] = await crear('publicacion', fila('feed'));
    const lecturas: [string, number, number][] = [
      // Gana 12.000 en la semana, pero solo 3.000 en las últimas 24 h: no pega.
      [pubs.lenta, 72, 0], [pubs.lenta, 30, 9000], [pubs.lenta, 1, 12000],
      // Gana justo 10.000 en 24 h: con «más de» no pega.
      [pubs.justa, 30, 0], [pubs.justa, 1, 10000],
      // 10.001 en 24 h: pega.
      [pubs.pega, 30, 100], [pubs.pega, 1, 10101],
    ];
    for (const [p, h, vistas] of lecturas) await crear('metrica', { publicacion_id: p, leida_en: hace(h), vistas });
    const r = await sb.from('ajuste_global').update({ umbral_pegando: 10000, tarifa_por_mil: 1, trials_cuentan_pago: true }).eq('id', 'global');
    if (r.error) throw new Error(r.error.message);
    await sb.from('tarifa_mes').delete().gte('mes', '2000-01-01');
  });

  afterAll(async () => {
    const sb = clienteServicio();
    await sb.from('pago_mes').delete().eq('cliente_id', cliente);
    await sb.from('ajuste_global').update({ tarifa_por_mil: 1, trials_cuentan_pago: true }).eq('id', 'global');
    await sb.from('tarifa_mes').delete().gte('mes', '2000-01-01');
  });

  const pegando = async (desde: string) => {
    const r = await (await entrarComo('fernando@prueba.local')).rpc('kpis', { cliente, desde, hasta: iso(ahora + 60_000) });
    if (r.error) throw new Error(r.error.message);
    return Number((r.data as { pegando: number }[])[0].pegando);
  };

  it('«pegando» = más del umbral en las 24 h que acaban en «hasta», con un periodo de una semana', async () => {
    expect(await pegando(hace(24 * 7))).toBe(1);
  });

  it('y con un periodo más corto que 24 h («hoy»), las mismas 24 h', async () => {
    expect(await pegando(hace(2))).toBe(1);
  });

  const mesDe = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const hoy = new Date(ahora);
  const esteMes = mesDe(hoy);
  const siguiente = mesDe(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() + 1, 1)));
  const anterior = mesDe(new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - 1, 1)));

  const tarifaDe = async (mes: string) => {
    const r = await (await entrarComo('luis@prueba.local')).rpc('tarifa_del_mes', { mes });
    if (r.error) throw new Error(r.error.message);
    const f = (Array.isArray(r.data) ? r.data[0] : r.data) as { tarifa_por_mil: number; trials_cuentan_pago: boolean };
    return { tarifa_por_mil: Number(f.tarifa_por_mil), trials_cuentan_pago: f.trials_cuentan_pago };
  };

  it('un cambio de tarifa y de trials_cuentan_pago vale desde el mes siguiente', async () => {
    const fernando = await entrarComo('fernando@prueba.local');
    expect((await fernando.from('ajuste_global').update({ tarifa_por_mil: 3, trials_cuentan_pago: false }).eq('id', 'global')).error).toBeNull();
    expect(await tarifaDe(esteMes)).toEqual({ tarifa_por_mil: 1, trials_cuentan_pago: true });
    expect(await tarifaDe(siguiente)).toEqual({ tarifa_por_mil: 3, trials_cuentan_pago: false });
    // Un mes pasado sin cambios usa lo que valía entonces, no lo nuevo.
    expect(await tarifaDe(anterior)).toEqual({ tarifa_por_mil: 1, trials_cuentan_pago: true });
    // Un segundo cambio en el mismo mes tampoco toca este mes.
    expect((await fernando.from('ajuste_global').update({ tarifa_por_mil: 5 }).eq('id', 'global')).error).toBeNull();
    expect(await tarifaDe(esteMes)).toEqual({ tarifa_por_mil: 1, trials_cuentan_pago: true });
    expect((await tarifaDe(siguiente)).tarifa_por_mil).toBe(5);
  });

  it('calcular_pagos usa la tarifa del mes', async () => {
    const sb = clienteServicio();
    expect((await sb.rpc('calcular_pagos', { mes: esteMes })).error).toBeNull();
    expect((await sb.rpc('calcular_pagos', { mes: siguiente })).error).toBeNull();
    const filas = ((await sb.from('pago_mes').select('mes, tarifa_por_mil').eq('cliente_id', cliente).eq('clipper_id', ID.lucia)).data ?? []) as { mes: string; tarifa_por_mil: number }[];
    expect(Number(filas.find((f) => f.mes === esteMes)!.tarifa_por_mil)).toBe(1);
    expect(Number(filas.find((f) => f.mes === siguiente)!.tarifa_por_mil)).toBe(5);
  });

  it('un cambio sin sesión (service_role: mantenimiento) vale al momento', async () => {
    const sb = clienteServicio();
    expect((await sb.from('ajuste_global').update({ tarifa_por_mil: 7 }).eq('id', 'global')).error).toBeNull();
    // Este mes sigue con lo apuntado al primer cambio de una persona; el siguiente (sin fila) toma el 7 al momento.
    expect((await tarifaDe(esteMes)).tarifa_por_mil).toBe(1);
    expect((await tarifaDe(siguiente)).tarifa_por_mil).toBe(7);
    const { count } = await sb.from('tarifa_mes').select('mes', { count: 'exact', head: true });
    expect(count).toBe(1);
  });

  it('nadie escribe tarifa_mes a mano, ni el superadmin', async () => {
    const fernando = await entrarComo('fernando@prueba.local');
    expect((await fernando.from('tarifa_mes').insert({ mes: '2030-01-01', tarifa_por_mil: 9, trials_cuentan_pago: true })).error).not.toBeNull();
    const r = await fernando.from('tarifa_mes').update({ tarifa_por_mil: 9 }).eq('mes', esteMes).select('mes');
    expect(r.data ?? []).toEqual([]);
  });
});
