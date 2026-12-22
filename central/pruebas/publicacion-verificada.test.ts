// Auditoría 17-dic · S2-2, S2-1 y S2-6 (20261224000100): la publicación de un clipper solo es «publicada» cuando
// metricas-hora lo confirma en Zernio; una publicada no se borra ni cambia de post; un encargo vale para una sola fila;
// un clipper no cambia el zernio_cuenta_id de su cuenta.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/publicacion-verificada.test.ts"
import { afterAll, describe, expect, it } from 'vitest';
import { clienteServicio, CRIS, entrarComo, HUGO } from './ayuda.ts';

const ID = {
  navarro: '00000000-0000-4000-a000-000000000003',
  mateo: '00000000-0000-4000-a000-000000000005',
  lucia: '00000000-0000-4000-a000-000000000006',
};
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const CUENTA_OFICIAL = '01JCUENTAHUGOOFICIAL00000';

const ahora = Date.now();
const hace = (h: number) => new Date(ahora - h * 3_600_000).toISOString();
let n = 0;
const nuevoId = (p: string) => `${p}${ahora}${String(++n).padStart(3, '0')}`.slice(0, 26).padEnd(26, '0');

const creados: { tabla: string; id: string }[] = [];
afterAll(async () => {
  const sb = clienteServicio();
  for (const { tabla, id } of creados.reverse()) await sb.from(tabla).delete().eq('id', id);
});

const pub = (persona: string, cuenta: string, extra: Record<string, unknown> = {}) => ({
  id: nuevoId('01JPUBV'),
  cliente_id: HUGO,
  cuenta_social_id: cuenta,
  persona_id: persona,
  version_id: nuevoId('01JVERV'),
  huella_dhash: '0123456789abcdef',
  tipo: 'feed',
  estado: 'publicada',
  publicada_en: hace(2),
  zernio_post_id: nuevoId('post-v-'),
  ...extra,
});

const leer = async (id: string) =>
  (await clienteServicio().from('publicacion').select('estado, publicada_en, zernio_post_id, creado_en, eliminado_en').eq('id', id).single()).data!;

describe('S2-2 · «publicada» la pone el servicio', () => {
  it('lucía (clipper con check) sube «publicada»: queda pendiente con su hora y su post; creado_en lo pone el central', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const fila = pub(ID.lucia, CUENTA_LUCIA, { creado_en: '2020-01-01T00:00:00Z' });
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'publicacion', id: fila.id });
    const r = await leer(fila.id);
    expect(r.estado).toBe('pendiente');
    expect(Date.parse(r.publicada_en)).toBe(Date.parse(fila.publicada_en));
    expect(r.zernio_post_id).toBe(fila.zernio_post_id);
    expect(Date.parse(r.creado_en)).toBeGreaterThan(ahora - 60_000);
    // Tampoco pasa a publicada con un update.
    expect((await lucia.from('publicacion').update({ estado: 'publicada' }).eq('id', fila.id)).error).toBeNull();
    expect((await leer(fila.id)).estado).toBe('pendiente');
  });

  it('una vez publicada (servicio): reenviarla con otra hora u otro estado no la cambia; otro post o borrarla, 42501', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const fila = pub(ID.lucia, CUENTA_LUCIA);
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'publicacion', id: fila.id });
    const hora = hace(1);
    expect((await clienteServicio().from('publicacion').update({ estado: 'publicada', publicada_en: hora }).eq('id', fila.id)).error).toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...fila, publicada_en: hace(3) }, { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...fila, estado: 'fallida' }, { onConflict: 'id' })).error).toBeNull();
    let r = await leer(fila.id);
    expect(r.estado).toBe('publicada');
    expect(Date.parse(r.publicada_en)).toBe(Date.parse(hora));
    expect((await lucia.from('publicacion').upsert({ ...fila, zernio_post_id: 'otro' }, { onConflict: 'id' })).error?.code).toBe('42501');
    // S2-1: borrarla para volver a meter el mismo post (y cobrarlo otra vez), no.
    expect((await lucia.from('publicacion').upsert({ ...fila, eliminado_en: hace(0) }, { onConflict: 'id' })).error?.code).toBe('42501');
    r = await leer(fila.id);
    expect(r.eliminado_en).toBeNull();
  });

  it('el director sí sube «publicada» (no cobra)', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    const fila = pub(ID.navarro, CUENTA_OFICIAL);
    expect((await navarro.from('publicacion').insert(fila)).error).toBeNull();
    creados.push({ tabla: 'publicacion', id: fila.id });
    expect((await leer(fila.id)).estado).toBe('publicada');
  });
});

