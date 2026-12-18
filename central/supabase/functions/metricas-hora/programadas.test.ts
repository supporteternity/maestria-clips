// deno test central/supabase/functions/metricas-hora/
// T4 (hallazgo 3 de la auditoría v2): la lectura horaria también mira lo programado con la hora ya pasada y, si Zernio
// lo da por publicado, lo marca publicado en el central. Y si Zernio no da las vistas, no se guarda un 0 (V2-FR-040).
// Central y fetch inyectados: nada sale del equipo.
function igual(a: unknown, b: unknown): void {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`Distintos:\n  tengo  ${x}\n  espero ${y}`);
}
import { leerMetricasHora, type Central, type ErrorCentral, type FilaMetrica, type PublicacionViva } from './leer.ts';
import { centralPorRest } from './central-rest.ts';
import { crearManejador } from './manejador.ts';
import { analiticasGrabadas } from './grabadas.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const HUGO = '01JCJ0HN000000000000000000';
const AHORA = new Date('2026-12-16T10:00:00Z');

const pub = (id: string, post: string, publicada_en = '2026-12-10T09:00:00Z'): PublicacionViva => ({
  id,
  cliente_id: HUGO,
  persona_id: MATEO,
  zernio_post_id: post,
  publicada_en,
  red: 'instagram',
  zernio_cuenta_id: 'zc-mateo',
  creado_en: '2026-12-10T08:00:00Z',
});

function centralDoble(vivas: PublicacionViva[], vencidas: PublicacionViva[]) {
  const metricas: FilaMetrica[] = [];
  const errores: ErrorCentral[] = [];
  const marcadas: [string, string][] = [];
  const pedidas: string[] = [];
  const central: Central = {
    publicacionesVivas: async () => vivas,
    programadasVencidas: async (hasta) => {
      pedidas.push(hasta);
      return vencidas;
    },
    marcarPublicada: async (id, cuando) => {
      marcadas.push([id, cuando]);
    },
    claveZernio: async () => 'k',
    guardarMetricas: async (f) => {
      metricas.push(...f);
    },
    anotarError: async (e) => {
      errores.push(e);
    },
  };
  return { central, metricas, errores, marcadas, pedidas };
}

/** Zernio: analíticas de los posts dados (vistas null = sin dato) y el estado de cada post por GET /v1/posts/:id. */
function zernio(analiticas: { id: string; vistas: number | null }[], estados: Record<string, { status: string; publishedAt?: string; accountId?: string }>) {
  const llamadas: string[] = [];
  const f = (async (entrada: string | URL | Request) => {
    const url = new URL(String(entrada));
    llamadas.push(url.pathname);
    const m = /^\/api\/v1\/posts\/([^/]+)$/.exec(url.pathname);
    if (m) {
      const e = estados[decodeURIComponent(m[1])];
      if (!e) return Response.json({ error: 'Not found' }, { status: 404 });
      return Response.json({ post: { _id: m[1], status: e.status, publishedAt: e.publishedAt, platforms: [{ platform: 'instagram', accountId: e.accountId ?? 'zc-mateo', status: e.status, publishedAt: e.publishedAt }] } });
    }
    const base = analiticasGrabadas.cuerpo.posts[0];
    return Response.json({
      posts: analiticas.map((p) => ({ ...base, _id: p.id, latePostId: null, analytics: { ...base.analytics, views: p.vistas } })),
      pagination: { page: 1, limit: 50, total: analiticas.length, pages: 1 },
    });
  }) as typeof fetch;
  return { f, llamadas };
}

Deno.test('una programada con la hora pasada que Zernio da por publicada se marca publicada y se lee', async () => {
  const d = centralDoble([pub('PUB-V', 'z-v')], [pub('PUB-P', 'z-p', '2026-12-16T09:30:00Z')]);
  const z = zernio([{ id: 'z-v', vistas: 100 }, { id: 'z-p', vistas: 40 }], { 'z-p': { status: 'published', publishedAt: '2026-12-16T09:30:04Z' } });
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.pedidas, [AHORA.toISOString()]);
  igual(d.marcadas, [['PUB-P', '2026-12-16T09:30:04.000Z']]);
  igual(d.metricas.map((m) => [m.publicacion_id, m.vistas]), [['PUB-V', 100], ['PUB-P', 40]]);
  igual(r.leidas, 2);
  igual(r.errores, []);
});

