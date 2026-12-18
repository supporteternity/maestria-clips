// deno test central/supabase/functions/metricas-hora/
// Arreglos tanda 1 (revisión 18-dic): el lector horario aguanta el historial largo. Presupuesto de tiempo con reloj
// inyectado, guardar por red, rotación de personas, página vacía, fallo de una red sin perder las demás y sin_clave una
// vez al día. Central y fetch inyectados: nada sale del equipo.
function igual(a: unknown, b: unknown): void {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`Distintos:\n  tengo  ${x}\n  espero ${y}`);
}
import { leerMetricasHora, type Central, type ErrorCentral, type FilaMetrica, type PublicacionViva } from './leer.ts';
import { centralPorRest } from './central-rest.ts';
import { analiticasGrabadas } from './grabadas.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const LUCIA = '00000000-0000-4000-a000-000000000006';
const ANA = '00000000-0000-4000-a000-000000000007';
const HUGO = '01JCJ0HN000000000000000000';
const AHORA = new Date('2026-12-16T10:00:00Z');
const base = analiticasGrabadas.cuerpo.posts[0];

const pub = (id: string, persona: string, post: string, red = 'instagram', publicada_en = '2026-12-10T09:00:00Z'): PublicacionViva => ({
  id,
  cliente_id: HUGO,
  persona_id: persona,
  zernio_post_id: post,
  publicada_en,
  red,
});

function centralDoble(
  pubs: PublicacionViva[],
  claves: Record<string, string>,
  avisos: Record<string, { persona_id: string | null; creado_en: string }[]> = {},
  tope: string | null = null,
) {
  const guardados: FilaMetrica[][] = [];
  const errores: ErrorCentral[] = [];
  const pedidos: string[][] = [];
  const central: Central = {
    publicacionesVivas: async () => pubs,
    claveZernio: async (p) => claves[p] ?? null,
    guardarMetricas: async (f) => {
      guardados.push(f);
    },
    anotarError: async (e) => {
      errores.push(e);
    },
    avisosDesde: async (codigo, desde) => {
      pedidos.push([codigo, desde]);
      return avisos[codigo] ?? [];
    },
    ultimoTope: async (desde, hasta) => {
      pedidos.push(['tope_tiempo', desde, hasta]);
      return tope;
    },
  };
  return { central, guardados, errores, pedidos, ids: () => guardados.flat().map((m) => m.publicacion_id) };
}

/** Zernio: por clave y red, las páginas de ids que da (vacío = página vacía); «429» como página da ese estado. */
function zernio(paginas: Record<string, (string[] | 429)[]>, alPedir: () => void = () => {}) {
  const llamadas: string[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    alPedir();
    const url = new URL(String(entrada));
    const clave = String(new Headers(init?.headers).get('Authorization')).replace('Bearer ', '');
    const red = url.searchParams.get('platform');
    const n = Number(url.searchParams.get('page'));
    llamadas.push(`${clave}/${red}/${n}/${url.searchParams.get('fromDate')}`);
    const todas = paginas[`${clave}/${red}`] ?? [[]];
    const p = todas[n - 1] ?? [];
    if (p === 429) return Response.json({ error: 'Too many requests' }, { status: 429 });
    return Response.json({ posts: p.map((id) => ({ ...base, _id: id, latePostId: null, platform: red })), pagination: { pages: todas.length } });
  }) as typeof fetch;
  return { f, llamadas };
}

Deno.test('tope de tiempo: guarda lo leído de la red a medias, anota tope_tiempo sin persona ni cliente (la siguiente va en el texto) y acaba bien', async () => {
  const d = centralDoble([pub('PUB-M2', MATEO, 'm2'), pub('PUB-M4', MATEO, 'm4'), pub('PUB-L', LUCIA, 'l1')], { [MATEO]: 'km', [LUCIA]: 'kl' });
  let t = 0;
  // Cada página de Zernio tarda 30 s: con 90 s de presupuesto se piden 3 de las 5 de Mateo y Lucía no se empieza.
  const z = zernio({ 'km/instagram': [['m1'], ['m2'], ['m3'], ['m4'], ['m5']], 'kl/instagram': [['l1']] }, () => (t += 30_000));
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA, reloj: () => t });
  igual(z.llamadas.map((l) => l.split('/').slice(0, 3).join('/')), ['km/instagram/1', 'km/instagram/2', 'km/instagram/3']);
  igual(d.ids(), ['PUB-M2']);
  igual(r.leidas, 1);
  // Revisión: sin persona ni cliente (solo lo ve el superadmin y nadie con sesión puede escribir uno igual).
  igual(d.errores.map((e) => [e.codigo, e.persona_id, e.cliente_id]), [['tope_tiempo', null, null]]);
  if (!d.errores[0].texto.includes(`[siguiente: ${LUCIA}]`)) throw new Error(d.errores[0].texto);
  igual(r.errores, [{ persona_id: null, codigo: 'tope_tiempo' }]);
});

