// C3 (auditoría 16-dic tarde, §9): ganadores de MaesTrials en el central. ganadores(cliente, ahora) hace el cálculo de
// calcularGanadores (P80 de las publicaciones con 48 h y su última lectura, mínimo 5) y da los manuales de la tabla
// ganador. La «una por vídeo» (parecido de huellas) la agrupa la app. El alcance es el del rol: el clipper ve lo suyo;
// director, admin y superadmin, todo el cliente. El P80 se calcula con todo el cliente.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAnonimo, clienteServicio, entrarComo, CRIS, HUGO } from './ayuda';

const MATEO = '00000000-0000-4000-a000-000000000005';
const LUCIA = '00000000-0000-4000-a000-000000000006';
const NAVARRO = '00000000-0000-4000-a000-000000000003';
const ANA = '00000000-0000-4000-a000-000000000007';
const CUENTA_MATEO = '01JCUENTAHUGOMATEO0000000';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const CUENTA_ANA = '01JCUENTACRISANA00000000';

const ahora = Date.now();
const hace = (h: number) => new Date(ahora - h * 3_600_000).toISOString();

type PubG = {
  id: string;
  persona_id: string;
  huella_dhash: string;
  estado: string;
  publicada_en: string | null;
  vistas: number | null;
  elegible: boolean;
  ganadora_p80: boolean;
  pegando: boolean;
};
type ManualG = { id: string; publicacion_id: string; huella_dhash: string; persona_id: string; marcado_en: string };
type Ganadores = {
  // 20261225000600: por red (solo las redes con al menos 5 publicaciones de entre 48 h y 30 días).
  p80: Record<string, number>;
  medidas: Record<string, number>;
  dias: number;
  minimo: number;
  horas: number;
  umbral_pegando: number;
  publicaciones: PubG[];
  manuales: ManualG[];
};

// Publicaciones de la prueba (prefijo GAN100): 3 de Mateo y 3 de Lucía con 72 h en Hugo, todas en Instagram (la
// cuenta de Mateo: el P80 va por red); una de Mateo de 10 h (no
// entra: menos de 48 h); una programada de Lucía (no entra: no está publicada); y 2 de Ana en Fernando.
const pub = (id: string, cliente: string, cuenta: string, persona: string, huella: string, publicada: string | null, estado = 'publicada') => ({
  id,
  cliente_id: cliente,
  cuenta_social_id: cuenta,
  persona_id: persona,
  version_id: `VER-${id}`,
  huella_dhash: huella,
  tipo: 'trial',
  estado,
  publicada_en: publicada,
});
const PUBS = [
  pub('GAN100M1', HUGO, CUENTA_MATEO, MATEO, 'h-m1', hace(72)),
  pub('GAN100M2', HUGO, CUENTA_MATEO, MATEO, 'h-m2', hace(72)),
  pub('GAN100M3', HUGO, CUENTA_MATEO, MATEO, 'h-m3', hace(72)),
  pub('GAN100M4', HUGO, CUENTA_MATEO, MATEO, 'h-m4', hace(10)),
  pub('GAN100L1', HUGO, CUENTA_MATEO, LUCIA, 'h-l1', hace(72)),
  pub('GAN100L2', HUGO, CUENTA_MATEO, LUCIA, 'h-l2', hace(72)),
  pub('GAN100L3', HUGO, CUENTA_MATEO, LUCIA, 'h-l3', hace(72)),
  pub('GAN100L4', HUGO, CUENTA_LUCIA, LUCIA, 'h-l4', hace(-5), 'pendiente'),
  pub('GAN100A1', CRIS, CUENTA_ANA, ANA, 'h-a1', hace(72)),
  pub('GAN100A2', CRIS, CUENTA_ANA, ANA, 'h-a2', hace(72)),
];
const met = (id: string, publicacion: string, h: number, vistas: number) => ({ id, publicacion_id: publicacion, leida_en: hace(h), vistas });
// Vistas (última lectura): M1 100, M2 200, M3 2.000, L1 400 (antes 5.000: vale la última), L2 500, L3 1.000.
// Ordenadas: 100, 200, 400, 500, 1.000, 2.000 → P80 por rango más cercano = la 5.ª = 1.000 → ganan L3 y M3.
// M4 tiene 99.999 pero solo 10 h: no entra. M3 pasó de 10.000 en sus primeras 24 h: va «pegando».
const METS = [
  met('GAN100MET1', 'GAN100M1', 1, 100),
  met('GAN100MET2', 'GAN100M2', 1, 200),
  met('GAN100MET3', 'GAN100M3', 60, 12_000),
  met('GAN100MET4', 'GAN100M3', 1, 2_000),
  met('GAN100MET5', 'GAN100L1', 50, 5_000),
  met('GAN100MET6', 'GAN100L1', 1, 400),
  met('GAN100MET7', 'GAN100L2', 1, 500),
  met('GAN100MET8', 'GAN100L3', 1, 1_000),
  met('GAN100MET9', 'GAN100M4', 1, 99_999),
  met('GAN100META', 'GAN100A1', 1, 300),
  met('GAN100METB', 'GAN100A2', 1, 700),
];

