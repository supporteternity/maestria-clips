// F5a (A6): kpis(cliente, desde, hasta) y metricas_por(...) cuadran con los datos y respetan la RLS por rol.
// Datos propios (con service_role) sobre la semilla: 3 publicaciones (Mateo y Lucía en Hugo, Ana en Fernando).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, entrarComo, HUGO } from './ayuda';

const MATEO = '00000000-0000-4000-a000-000000000005';
const LUCIA = '00000000-0000-4000-a000-000000000006';
const PUB_MATEO = '01JPUBHUGOMATEO000000000';
const PUB_LUCIA = '01JPUBHUGOLUCIA000000000';
const PUB_ANA = '01JPUBCRISANA0000000000';

const ahora = Date.now();
const hace = (h: number) => new Date(ahora - h * 3_600_000).toISOString();
const desde = hace(24);
const hasta = new Date(ahora + 60_000).toISOString();

type Kpis = {
  subidos: number;
  editados: number;
  pegando: number;
  vistas: number;
  likes: number;
  comentarios: number;
  compartidos: number;
  cuentas_activas: number;
};

async function kpisComo(email: string, cliente: string | null): Promise<Kpis> {
  const c = await entrarComo(email);
  const { data, error } = await c.rpc('kpis', { cliente, desde, hasta });
  if (error) throw new Error(error.message);
  const fila = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(fila).map(([k, v]) => [k, Number(v)])) as Kpis;
}

beforeAll(async () => {
  const s = clienteServicio();
  // Independiente de otras pruebas (metricas-hora deja lecturas en estas publicaciones): se empieza sin métricas.
  const limpia = await s.from('metrica').delete().in('publicacion_id', [PUB_MATEO, PUB_LUCIA, PUB_ANA]);
  if (limpia.error) throw new Error(limpia.error.message);
  const metricas = [
    // Mateo: 1.000 antes de la ventana y 12.000 dentro → gana 11.000 (pega con el umbral de 10.000).
    { id: 'MET66MATEO1', publicacion_id: PUB_MATEO, leida_en: hace(30), vistas: 1000, likes: 10, comentarios: 1, compartidos: 0 },
    { id: 'MET66MATEO2', publicacion_id: PUB_MATEO, leida_en: hace(1), vistas: 12000, likes: 410, comentarios: 31, compartidos: 12 },
    // Lucía: solo una lectura dentro → gana 5.000 (no pega).
    { id: 'MET66LUCIA1', publicacion_id: PUB_LUCIA, leida_en: hace(2), vistas: 5000, likes: 100, comentarios: 9, compartidos: 4 },
    // Ana (otro cliente): 50.000 dentro.
    { id: 'MET66ANA001', publicacion_id: PUB_ANA, leida_en: hace(1), vistas: 50000, likes: 900, comentarios: 70, compartidos: 30 },
  ];
  const r1 = await s.from('metrica').upsert(metricas);
  if (r1.error) throw new Error(r1.error.message);
  const ev = (id: string, persona: string, tipo: string, h: number, cliente = HUGO) => ({
    id,
    cliente_id: cliente,
    persona_id: persona,
    clip_id: `CLIP-${id}`,
    tipo,
    ocurrido_en: hace(h),
  });
  const r2 = await s.from('evento_clip').upsert([
    ev('EV66M1', MATEO, 'subido', 3),
    ev('EV66M2', MATEO, 'subido', 5),
    ev('EV66M3', MATEO, 'editado', 3),
    ev('EV66M4', MATEO, 'editado', 4),
    ev('EV66M5', MATEO, 'editado', 6),
    ev('EV66L1', LUCIA, 'subido', 2),
    ev('EV66VIEJO', LUCIA, 'subido', 48), // fuera de la ventana
  ]);
  if (r2.error) throw new Error(r2.error.message);
});

// Lo que deja esta prueba no puede cambiar los números de otras (clippers.test cuenta clips y vistas del mismo tramo).
afterAll(async () => {
  const s = clienteServicio();
  await s.from('metrica').delete().like('id', 'MET66%');
  await s.from('evento_clip').delete().like('id', 'EV66%');
});

