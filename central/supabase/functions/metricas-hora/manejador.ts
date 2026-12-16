// Manejador HTTP de metricas-hora. Solo responde a quien trae la clave de servicio (pg_cron, vía lanzar_metricas_hora).
// Con MCLIPS_SIMULAR=1 no sale a Zernio: contesta con la respuesta grabada (pruebas y local).
import { analiticasGrabadas } from './grabadas.ts';
import { centralPorRest } from './central-rest.ts';
import { leerMetricasHora } from './leer.ts';

type Entorno = Record<string, string | undefined>;

/**
 * fetch que deja pasar todo menos Zernio, que recibe la respuesta grabada de GET /v1/analytics. T4: GET /v1/posts/:id
 * (una programada con la hora ya pasada) la da por publicada ahora.
 */
function conZernioSimulado(f: typeof fetch): typeof fetch {
  return (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const post = /^\/api\/v1\/posts\/([^/]+)$/.exec(url.pathname);
    if (url.hostname === 'zernio.com' && post) {
      return Response.json({ post: { _id: decodeURIComponent(post[1]), status: 'published', publishedAt: new Date().toISOString() } });
    }
    if (url.hostname === 'zernio.com') return Response.json(analiticasGrabadas.cuerpo, { status: analiticasGrabadas.status });
    return f(entrada, init);
  }) as typeof fetch;
}

export function crearManejador(o: { env: Entorno; fetch?: typeof fetch }): (req: Request) => Promise<Response> {
  return async (req) => {
    const url = o.env.SUPABASE_URL;
    const servicio = o.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !servicio) return Response.json({ error: 'Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY' }, { status: 500 });
    const permitidas = [servicio, o.env.METRICAS_HORA_CLAVE].filter((x): x is string => !!x);
    const dada = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!permitidas.includes(dada)) return Response.json({ error: 'Sin permiso' }, { status: 401 });
    const base = o.fetch ?? fetch;
    const f = o.env.MCLIPS_SIMULAR === '1' ? conZernioSimulado(base) : base;
    try {
      const r = await leerMetricasHora({ central: centralPorRest({ url, clave: servicio, fetch: base }), fetch: f });
      return Response.json(r);
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 502 });
    }
  };
}
