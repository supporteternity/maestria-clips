// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §3 y §7): el gancho quemado de cada publicación sube al central
// (publicacion.gancho, gancho_origen y gancho_tipo) y ganchos_medidos(cliente) da las vistas a 24 h de los ganchos de TODO
// el cliente, sin persona ni cuenta, a quien es del cliente (también al clipper). La elección (mismo gancho una vez, 6
// mejores y 4 peores, mínimo 5) la hace la app (elegirMedidos), como la «una por vídeo» de los ganadores.
// Ejecutar con candado: bash central/scripts/candado.sh bash -c "cd central && supabase db reset && npx vitest run pruebas/ganchos-medidos.test.ts"
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, CRIS, HUGO } from './ayuda';

const MATEO = '00000000-0000-4000-a000-000000000005';
const LUCIA = '00000000-0000-4000-a000-000000000006';
const ANA = '00000000-0000-4000-a000-000000000007';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const CUENTA_ANA = '01JCUENTACRISANA00000000';

const H = 3_600_000;
const ahora = Date.now();
const hace = (h: number) => new Date(ahora - h * H).toISOString();
const tras = (iso: string, h: number) => new Date(Date.parse(iso) + h * H).toISOString();

type Medida = { gancho: string; tipo: string | null; publicada_en: string; vistas_24h: number };

const pub = (id: string, cliente: string, cuenta: string, persona: string, gancho: string | null, publicada: string, extra: Record<string, unknown> = {}) => ({
  id,
  cliente_id: cliente,
  cuenta_social_id: cuenta,
  persona_id: persona,
  version_id: `VER-${id}`,
  huella_dhash: 'h',
  tipo: 'trial',
  estado: 'publicada',
  publicada_en: publicada,
  gancho,
  gancho_origen: gancho ? 'ia' : null,
  gancho_tipo: gancho ? 'dato' : null,
  ...extra,
});
const P = hace(72);
const PUBS = [
  pub('GMED01M1', HUGO, CUENTA_MATEO, MATEO, 'Gancho de Mateo', P),
  pub('GMED01L1', HUGO, CUENTA_LUCIA, LUCIA, 'Gancho de Lucía', P, { tipo: 'feed' }),
  pub('GMED01L2', HUGO, CUENTA_LUCIA, LUCIA, 'Sin lectura a 24 h', P),
  pub('GMED01L3', HUGO, CUENTA_LUCIA, LUCIA, 'Programada', hace(-5), { estado: 'pendiente' }),
  pub('GMED01L4', HUGO, CUENTA_LUCIA, LUCIA, 'Borrada', P, { eliminado_en: hace(1) }),
  pub('GMED01L5', HUGO, CUENTA_LUCIA, LUCIA, 'Vieja', hace(24 * 91)),
  pub('GMED01L6', HUGO, CUENTA_LUCIA, LUCIA, null, P),
  pub('GMED01L7', HUGO, CUENTA_LUCIA, LUCIA, 'Un carrusel', P, { tipo: 'carrusel' }),
  pub('GMED01A1', CRIS, CUENTA_ANA, ANA, 'Gancho de Ana', P),
];
const GANCHOS_DE_LA_PRUEBA = new Set(PUBS.map((p) => p.gancho).filter((g): g is string => !!g));
const met = (id: string, publicacion: string, publicada: string, h: number, vistas: number) => ({ id, publicacion_id: publicacion, leida_en: tras(publicada, h), vistas });
const METS = [
  met('GMED01MET1', 'GMED01M1', P, 21, 300),
  met('GMED01MET2', 'GMED01M1', P, 29, 800), // la última dentro de 20–30 h manda
  met('GMED01MET3', 'GMED01M1', P, 40, 5000), // fuera de la ventana
  met('GMED01MET4', 'GMED01L1', P, 24, 1200),
  met('GMED01MET5', 'GMED01L2', P, 40, 999),
  met('GMED01MET6', 'GMED01L4', P, 24, 999),
  met('GMED01MET7', 'GMED01L5', hace(24 * 91), 24, 999),
  met('GMED01MET8', 'GMED01L6', P, 24, 999),
  met('GMED01MET9', 'GMED01L7', P, 24, 999),
  met('GMED01META', 'GMED01A1', P, 24, 700),
];