Deno.test('orden justo: empieza por la persona del último tope_tiempo (la que se quedó sin leer) y luego da la vuelta', async () => {
  const d = centralDoble(
    [pub('PUB-A', ANA, 'a1'), pub('PUB-M', MATEO, 'm1'), pub('PUB-L', LUCIA, 'l1')],
    { [MATEO]: 'km', [LUCIA]: 'kl', [ANA]: 'ka' },
    {},
    `Se acabó el tiempo. [siguiente: ${LUCIA}]`,
  );
  const z = zernio({ 'km/instagram': [['m1']], 'kl/instagram': [['l1']], 'ka/instagram': [['a1']] });
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(z.llamadas.map((l) => l.split('/')[0]), ['kl', 'ka', 'km']);
  igual(d.ids(), ['PUB-L', 'PUB-A', 'PUB-M']);
  // Solo el aviso de la hora anterior (90 min) y nunca uno con fecha futura.
  igual(d.pedidos.find(([c]) => c === 'tope_tiempo'), ['tope_tiempo', '2026-12-16T08:30:00.000Z', AHORA.toISOString()]);
});

Deno.test('tope entre dos personas: el aviso apunta a la siguiente sin empezar y la hora siguiente empieza por ella', async () => {
  // Por id: Mateo (…05), Lucía (…06), Ana (…07). Cada página tarda 50 s: Mateo y Lucía se leen enteras y Ana no empieza.
  const pubs = [pub('PUB-A', ANA, 'a1'), pub('PUB-M', MATEO, 'm1'), pub('PUB-L', LUCIA, 'l1')];
  const claves = { [MATEO]: 'km', [LUCIA]: 'kl', [ANA]: 'ka' };
  const paginas = { 'km/instagram': [['m1']], 'kl/instagram': [['l1']], 'ka/instagram': [['a1']] };
  const d = centralDoble(pubs, claves);
  let t = 0;
  const z = zernio(paginas, () => (t += 50_000));
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA, reloj: () => t });
  igual(d.ids(), ['PUB-M', 'PUB-L']);
  igual(d.errores.map((e) => e.codigo), ['tope_tiempo']);
  const texto = d.errores[0].texto;
  if (!texto.includes(`[siguiente: ${ANA}]`) || !texto.includes('1 persona(s) sin leer') || texto.includes('a medias')) throw new Error(texto);
  // La hora siguiente lee ese mismo aviso: Ana primero.
  const d2 = centralDoble(pubs, claves, {}, texto);
  const z2 = zernio(paginas);
  await leerMetricasHora({ central: d2.central, fetch: z2.f, ahora: AHORA });
  igual(z2.llamadas.map((l) => l.split('/')[0]), ['ka', 'km', 'kl']);
});

Deno.test('un puntero a una persona que ya no está empieza por la siguiente por id; un aviso sin puntero no rota', async () => {
  const pubs = [pub('PUB-A', ANA, 'a1'), pub('PUB-M', MATEO, 'm1'), pub('PUB-L', LUCIA, 'l1')];
  const claves = { [MATEO]: 'km', [LUCIA]: 'kl', [ANA]: 'ka' };
  const paginas = { 'km/instagram': [['m1']], 'kl/instagram': [['l1']], 'ka/instagram': [['a1']] };
  // …055 va entre Mateo (…05) y Lucía (…06).
  const d = centralDoble(pubs, claves, {}, '[siguiente: 00000000-0000-4000-a000-0000000000055]');
  const z = zernio(paginas);
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(z.llamadas.map((l) => l.split('/')[0]), ['kl', 'ka', 'km']);
  const d2 = centralDoble(pubs, claves, {}, 'texto sin puntero');
  const z2 = zernio(paginas);
  await leerMetricasHora({ central: d2.central, fetch: z2.f, ahora: AHORA });
  igual(z2.llamadas.map((l) => l.split('/')[0]), ['km', 'kl', 'ka']);
});

Deno.test('cada llamada a Zernio lleva un tiempo máximo (AbortSignal)', async () => {
  const d = centralDoble([pub('PUB-M', MATEO, 'm1')], { [MATEO]: 'km' });
  const señales: unknown[] = [];
  const f = (async (_e: string | URL | Request, init?: RequestInit) => {
    señales.push(init?.signal);
    return Response.json({ posts: [], pagination: { pages: 1 } });
  }) as typeof fetch;
  await leerMetricasHora({ central: d.central, fetch: f, ahora: AHORA });
  igual(señales.length, 1);
  if (!(señales[0] instanceof AbortSignal)) throw new Error('sin señal');
});

Deno.test('una página vacía es el fin de esa red (aunque Zernio diga que hay más)', async () => {
  const d = centralDoble([pub('PUB-M', MATEO, 'm1')], { [MATEO]: 'km' });
  const z = zernio({ 'km/instagram': [['m1'], [], ['m3'], ['m4']] });
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(z.llamadas.length, 2);
  igual(d.ids(), ['PUB-M']);
  igual(r.errores, []);
});