describe('kpis', () => {
  it('superadmin en Hugo: cuadra con los datos y usa umbral_pegando (10.000)', async () => {
    expect(await kpisComo('fernando@prueba.local', HUGO)).toEqual({
      subidos: 3,
      editados: 3,
      pegando: 1,
      vistas: 16000,
      likes: 500,
      comentarios: 39,
      compartidos: 16,
      cuentas_activas: 3,
    });
  });

  it('superadmin con «Todos los clientes» (null) suma también Fernando', async () => {
    const k = await kpisComo('fernando@prueba.local', null);
    expect(k.vistas).toBe(66000);
    expect(k.pegando).toBe(2);
    expect(k.cuentas_activas).toBe(4);
  });

  it('el usuario (Hugo) ve lo mismo que el superadmin en su cliente', async () => {
    expect(await kpisComo('hugo@prueba.local', HUGO)).toEqual(await kpisComo('fernando@prueba.local', HUGO));
  });

  it('el clipper ve solo lo suyo (RLS)', async () => {
    const k = await kpisComo('mateo@prueba.local', HUGO);
    expect(k).toMatchObject({ subidos: 2, editados: 3, vistas: 11000, pegando: 1, cuentas_activas: 2 });
  });

  it('sin acceso al cliente, todo a cero', async () => {
    const k = await kpisComo('ana@prueba.local', HUGO);
    expect(k).toEqual({ subidos: 0, editados: 0, pegando: 0, vistas: 0, likes: 0, comentarios: 0, compartidos: 0, cuentas_activas: 0 });
  });

  it('anon no puede llamarla', async () => {
    const { error } = await clienteAnonimo().rpc('kpis', { cliente: HUGO, desde, hasta });
    expect(error).not.toBeNull();
  });

  // C8: «Cuentas activas» cuenta solo las cuentas con estado «activa» (como la app local), no las pausadas ni las
  // desconectadas.
  it('cuentas_activas no cuenta las pausadas ni las desconectadas', async () => {
    const s = clienteServicio();
    const OFICIAL = '01JCUENTAHUGOOFICIAL00000';
    const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
    try {
      expect((await s.from('cuenta_social').update({ estado: 'pausada' }).eq('id', OFICIAL)).error).toBeNull();
      expect((await s.from('cuenta_social').update({ estado: 'desconectada' }).eq('id', CUENTA_LUCIA)).error).toBeNull();
      expect((await kpisComo('fernando@prueba.local', HUGO)).cuentas_activas).toBe(1);
      expect((await kpisComo('fernando@prueba.local', null)).cuentas_activas).toBe(2);
    } finally {
      await s.from('cuenta_social').update({ estado: 'activa' }).in('id', [OFICIAL, CUENTA_LUCIA]);
    }
    expect((await kpisComo('fernando@prueba.local', HUGO)).cuentas_activas).toBe(3);
  });

  it('una cuenta nueva nace activa y un estado desconocido se rechaza', async () => {
    const s = clienteServicio();
    const { data, error } = await s.from('cuenta_social').select('estado').eq('id', '01JCUENTAHUGOMATEO0000000').single();
    expect(error).toBeNull();
    expect(data).toEqual({ estado: 'activa' });
    expect((await s.from('cuenta_social').update({ estado: 'otra' }).eq('id', '01JCUENTAHUGOMATEO0000000')).error).not.toBeNull();
  });

  it('«pegando» sigue a ajuste_global.umbral_pegando', async () => {
    const yo = await entrarComo('fernando@prueba.local');
    const u = await yo.from('ajuste_global').update({ umbral_pegando: 4000 }).eq('id', 'global');
    expect(u.error).toBeNull();
    try {
      expect((await kpisComo('fernando@prueba.local', HUGO)).pegando).toBe(2);
    } finally {
      await yo.from('ajuste_global').update({ umbral_pegando: 10000 }).eq('id', 'global');
    }
  });
});

type Desglose = { clave: string; nombre: string; publicados: number; vistas: number; likes: number; comentarios: number; compartidos: number };

async function porComo(email: string, cliente: string | null, por: string): Promise<Desglose[]> {
  const c = await entrarComo(email);
  const { data, error } = await c.rpc('metricas_por', { cliente, desde, hasta, por });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    clave: String(f.clave),
    nombre: String(f.nombre),
    publicados: Number(f.publicados),
    vistas: Number(f.vistas),
    likes: Number(f.likes),
    comentarios: Number(f.comentarios),
    compartidos: Number(f.compartidos),
  }));
}