async function ganadoresComo(email: string, cliente: string): Promise<Ganadores> {
  const c = await entrarComo(email);
  const { data, error } = await c.rpc('ganadores', { cliente });
  if (error) throw new Error(`${error.code}: ${error.message}`);
  return data as Ganadores;
}

const ids = (g: Ganadores, f: (p: PubG) => boolean = () => true) =>
  g.publicaciones.filter((p) => p.id.startsWith('GAN100') && f(p)).map((p) => p.id).sort();

async function limpiar(): Promise<void> {
  const s = clienteServicio();
  await s.from('ganador').delete().like('publicacion_id', 'GAN100%');
  await s.from('publicacion').delete().like('id', 'GAN100%');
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

describe('ganadores(cliente): el P80 en el central', () => {
  it('director: P80 de 1.000 con 6 publicaciones de 48 h; ganan L3 y M3 (la última lectura manda)', async () => {
    const g = await ganadoresComo('navarro@prueba.local', HUGO);
    expect(g.p80).toEqual({ instagram: 1000 });
    expect(g.medidas).toEqual({ instagram: 6 });
    expect(g.minimo).toBe(5);
    expect(g.horas).toBe(48);
    expect(g.umbral_pegando).toBe(10000);
    expect(ids(g, (p) => p.ganadora_p80)).toEqual(['GAN100L3', 'GAN100M3']);
    expect(ids(g, (p) => p.elegible)).toEqual(['GAN100L1', 'GAN100L2', 'GAN100L3', 'GAN100M1', 'GAN100M2', 'GAN100M3']);
    // Ve todas las del cliente, también las que no entran (para agrupar por vídeo), y ninguna de Fernando.
    expect(ids(g)).toEqual(['GAN100L1', 'GAN100L2', 'GAN100L3', 'GAN100L4', 'GAN100M1', 'GAN100M2', 'GAN100M3', 'GAN100M4']);
    const m3 = g.publicaciones.find((p) => p.id === 'GAN100M3')!;
    expect(m3).toMatchObject({ persona_id: MATEO, huella_dhash: 'h-m3', estado: 'publicada', vistas: 2000, pegando: true });
    expect(g.publicaciones.find((p) => p.id === 'GAN100L1')!.vistas).toBe(400);
    expect(g.publicaciones.find((p) => p.id === 'GAN100M4')).toMatchObject({ vistas: 99999, elegible: false, ganadora_p80: false });
  });

  it('admin y superadmin ven lo mismo que el director', async () => {
    for (const email of ['luis@prueba.local', 'fernando@prueba.local']) {
      const g = await ganadoresComo(email, HUGO);
      expect(g.p80).toEqual({ instagram: 1000 });
      expect(ids(g, (p) => p.ganadora_p80)).toEqual(['GAN100L3', 'GAN100M3']);
    }
  });

  it('clipper: solo lo suyo, con el P80 de todo el cliente', async () => {
    const g = await ganadoresComo('mateo@prueba.local', HUGO);
    expect(g.p80).toEqual({ instagram: 1000 });
    expect(g.medidas).toEqual({ instagram: 6 });
    expect(ids(g, (p) => p.ganadora_p80)).toEqual(['GAN100M3']);
    expect(ids(g)).toEqual(['GAN100M1', 'GAN100M2', 'GAN100M3', 'GAN100M4']);
    expect(g.publicaciones.every((p) => p.persona_id === MATEO)).toBe(true);
  });

  it('con menos de 5 publicaciones de 48 h no hay P80 (Fernando tiene 2)', async () => {
    const g = await ganadoresComo('fernando@prueba.local', CRIS);
    expect(g.p80).toEqual({});
    expect(g.medidas).toEqual({ instagram: 2 });
    expect(ids(g, (p) => p.ganadora_p80)).toEqual([]);
    expect(ids(g)).toEqual(['GAN100A1', 'GAN100A2']);
  });

  it('sin rol en el cliente: 42501; anon no la ejecuta', async () => {
    const ana = await entrarComo('ana@prueba.local');
    const r = await ana.rpc('ganadores', { cliente: HUGO });
    expect(r.error?.code).toBe('42501');
    const anon = await clienteAnonimo().rpc('ganadores', { cliente: HUGO });
    expect(anon.error).not.toBeNull();
  });

  it('ahora se puede fijar: 60 h antes, nada tenía 48 h', async () => {
    const c = await entrarComo('navarro@prueba.local');
    const { data, error } = await c.rpc('ganadores', { cliente: HUGO, ahora: hace(60) });
    expect(error).toBeNull();
    expect((data as Ganadores).p80).toEqual({});
    expect((data as Ganadores).medidas).toEqual({});
  });
});

describe('tabla ganador: los marcados a mano', () => {
  it('el director marca uno de Mateo: lo ven él y Mateo, no Lucía', async () => {
    const navarro = await entrarComo('navarro@prueba.local');
    const r = await navarro.from('ganador').insert({ id: 'GAN100MAN1', cliente_id: HUGO, publicacion_id: 'GAN100M1', huella_dhash: 'h-m1', persona_id: NAVARRO });
    expect(r.error).toBeNull();
    const d = await ganadoresComo('navarro@prueba.local', HUGO);
    expect(d.manuales.filter((m) => m.publicacion_id.startsWith('GAN100'))).toEqual([
      expect.objectContaining({ id: 'GAN100MAN1', publicacion_id: 'GAN100M1', huella_dhash: 'h-m1', persona_id: NAVARRO }),
    ]);
    const m = await ganadoresComo('mateo@prueba.local', HUGO);
    expect(m.manuales.map((x) => x.id)).toContain('GAN100MAN1');
    const l = await ganadoresComo('lucia@prueba.local', HUGO);
    expect(l.manuales.map((x) => x.id)).not.toContain('GAN100MAN1');
  });

  it('el mismo vídeo (misma huella) no se marca dos veces en el cliente', async () => {
    const luis = await entrarComo('luis@prueba.local');
    const r = await luis.from('ganador').insert({ id: 'GAN100MAN2', cliente_id: HUGO, publicacion_id: 'GAN100M1', huella_dhash: 'h-m1', persona_id: '00000000-0000-4000-a000-000000000002' });
    expect(r.error?.code).toBe('23505');
  });

  it('el clipper marca uno suyo; no uno de otro clipper, ni en nombre de otro, ni con otra huella', async () => {
    const mateo = await entrarComo('mateo@prueba.local');
    expect((await mateo.from('ganador').insert({ id: 'GAN100MAN3', cliente_id: HUGO, publicacion_id: 'GAN100M2', huella_dhash: 'h-m2', persona_id: MATEO })).error).toBeNull();
    const ajena = await mateo.from('ganador').insert({ id: 'GAN100MAN4', cliente_id: HUGO, publicacion_id: 'GAN100L2', huella_dhash: 'h-l2', persona_id: MATEO });
    expect(ajena.error?.code).toBe('42501');
    const otro = await mateo.from('ganador').insert({ id: 'GAN100MAN5', cliente_id: HUGO, publicacion_id: 'GAN100M3', huella_dhash: 'h-m3', persona_id: LUCIA });
    expect(otro.error?.code).toBe('42501');
    const huella = await mateo.from('ganador').insert({ id: 'GAN100MAN6', cliente_id: HUGO, publicacion_id: 'GAN100M3', huella_dhash: 'h-falsa', persona_id: MATEO });
    expect(huella.error?.code).toBe('42501');
    const cliente = await mateo.from('ganador').insert({ id: 'GAN100MAN7', cliente_id: CRIS, publicacion_id: 'GAN100M3', huella_dhash: 'h-m3', persona_id: MATEO });
    expect(cliente.error?.code).toBe('42501');
  });

  it('el usuario (cliente) no marca; nadie borra ni cambia con su sesión', async () => {
    const hugo = await entrarComo('hugo@prueba.local');
    const r = await hugo.from('ganador').insert({ id: 'GAN100MAN8', cliente_id: HUGO, publicacion_id: 'GAN100L3', huella_dhash: 'h-l3', persona_id: '00000000-0000-4000-a000-000000000008' });
    expect(r.error?.code).toBe('42501');
    const navarro = await entrarComo('navarro@prueba.local');
    const u = await navarro.from('ganador').update({ eliminado_en: new Date().toISOString() }).eq('id', 'GAN100MAN1');
    expect(u.error?.code).toBe('42501');
    const b = await navarro.from('ganador').delete().eq('id', 'GAN100MAN1');
    expect(b.error?.code).toBe('42501');
  });

  it('los manuales borrados no salen', async () => {
    const s = clienteServicio();
    await s.from('ganador').update({ eliminado_en: new Date().toISOString() }).eq('id', 'GAN100MAN3');
    const g = await ganadoresComo('navarro@prueba.local', HUGO);
    expect(g.manuales.map((m) => m.id)).not.toContain('GAN100MAN3');
  });
});

// Auditoría 18-dic (20261225000600): el P80 va por red y solo con lo publicado hace entre 48 h y 30 días.
describe('ganadores por red y con ventana de 30 días', () => {
  // 5 de Lucía en TikTok (10…50 vistas): P80 de TikTok = 40 → ganan T4 y T5, aunque en Instagram el P80 sea 1.000.
  // Y una de Mateo en Instagram de hace 40 días con 1.000.000 de vistas: fuera de la ventana, ni cuenta ni gana.
  const tiktok = [10, 20, 30, 40, 50].map((v, i) => ({ id: `GAN200T${i + 1}`, vistas: v }));
  beforeAll(async () => {
    const s = clienteServicio();
    const r1 = await s.from('publicacion').insert([
      ...tiktok.map((t) => pub(t.id, HUGO, CUENTA_LUCIA, LUCIA, `h-${t.id}`, hace(72))),
      pub('GAN200V1', HUGO, CUENTA_MATEO, MATEO, 'h-v1', hace(40 * 24)),
    ]);
    if (r1.error) throw new Error(r1.error.message);
    const r2 = await s.from('metrica').insert([
      ...tiktok.map((t) => met(`${t.id}M`, t.id, 1, t.vistas)),
      met('GAN200V1M', 'GAN200V1', 1, 1_000_000),
    ]);
    if (r2.error) throw new Error(r2.error.message);
  });
  afterAll(async () => {
    await clienteServicio().from('publicacion').delete().like('id', 'GAN200%');
  });

  it('cada red con su P80; lo de hace más de 30 días no entra', async () => {
    const g = await ganadoresComo('navarro@prueba.local', HUGO);
    expect(g.p80).toEqual({ instagram: 1000, tiktok: 40 });
    expect(g.medidas).toEqual({ instagram: 6, tiktok: 5 });
    expect(g.dias).toBe(30);
    const gana = g.publicaciones.filter((p) => /^GAN[12]00/.test(p.id) && p.ganadora_p80).map((p) => p.id).sort();
    expect(gana).toEqual(['GAN100L3', 'GAN100M3', 'GAN200T4', 'GAN200T5']);
    expect(g.publicaciones.find((p) => p.id === 'GAN200V1')).toMatchObject({ elegible: false, ganadora_p80: false });
  });
});

// B3 (auditoría 20-dic, §6): la lista de publicaciones ya no es todo el historial del cliente: 90 días (por la fecha de
// publicación o, sin ella, de creación), más las que tienen un ganador manual vigente (su fila no se pierde).
describe('ganadores: la lista de publicaciones, de los últimos 90 días', () => {
  beforeAll(async () => {
    const s = clienteServicio();
    const r1 = await s.from('publicacion').insert([
      pub('GAN300V1', HUGO, CUENTA_MATEO, MATEO, 'h-300v1', hace(100 * 24)),
      pub('GAN300V2', HUGO, CUENTA_MATEO, MATEO, 'h-300v2', hace(100 * 24)),
      pub('GAN300V3', HUGO, CUENTA_MATEO, MATEO, 'h-300v3', hace(80 * 24)),
    ]);
    if (r1.error) throw new Error(r1.error.message);
    const r2 = await s.from('ganador').insert({ id: 'GAN300MAN1', cliente_id: HUGO, publicacion_id: 'GAN300V2', huella_dhash: 'h-300v2', persona_id: NAVARRO });
    if (r2.error) throw new Error(r2.error.message);
  });
  afterAll(async () => {
    const s = clienteServicio();
    await s.from('ganador').delete().like('id', 'GAN300%');
    await s.from('publicacion').delete().like('id', 'GAN300%');
  });

  it('la de hace 100 días no sale; la de hace 80, sí; la de hace 100 marcada a mano, también', async () => {
    const g = await ganadoresComo('navarro@prueba.local', HUGO);
    const de300 = g.publicaciones.filter((p) => p.id.startsWith('GAN300')).map((p) => p.id).sort();
    expect(de300).toEqual(['GAN300V2', 'GAN300V3']);
    expect(g.manuales.map((m) => m.id)).toContain('GAN300MAN1');
  });
});
