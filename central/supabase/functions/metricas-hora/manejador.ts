// Manejador HTTP de metricas-hora. Solo responde a quien trae la clave de servicio (pg_cron, vía lanzar_metricas_hora).
// Con MCLIPS_SIMULAR=1 no sale a Zernio: contesta con la respuesta grabada (pruebas y local).
import { analiticasGrabadas } from './grabadas.ts';
import { centralPorRest } from './central-rest.ts';
import { leerMetricasHora, type Central } from './leer.ts';

type Entorno = Record<string, string | undefined>;

/**
 * Modo simulado: los posts que crea la app simulada llevan su propio id, «<id de la grabada>~<sufijo>»
 * (app/src/integraciones/zernio/cliente.ts, idSimulado), porque un post de Zernio es una sola publicación viva
 * (índice único 20261218002100). Lo que va antes de «~» es el id de la grabada.
 */
const SEPARADOR_ID_SIMULADO = '~';
const baseDeIdSimulado = (id: string) => (id.includes(SEPARADOR_ID_SIMULADO) ? id.slice(0, id.indexOf(SEPARADOR_ID_SIMULADO)) : id);

/**
 * fetch que deja pasar todo menos Zernio, que recibe la respuesta grabada de GET /v1/analytics más, por cada id simulado
 * que la función ha leído del central (`ids()`) y que es de un post de la grabada (_id o latePostId), una copia con sus
 * mismas cifras y su propio id. T4: GET /v1/posts/:id (una programada con la hora ya pasada) la da por publicada ahora.
 */
function conZernioSimulado(f: typeof fetch, ids: () => Map<string, string | null>): typeof fetch {
  return (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    const post = /^\/api\/v1\/posts\/([^/]+)$/.exec(url.pathname);
    if (url.hostname === 'zernio.com' && post) {
      // S2-2: publicado en la cuenta de Zernio de su fila (la que la función ha leído del central).
      const id = decodeURIComponent(post[1]);
      const ahora = new Date().toISOString();
      return Response.json({ post: { _id: id, status: 'published', publishedAt: ahora, platforms: [{ accountId: ids().get(id) ?? null, status: 'published', publishedAt: ahora }] } });
    }
    if (url.hostname === 'zernio.com') {
      const grabados = analiticasGrabadas.cuerpo.posts;
      const primera = (Number(url.searchParams.get('page')) || 1) === 1;
      const copias = primera
        ? [...ids().keys()].flatMap((id) => {
          const base = baseDeIdSimulado(id);
          const p = base !== id && grabados.find((x) => x._id === base || x.latePostId === base);
          return p ? [{ ...p, _id: id, latePostId: null }] : [];
        })
        : [];
      return Response.json({ ...analiticasGrabadas.cuerpo, posts: [...grabados, ...copias] }, { status: analiticasGrabadas.status });
    }
    return f(entrada, init);
  }) as typeof fetch;
}

/** El central, anotando los ids de Zernio que lee y su cuenta (para que el Zernio simulado sepa a qué ids responder). */
function anotandoIds(c: Central, ids: Map<string, string | null>): Central {
  const anotar = <T extends { zernio_post_id: string; zernio_cuenta_id?: string | null }[]>(filas: T) => {
    for (const p of filas) ids.set(p.zernio_post_id, p.zernio_cuenta_id ?? null);
    return filas;
  };
  return {
    ...c,
    publicacionesVivas: async (desde?: string) => anotar(await c.publicacionesVivas(desde)),
    ...(c.programadasVencidas ? { programadasVencidas: async (hasta: string, desde?: string) => anotar(await c.programadasVencidas!(hasta, desde)) } : {}),
  };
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
    const simular = o.env.MCLIPS_SIMULAR === '1';
    const ids = new Map<string, string | null>();
    const f = simular ? conZernioSimulado(base, () => ids) : base;
    const rest = centralPorRest({ url, clave: servicio, fetch: base });
    try {
      const r = await leerMetricasHora({ central: simular ? anotandoIds(rest, ids) : rest, fetch: f });
      return Response.json(r);
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 502 });
    }
  };
}