async function medidasComo(email: string, cliente: string): Promise<Medida[]> {
  const c = await entrarComo(email);
  const { data, error } = await c.rpc('ganchos_medidos', { cliente });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data as Medida[];
}

async function limpiar(): Promise<void> {
  await clienteServicio().from('publicacion').delete().like('id', 'GMED01%');
}

beforeAll(async () => {
  await limpiar();
  const s = clienteServicio();
  const r1 = await s.from('publicacion').insert(PUBS);
  if (r1.error) throw new Error(r1.error.message);
  const r2 = await s.from('metrica').insert(METS);
  if (r2.error) throw new Error(r2.error.message);
});
afterAll(limpiar);

describe('ganchos_medidos(cliente)', () => {
  it('el clipper ve los ganchos medidos de TODO su cliente, con sus vistas a 24 h y sin persona ni cuenta', async () => {
    const m = await medidasComo('mateo@prueba.local', HUGO);
    const nuestras = m.filter((x) => GANCHOS_DE_LA_PRUEBA.has(x.gancho));
    expect(nuestras.map((x) => [x.gancho, x.vistas_24h]).sort()).toEqual([['Gancho de Lucía', 1200], ['Gancho de Mateo', 800]]);
    const una = m.find((x) => x.gancho === 'Gancho de Mateo')!;
    expect(Object.keys(una).sort()).toEqual(['gancho', 'origen', 'publicada_en', 'tipo', 'vistas_24h']);
    expect(una.origen).toBe('ia');
    expect(una.tipo).toBe('dato');
    expect(Date.parse(una.publicada_en)).toBe(Date.parse(P));
  });

  it('el director ve lo mismo', async () => {
    const m = await medidasComo('navarro@prueba.local', HUGO);
    expect(m.filter((x) => x.gancho.startsWith('Gancho de')).map((x) => x.gancho).sort()).toEqual(['Gancho de Lucía', 'Gancho de Mateo']);
  });

  it('quien no es del cliente: 42501', async () => {
    await expect(medidasComo('ana@prueba.local', HUGO)).rejects.toMatchObject({ code: '42501' });
  });
});

describe('publicacion.gancho: se escribe al crear y no cambia', () => {
  it('lucía sube su publicación con su gancho; luego no puede cambiarlo (sí rellenarlo si iba vacío)', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    const fila = pub('GMED01LX', HUGO, CUENTA_LUCIA, LUCIA, 'El gancho de verdad', hace(2));
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert(fila, { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...fila, gancho: 'Otro gancho' }, { onConflict: 'id' })).error?.code).toBe('42501');
    expect((await lucia.from('publicacion').upsert({ ...fila, gancho_origen: 'manual' }, { onConflict: 'id' })).error?.code).toBe('42501');
    const vacia = pub('GMED01LY', HUGO, CUENTA_LUCIA, LUCIA, null, hace(2));
    expect((await lucia.from('publicacion').upsert(vacia, { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert({ ...vacia, gancho: 'Ya lo sé', gancho_origen: 'plantilla' }, { onConflict: 'id' })).error).toBeNull();
  });

  it('origen y longitud se comprueban', async () => {
    const s = clienteServicio();
    expect((await s.from('publicacion').insert(pub('GMED01Z1', HUGO, CUENTA_LUCIA, LUCIA, 'x'.repeat(121), P))).error).not.toBeNull();
    expect((await s.from('publicacion').insert({ ...pub('GMED01Z2', HUGO, CUENTA_LUCIA, LUCIA, 'Hola', P), gancho_origen: 'inventado' })).error).not.toBeNull();
  });
});
