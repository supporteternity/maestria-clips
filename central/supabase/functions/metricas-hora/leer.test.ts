// deno test central/supabase/functions/metricas-hora/
// Núcleo de metricas-hora con el central y fetch inyectados (respuestas grabadas de Zernio). Nada sale del equipo.
// Comprobaciones mínimas sin dependencias (sin node:assert, que pediría @types/node; sin jsr, que pediría red).
function deepStrictEqual(a: unknown, b: unknown): void {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`Distintos:\n  tengo  ${x}\n  espero ${y}`);
}
const strictEqual = (a: unknown, b: unknown) => deepStrictEqual(a, b);
function ok(v: unknown, texto: string): void {
  if (!v) throw new Error(texto);
}
import { leerMetricasHora, type Central, type ErrorCentral, type FilaMetrica, type PublicacionViva } from './leer.ts';
import { analiticasGrabadas } from './grabadas.ts';
import { centralPorRest } from './central-rest.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const LUCIA = '00000000-0000-4000-a000-000000000006';
const ANA = '00000000-0000-4000-a000-000000000007';
const HUGO = '01JCJ0HN000000000000000000';
const CRIS = '01JCCR1S000000000000000000';
const AHORA = new Date('2026-12-16T10:00:00Z');

function centralDoble(pubs: PublicacionViva[], claves: Record<string, string>) {
  const metricas: FilaMetrica[] = [];
  const errores: ErrorCentral[] = [];
  const central: Central = {
    publicacionesVivas: async () => pubs,
    claveZernio: async (p) => claves[p] ?? null,
    guardarMetricas: async (f) => {
      metricas.push(...f);
    },
    anotarError: async (e) => {
      errores.push(e);
    },
  };
  return { central, metricas, errores };
}

const pub = (id: string, persona: string, post: string, red = 'instagram', cliente = HUGO): PublicacionViva => ({
  id,
  cliente_id: cliente,
  persona_id: persona,
  zernio_post_id: post,
  publicada_en: '2026-12-10T09:00:00Z',
  red,
});

/** Zernio grabado: cada clave ve sus posts; «caducada» da 401. */
function zernioGrabado(posts: Record<string, { id: string; vistas: number }[]>) {
  const llamadas: { clave: string; url: URL }[] = [];
  const f = async (entrada: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(entrada));
    const clave = String(new Headers(init?.headers).get('Authorization')).replace('Bearer ', '');
    llamadas.push({ clave, url });
    if (clave === 'caducada') return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
    const base = analiticasGrabadas.cuerpo.posts[0];
    const cuerpo = {
      posts: (posts[clave] ?? []).map((p) => ({ ...base, _id: p.id, analytics: { ...base.analytics, views: p.vistas } })),
      pagination: { page: 1, limit: 50, total: 1, pages: 1 },
    };
    return new Response(JSON.stringify(cuerpo), { status: 200 });
  };
  return { fetch: f as typeof fetch, llamadas };
}

Deno.test('dos clippers: una métrica por publicación, cada uno con su clave', async () => {
  const d = centralDoble(
    [pub('PUB-M', MATEO, 'z-m'), pub('PUB-L', LUCIA, 'z-l', 'tiktok')],
    { [MATEO]: 'clave-mateo', [LUCIA]: 'clave-lucia' },
  );
  const z = zernioGrabado({ 'clave-mateo': [{ id: 'z-m', vistas: 1200 }], 'clave-lucia': [{ id: 'z-l', vistas: 300 }] });
  const r = await leerMetricasHora({ central: d.central, fetch: z.fetch, ahora: AHORA });
  deepStrictEqual(
    d.metricas.map((m) => [m.publicacion_id, m.vistas, m.leida_en]),
    [
      ['PUB-M', 1200, AHORA.toISOString()],
      ['PUB-L', 300, AHORA.toISOString()],
    ],
  );
  strictEqual(r.leidas, 2);
  deepStrictEqual(r.errores, []);
  ok(d.metricas.every((m) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(m.id)), 'ids ULID');
  // Cada persona con su red y desde la fecha de su primera publicación.
  deepStrictEqual(
    z.llamadas.map((l) => [l.clave, l.url.pathname, l.url.searchParams.get('platform'), l.url.searchParams.get('fromDate'), l.url.searchParams.get('toDate')]),
    [
      ['clave-mateo', '/api/v1/analytics', 'instagram', '2026-12-10', '2026-12-16'],
      ['clave-lucia', '/api/v1/analytics', 'tiktok', '2026-12-10', '2026-12-16'],
    ],
  );
});