Deno.test('una programada que Zernio aún no ha publicado (o no encuentra) no se marca ni se lee', async () => {
  const d = centralDoble([pub('PUB-V', 'z-v')], [pub('PUB-P', 'z-p', '2026-12-16T09:30:00Z'), pub('PUB-Q', 'z-q', '2026-12-16T09:00:00Z')]);
  const z = zernio([{ id: 'z-v', vistas: 100 }, { id: 'z-p', vistas: 0 }], { 'z-p': { status: 'scheduled' } });
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.marcadas, []);
  igual(d.metricas.map((m) => m.publicacion_id), ['PUB-V']);
});

Deno.test('views nulo: no se guarda un 0 (se salta esa lectura y queda la anterior)', async () => {
  const d = centralDoble([pub('PUB-A', 'z-a'), pub('PUB-B', 'z-b')], []);
  const z = zernio([{ id: 'z-a', vistas: null }, { id: 'z-b', vistas: 9 }], {});
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.metricas.map((m) => [m.publicacion_id, m.vistas]), [['PUB-B', 9]]);
  igual(r.leidas, 1);
});

Deno.test('por PostgREST: pide las pendientes con hora pasada y marca publicada solo si sigue pendiente', async () => {
  const pedidas: { metodo: string; url: URL; cuerpo: unknown }[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    pedidas.push({ metodo: init?.method ?? 'GET', url, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if ((init?.method ?? 'GET') === 'GET') {
      return Response.json([{ id: 'PUB-P', cliente_id: 'C', persona_id: 'P', zernio_post_id: 'z-p', publicada_en: '2026-12-16T09:30:00Z', creado_en: '2026-12-16T09:00:00Z', cuenta_social: { red: 'tiktok', zernio_cuenta_id: 'zc' } }]);
    }
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  const c = centralPorRest({ url: 'http://central.prueba', clave: 's', fetch: f });
  const v = await c.programadasVencidas!('2026-12-16T10:00:00.000Z', '2026-09-17T10:00:00.000Z');
  igual(v, [{ id: 'PUB-P', cliente_id: 'C', persona_id: 'P', zernio_post_id: 'z-p', publicada_en: '2026-12-16T09:30:00Z', creado_en: '2026-12-16T09:00:00Z', red: 'tiktok', zernio_cuenta_id: 'zc' }]);
  const q = pedidas[0].url.searchParams;
  igual([pedidas[0].url.pathname, q.get('estado'), q.get('zernio_post_id'), q.get('eliminado_en'), q.get('and'), q.get('order'), q.get('limit'), q.get('offset')], [
    '/rest/v1/publicacion',
    'eq.pendiente',
    'not.is.null',
    'is.null',
    '(publicada_en.gte.2026-09-17T10:00:00.000Z,publicada_en.lte.2026-12-16T10:00:00.000Z)',
    'id.asc',
    '1000',
    '0',
  ]);
  await c.marcarPublicada!('PUB-P', '2026-12-16T09:30:04.000Z');
  const p = pedidas[1];
  igual([p.metodo, p.url.pathname, p.url.searchParams.get('id'), p.url.searchParams.get('estado'), p.cuerpo], [
    'PATCH',
    '/rest/v1/publicacion',
    'eq.PUB-P',
    'eq.pendiente',
    { estado: 'publicada', publicada_en: '2026-12-16T09:30:04.000Z' },
  ]);
});

Deno.test('con MCLIPS_SIMULAR=1 una programada vencida sale publicada sin ir a Zernio', async () => {
  const POST = analiticasGrabadas.cuerpo.posts[0]._id;
  const parches: unknown[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    if (url.hostname === 'zernio.com') throw new Error('no debe salir a Zernio');
    const metodo = init?.method ?? 'GET';
    if (url.pathname === '/rest/v1/publicacion' && metodo === 'GET') {
      const pendientes = url.searchParams.get('estado') === 'eq.pendiente';
      return Response.json([
        { id: pendientes ? 'PUB-P' : 'PUB-V', cliente_id: 'C', persona_id: 'P', zernio_post_id: POST, publicada_en: '2026-12-10T00:00:00Z', creado_en: '2026-12-09T00:00:00Z', cuenta_social: { red: 'instagram', zernio_cuenta_id: 'zc' } },
      ]);
    }
    if (url.pathname === '/rest/v1/publicacion' && metodo === 'PATCH') {
      parches.push(url.searchParams.get('id'));
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/rest/v1/rpc/leer_clave_zernio') return Response.json('clave');
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  const r = await crearManejador({ env: { SUPABASE_URL: 'http://central.prueba', SUPABASE_SERVICE_ROLE_KEY: 's', MCLIPS_SIMULAR: '1' }, fetch: f })(
    new Request('http://f/', { method: 'POST', headers: { Authorization: 'Bearer s' } }),
  );
  igual(r.status, 200);
  igual(parches, ['eq.PUB-P']);
  igual((await r.json()).leidas, 2);
});

Deno.test('S2-2: una programada que Zernio publicó en OTRA cuenta no se marca ni se lee, y queda anotado', async () => {
  const d = centralDoble([], [pub('PUB-P', 'z-p', '2026-12-16T09:30:00Z')]);
  const z = zernio([{ id: 'z-p', vistas: 900000 }], { 'z-p': { status: 'published', publishedAt: '2026-12-16T09:30:04Z', accountId: 'zc-personal' } });
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.marcadas, []);
  igual(d.metricas, []);
  igual(r.errores.map((e) => e.codigo), ['post_no_verificado']);
});

Deno.test('S2-2: sin zernio_cuenta_id en la cuenta no se puede comprobar: no se marca', async () => {
  const d = centralDoble([], [{ ...pub('PUB-P', 'z-p', '2026-12-16T09:30:00Z'), zernio_cuenta_id: null }]);
  const z = zernio([{ id: 'z-p', vistas: 9 }], { 'z-p': { status: 'published', publishedAt: '2026-12-16T09:30:04Z' } });
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.marcadas, []);
});

Deno.test('S2-2: un post publicado mucho antes de crear la fila (un viral viejo) no se marca', async () => {
  const d = centralDoble([], [{ ...pub('PUB-P', 'z-p', '2026-12-16T09:30:00Z'), creado_en: '2026-12-16T09:00:00Z' }]);
  const z = zernio([{ id: 'z-p', vistas: 900000 }], { 'z-p': { status: 'published', publishedAt: '2026-06-01T10:00:00Z' } });
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.marcadas, []);
  igual(r.errores.map((e) => e.codigo), ['post_no_verificado']);
});

Deno.test('S2-3: por PostgREST las publicadas se piden por páginas hasta vaciar, desde la fecha dada', async () => {
  const pedidas: URL[] = [];
  const f = (async (entrada: string | URL | Request) => {
    const url = new URL(String(entrada));
    pedidas.push(url);
    const offset = Number(url.searchParams.get('offset'));
    const n = offset === 0 ? 1000 : 3;
    return Response.json(Array.from({ length: n }, (_, i) => ({ id: `P${offset + i}`, cliente_id: 'C', persona_id: 'P', zernio_post_id: `z${offset + i}`, publicada_en: '2026-12-10T00:00:00Z', creado_en: '2026-12-10T00:00:00Z', cuenta_social: { red: 'instagram', zernio_cuenta_id: 'zc' } })));
  }) as typeof fetch;
  const v = await centralPorRest({ url: 'http://central.prueba', clave: 's', fetch: f }).publicacionesVivas('2026-09-17T10:00:00.000Z');
  igual(v.length, 1003);
  igual(pedidas.map((u) => [u.searchParams.get('offset'), u.searchParams.get('publicada_en'), u.searchParams.get('order')]), [
    ['0', 'gte.2026-09-17T10:00:00.000Z', 'id.asc'],
    ['1000', 'gte.2026-09-17T10:00:00.000Z', 'id.asc'],
  ]);
});

Deno.test('S2-3: lee lo de los últimos 90 días o desde el día 1 del mes anterior (lo que sea antes)', async () => {
  const pedidas: (string | undefined)[] = [];
  const central: Central = { ...centralDoble([], []).central, publicacionesVivas: async (desde) => (pedidas.push(desde), []), programadasVencidas: async (_h, desde) => (pedidas.push(desde), []) };
  await leerMetricasHora({ central, fetch: (() => { throw new Error('no'); }) as unknown as typeof fetch, ahora: AHORA });
  igual(pedidas, ['2026-09-17T10:00:00.000Z', '2026-09-17T10:00:00.000Z']);
});

Deno.test('S2-3: si las analíticas llegan al tope de páginas, se guarda lo leído y se anota tope_paginas', async () => {
  const d = centralDoble([pub('PUB-V', 'z-v')], []);
  const base = analiticasGrabadas.cuerpo.posts[0];
  const f = (async () => Response.json({ posts: [{ ...base, _id: 'z-v', latePostId: null }], pagination: { pages: 99 } })) as typeof fetch;
  const r = await leerMetricasHora({ central: d.central, fetch: f, ahora: AHORA });
  igual(d.metricas.map((m) => m.publicacion_id), ['PUB-V']);
  igual(r.errores.map((e) => e.codigo), ['tope_paginas']);
});