describe('S2-2 · zernio_cuenta_id: solo lo pone dirección (20261225000100)', () => {
  it('lucía (clipper) no lo rellena en su cuenta vacía ni lo cambia; el resto de su cuenta, sí; el director, sí', async () => {
    const id = nuevoId('01JCUEV');
    expect((await clienteServicio().from('cuenta_social').insert({ id, cliente_id: HUGO, red: 'instagram', usuario: `v${id}`, clipper_id: ID.lucia })).error).toBeNull();
    creados.push({ tabla: 'cuenta_social', id });
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('cuenta_social').update({ zernio_cuenta_id: 'zc-personal' }).eq('id', id)).error?.code).toBe('42501');
    expect((await lucia.from('cuenta_social').update({ ubicacion: { ciudad: 'Madrid', pais: 'ES' } }).eq('id', id)).error).toBeNull();
    const navarro = await entrarComo('navarro@prueba.local');
    expect((await navarro.from('cuenta_social').update({ zernio_cuenta_id: 'zc-2' }).eq('id', id)).error).toBeNull();
    expect((await lucia.from('cuenta_social').update({ zernio_cuenta_id: 'zc-personal' }).eq('id', id)).error?.code).toBe('42501');
    // Guardar la misma fila con el mismo id (un upsert de la app) no es cambiarlo.
    expect((await lucia.from('cuenta_social').update({ zernio_cuenta_id: 'zc-2', usuario: `v${id}` }).eq('id', id)).error).toBeNull();
    const { data } = await clienteServicio().from('cuenta_social').select('zernio_cuenta_id').eq('id', id).single();
    expect(data!.zernio_cuenta_id).toBe('zc-2');
  });

  it('lucía no crea una cuenta suya con id de Zernio; sin él, sí; el director crea una con id para ella', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const con = nuevoId('01JCUEW');
    expect((await lucia.from('cuenta_social').insert({ id: con, cliente_id: HUGO, red: 'instagram', usuario: `c${con}`, clipper_id: ID.lucia, zernio_cuenta_id: 'zc-personal' })).error?.code).toBe('42501');
    const sin = nuevoId('01JCUEX');
    expect((await lucia.from('cuenta_social').insert({ id: sin, cliente_id: HUGO, red: 'instagram', usuario: `s${sin}`, clipper_id: ID.lucia })).error).toBeNull();
    creados.push({ tabla: 'cuenta_social', id: sin });
    const dir = nuevoId('01JCUEY');
    expect((await (await entrarComo('navarro@prueba.local')).from('cuenta_social').insert({ id: dir, cliente_id: HUGO, red: 'instagram', usuario: `d${dir}`, clipper_id: ID.lucia, zernio_cuenta_id: 'zc-de-dir' })).error).toBeNull();
    creados.push({ tabla: 'cuenta_social', id: dir });
  });
});