Deno.test('Review Focus 3: un clipper sin clave deja un error_app con su persona y los demás se leen', async () => {
  const d = centralDoble([pub('PUB-A', ANA, 'z-a', 'instagram', CRIS), pub('PUB-M', MATEO, 'z-m')], { [MATEO]: 'clave-mateo' });
  const z = zernioGrabado({ 'clave-mateo': [{ id: 'z-m', vistas: 50 }] });
  const r = await leerMetricasHora({ central: d.central, fetch: z.fetch, ahora: AHORA });
  deepStrictEqual(d.metricas.map((m) => m.publicacion_id), ['PUB-M']);
  strictEqual(d.errores.length, 1);
  deepStrictEqual({ ...d.errores[0], texto: undefined }, { persona_id: ANA, cliente_id: CRIS, sitio: 'metricas-hora', codigo: 'sin_clave', texto: undefined });
  deepStrictEqual(r.errores, [{ persona_id: ANA, codigo: 'sin_clave' }]);
});

Deno.test('Review Focus 3: una clave caducada (401) anota el error y sigue con los demás', async () => {
  const d = centralDoble([pub('PUB-L', LUCIA, 'z-l'), pub('PUB-M', MATEO, 'z-m')], { [LUCIA]: 'caducada', [MATEO]: 'clave-mateo' });
  const z = zernioGrabado({ 'clave-mateo': [{ id: 'z-m', vistas: 7 }] });
  await leerMetricasHora({ central: d.central, fetch: z.fetch, ahora: AHORA });
  deepStrictEqual(d.metricas.map((m) => m.publicacion_id), ['PUB-M']);
  deepStrictEqual(d.errores.map((e) => [e.persona_id, e.codigo]), [[LUCIA, 'clave_caducada']]);
});

Deno.test('un fallo de red con un clipper no para a los demás', async () => {
  const d = centralDoble([pub('PUB-L', LUCIA, 'z-l'), pub('PUB-M', MATEO, 'z-m')], { [LUCIA]: 'clave-lucia', [MATEO]: 'clave-mateo' });
  const z = zernioGrabado({ 'clave-mateo': [{ id: 'z-m', vistas: 7 }] });
  const f = (async (u: string | URL | Request, i?: RequestInit) => {
    if (String(new Headers(i?.headers).get('Authorization')).endsWith('clave-lucia')) throw new TypeError('fetch failed');
    return z.fetch(u, i);
  }) as typeof fetch;
  await leerMetricasHora({ central: d.central, fetch: f, ahora: AHORA });
  deepStrictEqual(d.metricas.map((m) => m.publicacion_id), ['PUB-M']);
  deepStrictEqual(d.errores.map((e) => [e.persona_id, e.codigo]), [[LUCIA, 'sin_conexion']]);
});

Deno.test('hallazgo 16: si no se pueden leer las programadas, se anota en error_app y las publicadas se leen igual', async () => {
  const d = centralDoble([pub('PUB-M', MATEO, 'z-m')], { [MATEO]: 'clave-mateo' });
  d.central.programadasVencidas = () => Promise.reject(new Error('PostgREST 503'));
  const z = zernioGrabado({ 'clave-mateo': [{ id: 'z-m', vistas: 9 }] });
  await leerMetricasHora({ central: d.central, fetch: z.fetch, ahora: AHORA });
  deepStrictEqual(d.metricas.map((m) => m.publicacion_id), ['PUB-M']);
  deepStrictEqual(d.errores.map((e) => [e.persona_id, e.cliente_id, e.sitio, e.codigo]), [[null, null, 'metricas-hora', 'programadas']]);
  ok(d.errores[0].texto.includes('PostgREST 503'), `el texto dice el fallo: ${d.errores[0].texto}`);
});

Deno.test('hallazgo 16: el aviso de las programadas sale aunque no haya publicadas, y si anotarlo falla no para', async () => {
  const d = centralDoble([], {});
  d.central.programadasVencidas = () => Promise.reject(new Error('caído'));
  await leerMetricasHora({ central: d.central, fetch: zernioGrabado({}).fetch, ahora: AHORA });
  deepStrictEqual(d.errores.map((e) => e.codigo), ['programadas']);
  d.central.anotarError = () => Promise.reject(new Error('tampoco'));
  const r = await leerMetricasHora({ central: d.central, fetch: zernioGrabado({}).fetch, ahora: AHORA });
  strictEqual(r.leidas, 0);
});

Deno.test('casa por latePostId y no guarda lecturas vacías', async () => {
  const d = centralDoble([pub('PUB-1', MATEO, analiticasGrabadas.cuerpo.posts[0].latePostId), pub('PUB-2', MATEO, 'no-esta')], { [MATEO]: 'k' });
  const f = (async () => new Response(JSON.stringify(analiticasGrabadas.cuerpo), { status: 200 })) as typeof fetch;
  await leerMetricasHora({ central: d.central, fetch: f, ahora: AHORA });
  deepStrictEqual(
    d.metricas.map((m) => [m.publicacion_id, m.vistas, m.likes, m.comentarios, m.compartidos, m.guardados]),
    [['PUB-1', 14800, 342, 28, 12, 45]],
  );
});

