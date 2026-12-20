// deno test central/supabase/functions/metricas-hora/
// La función entera (manejador HTTP + central por PostgREST) con un único fetch inyectado que hace de central y de Zernio.
import { crearManejador } from './manejador.ts';
import { analiticasGrabadas } from './grabadas.ts';

function igual(a: unknown, b: unknown): void {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`Distintos:\n  tengo  ${x}\n  espero ${y}`);
}

const CENTRAL = 'http://central.prueba';
const SERVICIO = 'clave-servicio';
const POST = analiticasGrabadas.cuerpo.posts[0]._id;

function mundo() {
  const insertadas: Record<string, unknown[]> = { metrica: [], error_app: [] };
  const vistas: string[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    const h = new Headers(init?.headers);
    vistas.push(`${init?.method ?? 'GET'} ${url.origin}${url.pathname}`);
    if (url.origin === CENTRAL) {
      if (h.get('apikey') !== SERVICIO || h.get('Authorization') !== `Bearer ${SERVICIO}`) return new Response('{}', { status: 401 });
      if (url.pathname === '/rest/v1/publicacion') {
        igual(url.searchParams.get('zernio_post_id'), 'not.is.null');
        // T4: las programadas vencidas (ninguna aquí). Antes caían en el assert de abajo y el catch se lo tragaba (hallazgo 16).
        if (url.searchParams.get('estado') === 'eq.pendiente') return Response.json([]);
        igual(url.searchParams.get('estado'), 'eq.publicada');
        return Response.json([
          { id: 'PUB-M', cliente_id: 'C', persona_id: 'P-M', zernio_post_id: POST, publicada_en: '2026-12-10T00:00:00Z', cuenta_social: { red: 'instagram' } },
          { id: 'PUB-A', cliente_id: 'C', persona_id: 'P-A', zernio_post_id: POST, publicada_en: '2026-12-10T00:00:00Z', cuenta_social: { red: 'instagram' } },
        ]);
      }
      if (url.pathname === '/rest/v1/rpc/leer_clave_zernio') {
        const { persona } = JSON.parse(String(init?.body));
        return Response.json(persona === 'P-M' ? 'clave-m' : null);
      }
      const tabla = url.pathname.replace('/rest/v1/', '');
      insertadas[tabla].push(...[JSON.parse(String(init?.body))].flat());
      return new Response(null, { status: 201 });
    }
    if (url.hostname === 'zernio.com') return Response.json(analiticasGrabadas.cuerpo);
    throw new Error(`fuera de la prueba: ${url}`);
  }) as typeof fetch;
  return { f, insertadas, vistas };
}

const env = (extra: Record<string, string> = {}) => ({ SUPABASE_URL: CENTRAL, SUPABASE_SERVICE_ROLE_KEY: SERVICIO, ...extra });

Deno.test('sin la clave de servicio responde 401 y no lee nada', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(new Request('http://f/', { method: 'POST', headers: { Authorization: 'Bearer otra' } }));
  igual(r.status, 401);
  igual(m.vistas, []);
});

Deno.test('con la clave: lee, guarda una métrica y anota al que no tiene clave', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(new Request('http://f/', { method: 'POST', headers: { Authorization: `Bearer ${SERVICIO}` } }));
  igual(r.status, 200);
  const cuerpo = await r.json();
  igual(cuerpo, { leidas: 1, personas: 2, errores: [{ persona_id: 'P-A', codigo: 'sin_clave' }] });
  igual((m.insertadas.metrica as { publicacion_id: string; vistas: number }[]).map((x) => [x.publicacion_id, x.vistas]), [['PUB-M', 14800]]);
  igual((m.insertadas.error_app as { persona_id: string; sitio: string; codigo: string }[]).map((x) => [x.persona_id, x.sitio, x.codigo]), [['P-A', 'metricas-hora', 'sin_clave']]);
});

Deno.test('con MCLIPS_SIMULAR=1 no sale a Zernio: usa la respuesta grabada', async () => {
  const m = mundo();
  const sinZernio = (async (u: string | URL | Request, i?: RequestInit) => {
    if (new URL(String(u)).hostname === 'zernio.com') throw new Error('no debe salir a Zernio');
    return m.f(u, i);
  }) as typeof fetch;
  const r = await crearManejador({ env: env({ MCLIPS_SIMULAR: '1' }), fetch: sinZernio })(
    new Request('http://f/', { method: 'POST', headers: { Authorization: `Bearer ${SERVICIO}` } }),
  );
  igual((await r.json()).leidas, 1);
});

Deno.test('sin SUPABASE_URL o sin clave de servicio, 500 claro', async () => {
  const r = await crearManejador({ env: {}, fetch: mundo().f })(new Request('http://f/', { method: 'POST', headers: { Authorization: 'Bearer x' } }));
  igual(r.status, 500);
});

Deno.test('con MCLIPS_SIMULAR=1 cada post simulado («<id de la grabada>~…») recibe su analítica con su propio id', async () => {
  // Un post de Zernio, una publicación viva (20261218002100): en simulación cada publicación tiene su propio id, que
  // empieza por el de la grabada (_id o latePostId). Uno que no es de la grabada no recibe nada, como antes.
  const LATE = analiticasGrabadas.cuerpo.posts[0].latePostId;
  const pubs = [
    ['PUB-1', `${POST}~a1`],
    ['PUB-2', `${POST}~b2`],
    ['PUB-3', `${LATE}~c3`],
    ['PUB-4', 'otro~d4'],
  ];
  const metricas: { publicacion_id: string; vistas: number }[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    if (url.hostname === 'zernio.com') throw new Error('no debe salir a Zernio');
    if (url.pathname === '/rest/v1/publicacion' && (init?.method ?? 'GET') === 'GET') {
      if (url.searchParams.get('estado') !== 'eq.publicada') return Response.json([]);
      return Response.json(pubs.map(([id, z]) => ({ id, cliente_id: 'C', persona_id: 'P', zernio_post_id: z, publicada_en: '2026-12-10T00:00:00Z', cuenta_social: { red: 'instagram' } })));
    }
    if (url.pathname === '/rest/v1/rpc/leer_clave_zernio') return Response.json('clave');
    if (url.pathname === '/rest/v1/metrica') metricas.push(...[JSON.parse(String(init?.body))].flat());
    return new Response(null, { status: 201 });
  }) as typeof fetch;
  const r = await crearManejador({ env: env({ MCLIPS_SIMULAR: '1' }), fetch: f })(
    new Request('http://f/', { method: 'POST', headers: { Authorization: `Bearer ${SERVICIO}` } }),
  );
  igual((await r.json()).leidas, 3);
  igual(metricas.map((m) => [m.publicacion_id, m.vistas]).sort(), [['PUB-1', 14800], ['PUB-2', 14800], ['PUB-3', 14800]]);
});