describe('S2-2 · la cuenta del clipper no cambia de cliente ni de red (20261227000200)', () => {
  it('lucía, clipper en Hugo y en Cris, no mueve su cuenta con id de Zernio a Cris ni le cambia la red (ni el usuario, 20261231000800); la ubicación, sí; el director cambia la red', async () => {
    const sb = clienteServicio();
    const memb = nuevoId('01JMEMV');
    expect((await sb.from('membresia').insert({ id: memb, persona_id: ID.lucia, cliente_id: CRIS, rol: 'clipper' })).error).toBeNull();
    creados.push({ tabla: 'membresia', id: memb });
    const id = nuevoId('01JCUEZ');
    expect((await sb.from('cuenta_social').insert({ id, cliente_id: HUGO, red: 'instagram', usuario: `m${id}`, clipper_id: ID.lucia, zernio_cuenta_id: 'zc-hugo' })).error).toBeNull();
    creados.push({ tabla: 'cuenta_social', id });
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('cuenta_social').update({ cliente_id: CRIS, red: 'tiktok' }).eq('id', id)).error?.code).toBe('42501');
    expect((await lucia.from('cuenta_social').update({ cliente_id: CRIS }).eq('id', id)).error?.code).toBe('42501');
    expect((await lucia.from('cuenta_social').update({ red: 'tiktok' }).eq('id', id)).error?.code).toBe('42501');
    const fila = async () => (await sb.from('cuenta_social').select('cliente_id, red, usuario, ubicacion').eq('id', id).single()).data!;
    expect(await fila()).toMatchObject({ cliente_id: HUGO, red: 'instagram' });
    // Guardar la fila con el mismo cliente y la misma red (un upsert de la app) no es cambiarlos.
    const ubicacion = { ciudad: 'Madrid', pais: 'ES' };
    expect((await lucia.from('cuenta_social').update({ cliente_id: HUGO, red: 'instagram', usuario: `m${id}`, ubicacion }).eq('id', id)).error).toBeNull();
    expect(await fila()).toMatchObject({ cliente_id: HUGO, red: 'instagram', usuario: `m${id}`, ubicacion });
    const navarro = await entrarComo('navarro@prueba.local');
    expect((await navarro.from('cuenta_social').update({ red: 'tiktok' }).eq('id', id)).error).toBeNull();
    expect((await fila()).red).toBe('tiktok');
  });

  it('lucía, clipper en Hugo y directora en Cris, tampoco mueve su cuenta de Hugo a Cris', async () => {
    const sb = clienteServicio();
    // La membresía en Cris puede venir de la prueba anterior (una por persona y cliente): se pasa a director.
    const m = await sb.from('membresia').upsert({ id: nuevoId('01JMEMW'), persona_id: ID.lucia, cliente_id: CRIS, rol: 'director' }, { onConflict: 'persona_id,cliente_id' }).select('id').single();
    expect(m.error).toBeNull();
    creados.push({ tabla: 'membresia', id: m.data!.id });
    const id = nuevoId('01JCUEM');
    expect((await sb.from('cuenta_social').insert({ id, cliente_id: HUGO, red: 'instagram', usuario: `x${id}`, clipper_id: ID.lucia, zernio_cuenta_id: 'zc-hugo-2' })).error).toBeNull();
    creados.push({ tabla: 'cuenta_social', id });
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('cuenta_social').update({ cliente_id: CRIS }).eq('id', id)).error?.code).toBe('42501');
    expect((await sb.from('cuenta_social').select('cliente_id').eq('id', id).single()).data!.cliente_id).toBe(HUGO);
  });
});

describe('S2-6 · un encargo aprobado vale para una sola publicación', () => {
  it('mateo (en prueba) publica una vez con el encargo; el reintento pasa; otra fila con el mismo encargo, no', async () => {
    const version = nuevoId('01JVERV6');
    const enc = nuevoId('01JENCV6');
    expect((await clienteServicio().from('encargo').insert({
      id: enc, cliente_id: HUGO, pedido_por: ID.navarro, ejecuta: ID.mateo, tipo: 'publicar',
      datos: { version_id: version, cuenta_social_id: CUENTA_MATEO, tipo: 'trial' },
    })).error).toBeNull();
    creados.push({ tabla: 'encargo', id: enc });
    const mateo = await entrarComo('mateo@prueba.local');
    const fila = pub(ID.mateo, CUENTA_MATEO, { version_id: version, tipo: 'trial', estado: 'pendiente' });
    expect((await mateo.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    creados.push({ tabla: 'publicacion', id: fila.id });
    expect((await mateo.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    const otra = { ...fila, id: nuevoId('01JPUBV6'), zernio_post_id: nuevoId('post-v6-') };
    expect((await mateo.from('publicacion').insert(otra)).error).not.toBeNull();
    const { data } = await clienteServicio().from('encargo_usado').select('publicacion_id').eq('encargo_id', enc).single();
    expect(data!.publicacion_id).toBe(fila.id);
    // Y el clipper no lo ve ni lo libera.
    expect((await mateo.from('encargo_usado').delete().eq('encargo_id', enc)).error).not.toBeNull();
  });
});