Deno.test('sin publicaciones vivas no llama a Zernio', async () => {
  const d = centralDoble([], {});
  let llamadas = 0;
  const f = (async () => {
    llamadas++;
    return new Response('{}');
  }) as typeof fetch;
  const r = await leerMetricasHora({ central: d.central, fetch: f, ahora: AHORA });
  strictEqual(llamadas, 0);
  strictEqual(r.leidas, 0);
});

// B5: cadencia por edad. AHORA = 2026-12-16T10:00Z; las pubs se publicaron el 10-dic 09:00 (145 h: banda de 1440 min).
const lectura = (leida_en: string, vistas = 100) => ({ leida_en, vistas, likes: 1, comentarios: 0, compartidos: 0, guardados: null });

Deno.test('B5: solo se leen las publicaciones a las que les toca; las demás no reciben fila', async () => {
  const toca = { ...pub('PUB-T', MATEO, 'z-t'), publicada_en: '2026-12-12T00:00:00Z', lecturas: [lectura('2026-12-15T09:00:00Z')] };
  const noToca = { ...pub('PUB-N', MATEO, 'z-n'), lecturas: [lectura('2026-12-16T09:00:00Z')] };
  const d = centralDoble([noToca, toca], { [MATEO]: 'clave-mateo' });
  const z = zernioGrabado({ 'clave-mateo': [{ id: 'z-t', vistas: 10 }, { id: 'z-n', vistas: 20 }] });
  const r = await leerMetricasHora({ central: d.central, fetch: z.fetch, ahora: AHORA });
  deepStrictEqual(d.metricas.map((m) => m.publicacion_id), ['PUB-T']);
  strictEqual(r.leidas, 1);
  // fromDate: la publicada_en más antigua de las que tocan, no de todas.
  deepStrictEqual(z.llamadas.map((l) => l.url.searchParams.get('fromDate')), ['2026-12-12']);
});

Deno.test('B5: una persona sin nada que leer se salta entera: ni clave, ni Zernio, ni aviso sin_clave', async () => {
  const d = centralDoble([{ ...pub('PUB-A', ANA, 'z-a', 'instagram', CRIS), lecturas: [lectura('2026-12-16T09:30:00Z')] }], {});
  let claves = 0;
  const clave = d.central.claveZernio;
  d.central.claveZernio = (p) => (claves++, clave(p));
  const z = zernioGrabado({});
  const r = await leerMetricasHora({ central: d.central, fetch: z.fetch, ahora: AHORA });
  strictEqual(claves, 0);
  strictEqual(z.llamadas.length, 0);
  deepStrictEqual(d.errores, []);
  deepStrictEqual(r, { leidas: 0, personas: 0, errores: [] });
});

Deno.test('B5: el hito de 23 h hace leer aunque la banda diga 180 min', async () => {
  // Publicada a las 11:00 del día anterior y leída a las 08:30 (21,5 h): la banda daría 11:30; H23 la adelanta a 10:00.
  const p = { ...pub('PUB-H', MATEO, 'z-h'), publicada_en: '2026-12-15T11:00:00Z', lecturas: [lectura('2026-12-16T08:30:00Z')] };
  const d = centralDoble([p], { [MATEO]: 'clave-mateo' });
  await leerMetricasHora({ central: d.central, fetch: zernioGrabado({ 'clave-mateo': [{ id: 'z-h', vistas: 5 }] }).fetch, ahora: AHORA });
  deepStrictEqual(d.metricas.map((m) => m.publicacion_id), ['PUB-H']);
});

Deno.test('B5: por PostgREST las publicadas traen sus 4 últimas lecturas vivas (la más reciente primero) como lecturas', async () => {
  const pedidas: URL[] = [];
  const m = lectura('2026-12-16T09:00:00Z');
  const f = (async (entrada: string | URL | Request) => {
    const url = new URL(String(entrada));
    pedidas.push(url);
    return Response.json([{ id: 'P1', cliente_id: 'C', persona_id: 'P', zernio_post_id: 'z1', publicada_en: '2026-12-10T00:00:00Z', creado_en: '2026-12-10T00:00:00Z', cuenta_social: { red: 'tiktok', zernio_cuenta_id: 'zc' }, metrica: [m] }]);
  }) as typeof fetch;
  const v = await centralPorRest({ url: 'http://central.prueba', clave: 's', fetch: f }).publicacionesVivas();
  deepStrictEqual(v, [{ id: 'P1', cliente_id: 'C', persona_id: 'P', zernio_post_id: 'z1', publicada_en: '2026-12-10T00:00:00Z', creado_en: '2026-12-10T00:00:00Z', red: 'tiktok', zernio_cuenta_id: 'zc', lecturas: [m] }]);
  const q = pedidas[0].searchParams;
  ok(String(q.get('select')).endsWith(',metrica(leida_en,vistas,likes,comentarios,compartidos,guardados)'), `select: ${q.get('select')}`);
  deepStrictEqual([q.get('metrica.order'), q.get('metrica.limit'), q.get('metrica.eliminado_en')], ['leida_en.desc,id.desc', '4', 'is.null']);
});