Deno.test('un 429 en TikTok no pierde Instagram: se guarda Instagram y el fallo se anota', async () => {
  const d = centralDoble([pub('PUB-T', MATEO, 't1', 'tiktok'), pub('PUB-I', MATEO, 'i1', 'instagram')], { [MATEO]: 'km' });
  const z = zernio({ 'km/tiktok': [429], 'km/instagram': [['i1']] });
  const r = await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.ids(), ['PUB-I']);
  igual(d.errores.map((e) => [e.codigo, e.persona_id]), [['zernio_429', MATEO]]);
  igual(r.leidas, 1);
});

Deno.test('guarda por red: una llamada a guardarMetricas por cada red leída', async () => {
  const d = centralDoble([pub('PUB-T', MATEO, 't1', 'tiktok'), pub('PUB-I', MATEO, 'i1', 'instagram')], { [MATEO]: 'km' });
  const z = zernio({ 'km/tiktok': [['t1']], 'km/instagram': [['i1']] });
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(d.guardados.map((g) => g.map((m) => m.publicacion_id)), [['PUB-T'], ['PUB-I']]);
});

Deno.test('un post de hace 6 meses SÍ se pide (desde su fecha) y se guarda', async () => {
  const d = centralDoble([pub('PUB-VIEJA', MATEO, 'v1', 'instagram', '2026-06-10T09:00:00Z'), pub('PUB-NUEVA', MATEO, 'n1')], { [MATEO]: 'km' });
  const z = zernio({ 'km/instagram': [['n1'], ['v1']] });
  await leerMetricasHora({ central: d.central, fetch: z.f, ahora: AHORA });
  igual(z.llamadas, ['km/instagram/1/2026-06-10', 'km/instagram/2/2026-06-10']);
  igual(d.ids().sort(), ['PUB-NUEVA', 'PUB-VIEJA']);
});

Deno.test('sin_clave se anota como mucho una vez al día por persona', async () => {
  const d = centralDoble(
    [pub('PUB-A', ANA, 'a1'), pub('PUB-L', LUCIA, 'l1')],
    {},
    { sin_clave: [{ persona_id: ANA, creado_en: '2026-12-16T03:00:00Z' }] },
  );
  const r = await leerMetricasHora({ central: d.central, fetch: zernio({}).f, ahora: AHORA });
  // Ana ya se anotó hoy: no se repite. Lucía, sí. Las dos salen en el resultado.
  igual(d.errores.map((e) => [e.codigo, e.persona_id]), [['sin_clave', LUCIA]]);
  igual(r.errores.map((e) => e.persona_id).sort(), [ANA, LUCIA].sort());
  igual(d.pedidos.find(([c]) => c === 'sin_clave'), ['sin_clave', '2026-12-15T10:00:00.000Z']);
});

Deno.test('por PostgREST: ultimoTope pide el último tope_tiempo SIN persona (nadie con sesión puede escribirlo), entre desde y hasta, uno solo', async () => {
  const pedidas: URL[] = [];
  const f = (async (entrada: string | URL | Request) => {
    pedidas.push(new URL(String(entrada)));
    return Response.json([{ texto: `x [siguiente: ${LUCIA}]` }]);
  }) as typeof fetch;
  const c = centralPorRest({ url: 'http://central.prueba', clave: 's', fetch: f });
  igual(await c.ultimoTope!('2026-12-16T08:30:00.000Z', '2026-12-16T10:00:00.000Z'), `x [siguiente: ${LUCIA}]`);
  const q = pedidas[0].searchParams;
  igual(
    [pedidas[0].pathname, q.get('select'), q.get('sitio'), q.get('codigo'), q.get('persona_id'), q.get('and'), q.get('order'), q.get('limit')],
    ['/rest/v1/error_app', 'texto', 'eq.metricas-hora', 'eq.tope_tiempo', 'is.null', '(creado_en.gte.2026-12-16T08:30:00.000Z,creado_en.lte.2026-12-16T10:00:00.000Z)', 'creado_en.desc', '1'],
  );
  const vacio = centralPorRest({ url: 'http://central.prueba', clave: 's', fetch: (async () => Response.json([])) as typeof fetch });
  igual(await vacio.ultimoTope!('a', 'b'), null);
});

Deno.test('por PostgREST: avisosDesde pide los avisos de metricas-hora de ese código desde esa hora, el último primero', async () => {
  const pedidas: URL[] = [];
  const f = (async (entrada: string | URL | Request) => {
    pedidas.push(new URL(String(entrada)));
    return Response.json([{ persona_id: LUCIA, creado_en: '2026-12-16T09:01:30Z' }]);
  }) as typeof fetch;
  const v = await centralPorRest({ url: 'http://central.prueba', clave: 's', fetch: f }).avisosDesde!('tope_tiempo', '2026-12-16T08:30:00.000Z');
  igual(v, [{ persona_id: LUCIA, creado_en: '2026-12-16T09:01:30Z' }]);
  const u = pedidas[0];
  igual(
    [u.pathname, u.searchParams.get('sitio'), u.searchParams.get('codigo'), u.searchParams.get('creado_en'), u.searchParams.get('order'), u.searchParams.get('select')],
    ['/rest/v1/error_app', 'eq.metricas-hora', 'eq.tope_tiempo', 'gte.2026-12-16T08:30:00.000Z', 'creado_en.desc', 'persona_id,creado_en'],
  );
});
