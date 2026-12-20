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