describe('metricas_por', () => {
  it('por red, de más a menos vistas', async () => {
    const l = await porComo('hugo@prueba.local', HUGO, 'red');
    expect(l.map((x) => [x.clave, x.publicados, x.vistas])).toEqual([
      ['instagram', 1, 11000],
      ['tiktok', 1, 5000],
    ]);
  });

  it('por clipper: el usuario ve los nombres de los clippers de su cliente', async () => {
    const l = await porComo('hugo@prueba.local', HUGO, 'clipper');
    expect(l.map((x) => [x.clave, x.nombre, x.vistas])).toEqual([
      [MATEO, 'Mateo', 11000],
      [LUCIA, 'Lucía', 5000],
    ]);
  });

  it('por cuenta: el nombre es la cuenta', async () => {
    const l = await porComo('fernando@prueba.local', HUGO, 'cuenta');
    expect(l.map((x) => x.nombre)).toEqual(['hugo.clips.mateo', 'hugo.clips.lucia']);
  });

  it('por publicación (los que pegan salen arriba)', async () => {
    const l = await porComo('fernando@prueba.local', null, 'publicacion');
    expect(l.map((x) => x.clave)).toEqual([PUB_ANA, PUB_MATEO, PUB_LUCIA]);
  });

  it('el clipper solo se ve a sí mismo; sin acceso, nada', async () => {
    expect((await porComo('mateo@prueba.local', HUGO, 'clipper')).map((x) => x.clave)).toEqual([MATEO]);
    expect(await porComo('ana@prueba.local', HUGO, 'red')).toEqual([]);
  });

  it('un «por» desconocido es un error', async () => {
    const c = await entrarComo('fernando@prueba.local');
    const { error } = await c.rpc('metricas_por', { cliente: HUGO, desde, hasta, por: 'otra' });
    expect(error?.code).toBe('22023');
  });
});

// Portada (mejora del 15-dic): las vistas de los 14 días en una sola llamada, con los mismos números que metricas_por.
describe('vistas_por_dia', () => {
  const cortes = [hace(48), hace(24), hace(12), hasta];
  async function diasComo(email: string, cliente: string | null, soloTrial = false, c = cortes): Promise<number[]> {
    const yo = await entrarComo(email);
    const { data, error } = await yo.rpc('vistas_por_dia', { cliente, cortes: c, solo_trial: soloTrial });
    if (error) throw new Error(error.message);
    const filas = (data ?? []) as { n: number; desde: string; hasta: string; vistas: number }[];
    expect(filas.map((f) => Number(f.n))).toEqual(c.slice(1).map((_, i) => i + 1));
    expect(filas.map((f) => Date.parse(f.desde))).toEqual(c.slice(0, -1).map((x) => Date.parse(x)));
    return filas.map((f) => Number(f.vistas));
  }

  it('lo ganado en cada tramo, como la última lectura antes del fin menos la de antes del inicio', async () => {
    expect(await diasComo('fernando@prueba.local', HUGO)).toEqual([1000, 0, 16000]);
  });

  it('cuadra con metricas_por por publicación en cada tramo (superadmin, todos los clientes)', async () => {
    const yo = await entrarComo('fernando@prueba.local');
    const esperado: number[] = [];
    for (let i = 0; i < cortes.length - 1; i++) {
      const { data, error } = await yo.rpc('metricas_por', { cliente: null, desde: cortes[i], hasta: cortes[i + 1], por: 'publicacion' });
      if (error) throw new Error(error.message);
      esperado.push(((data ?? []) as { vistas: number }[]).reduce((s, f) => s + Number(f.vistas), 0));
    }
    expect(await diasComo('fernando@prueba.local', null)).toEqual(esperado);
  });

  it('respeta el rol: el clipper solo lo suyo y sin acceso, ceros', async () => {
    expect(await diasComo('mateo@prueba.local', HUGO)).toEqual([1000, 0, 11000]);
    expect(await diasComo('hugo@prueba.local', HUGO)).toEqual([1000, 0, 16000]);
    expect(await diasComo('ana@prueba.local', HUGO)).toEqual([0, 0, 0]);
  });

  it('solo_trial cuenta solo los Trial Reels', async () => {
    expect(await diasComo('fernando@prueba.local', HUGO, true)).toEqual([1000, 0, 11000]);
  });

  it('cortes de menos, de más o desordenados son un error 22023; anon no puede', async () => {
    const yo = await entrarComo('fernando@prueba.local');
    for (const c of [[hace(1)], [hace(1), hace(2)], Array.from({ length: 64 }, (_, i) => hace(64 - i))]) {
      const { error } = await yo.rpc('vistas_por_dia', { cliente: HUGO, cortes: c, solo_trial: false });
      expect(error?.code).toBe('22023');
    }
    const { error } = await clienteAnonimo().rpc('vistas_por_dia', { cliente: HUGO, cortes, solo_trial: false });
    expect(error).not.toBeNull();
  });
});

describe('cron', () => {
  it('lanzar_metricas_hora solo la llama service_role', async () => {
    const c = await entrarComo('fernando@prueba.local');
    const { error } = await c.rpc('lanzar_metricas_hora');
    expect(error).not.toBeNull();
  });
});

