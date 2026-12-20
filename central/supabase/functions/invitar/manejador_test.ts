// deno test -A (en esta carpeta). La función entera con un fetch inyectado que hace de PostgREST y de Auth.
import { crearManejador, codigoUnirme, leerCodigoUnirme } from './manejador.ts';

function igual(a: unknown, b: unknown): void {
  const x = JSON.stringify(a);
  const y = JSON.stringify(b);
  if (x !== y) throw new Error(`Distintos:\n  tengo  ${x}\n  espero ${y}`);
}

const CENTRAL = 'http://kong:8000';
const SERVICIO = 'clave-servicio';
const ANON = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.firma';
const JWT = 'jwt-de-navarro';
const PUBLICO = 'http://127.0.0.1:54321';
const APP = 'http://127.0.0.1:4317';

// El mismo código que fija app/pruebas/lib/unirme.test.ts: la app y la función hablan el mismo formato.
const CODIGO_FIJO = 'eyJ1cmwiOiJodHRwOi8vMTI3LjAuMC4xOjU0MzIxIiwiYW5vbiI6ImV5SmhiR2NpT2lKSVV6STFOaUo5LmV5SnliMnhsSWpvaVlXNXZiaUo5LmZpcm1hIn0';

type Vista = { metodo: string; url: string; cabeceras: Headers; cuerpo: unknown };

function mundo(o: { puede?: boolean; invite?: { status: number; cuerpo: unknown }; rpcStatus?: number; solicitud?: boolean } = {}) {
  const vistas: Vista[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    const cabeceras = new Headers(init?.headers);
    vistas.push({ metodo: init?.method ?? 'GET', url: url.toString(), cabeceras, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.origin !== CENTRAL) throw new Error(`fuera de la prueba: ${url}`);
    if (url.pathname === '/rest/v1/rpc/puede_dar_rol') {
      if (o.rpcStatus) return Response.json({ message: 'JWT expired' }, { status: o.rpcStatus });
      return Response.json(o.puede ?? true);
    }
    // Hallazgo 17: la invitación guardada (solicitud_acceso aprobada y viva) que la función busca antes de mandar el email.
    if (url.pathname === '/rest/v1/solicitud_acceso') return Response.json(o.solicitud === false ? [] : [{ id: 'S-1' }]);
    if (url.pathname === '/auth/v1/invite') {
      const r = o.invite ?? { status: 200, cuerpo: { id: 'u-nuevo' } };
      return Response.json(r.cuerpo, { status: r.status });
    }
    throw new Error(`ruta no esperada: ${url.pathname}`);
  }) as typeof fetch;
  return { f, vistas };
}

const env = (extra: Record<string, string> = {}) => ({ SUPABASE_URL: CENTRAL, SUPABASE_SERVICE_ROLE_KEY: SERVICIO, SUPABASE_ANON_KEY: ANON, MCLIPS_URL_PUBLICA: PUBLICO, ...extra });
const cuerpo = (extra: Record<string, unknown> = {}) => ({ email: ' Nuevo@Prueba.local ', cliente: 'C-HUGO', rol: 'clipper', app: APP, ...extra });
const pedir = (c: unknown, cab: Record<string, string> = { Authorization: `Bearer ${JWT}` }) =>
  new Request('http://f/invitar', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON, ...cab }, body: JSON.stringify(c) });

Deno.test('el código lleva la URL y la anon, y se lee igual que en la app', () => {
  igual(codigoUnirme({ url: PUBLICO, anon: ANON }), CODIGO_FIJO);
  igual(leerCodigoUnirme(CODIGO_FIJO), { url: PUBLICO, anon: ANON });
  igual(leerCodigoUnirme('basura'), null);
});

Deno.test('sin JWT responde 401 y no llama a nada', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo(), {}));
  igual(r.status, 401);
  igual(m.vistas, []);
});

Deno.test('solo POST', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(new Request('http://f/invitar', { method: 'GET', headers: { Authorization: `Bearer ${JWT}` } }));
  igual(r.status, 405);
});

Deno.test('datos malos: 400 sin llamar al central (email, rol superadmin o app que no es http)', async () => {
  for (const malo of [{ email: 'no-es-email' }, { rol: 'superadmin' }, { rol: 'jefe' }, { cliente: '' }, { app: 'javascript:alert(1)' }]) {
    const m = mundo();
    const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo(malo)));
    igual([JSON.stringify(malo), r.status], [JSON.stringify(malo), 400]);
    igual(m.vistas, []);
  }
});

Deno.test('comprueba con el JWT de quien llama (puede_dar_rol) y luego invita con la clave de servicio', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(r.status, 200);
  igual(await r.json(), { enviado: true });
  igual(m.vistas.length, 3);
  const [rpc, , inv] = m.vistas;
  igual([rpc.metodo, rpc.url], ['POST', `${CENTRAL}/rest/v1/rpc/puede_dar_rol`]);
  igual(rpc.cabeceras.get('Authorization'), `Bearer ${JWT}`);
  igual(rpc.cabeceras.get('apikey'), ANON);
  igual(rpc.cuerpo, { cliente: 'C-HUGO', rol: 'clipper' });
  igual(inv.metodo, 'POST');
  igual(inv.cabeceras.get('Authorization'), `Bearer ${SERVICIO}`);
  igual(inv.cuerpo, { email: 'nuevo@prueba.local' });
  const u = new URL(inv.url);
  igual(u.pathname, '/auth/v1/invite');
  const vuelta = new URL(u.searchParams.get('redirect_to')!);
  igual(`${vuelta.origin}${vuelta.pathname}`, `${APP}/bienvenida`);
  igual(leerCodigoUnirme(vuelta.searchParams.get('unirme')!), { url: PUBLICO, anon: ANON });
});

Deno.test('la clave de servicio nunca va en el enlace, aunque llegue como apikey o sea la única que hay', async () => {
  // Sin SUPABASE_ANON_KEY y con la de servicio como apikey: no hay clave pública que dar → 500, sin invitar.
  const m = mundo();
  const r = await crearManejador({ env: { SUPABASE_URL: CENTRAL, SUPABASE_SERVICE_ROLE_KEY: SERVICIO }, fetch: m.f })(pedir(cuerpo(), { Authorization: `Bearer ${JWT}`, apikey: SERVICIO }));
  igual(r.status, 500);
  igual(m.vistas.some((v) => v.url.includes('/auth/v1/invite')), false);
  // Un JWT con role service_role tampoco sirve de anon.
  const servicioJwt = `x.${btoa(JSON.stringify({ role: 'service_role' })).replace(/=+$/, '')}.y`;
  const m2 = mundo();
  const r2 = await crearManejador({ env: { SUPABASE_URL: CENTRAL, SUPABASE_SERVICE_ROLE_KEY: SERVICIO, SUPABASE_ANON_KEY: servicioJwt }, fetch: m2.f })(pedir(cuerpo(), { Authorization: `Bearer ${JWT}`, apikey: servicioJwt }));
  igual(r2.status, 500);
  // Sin anon en el entorno, la apikey pública de quien llama vale.
  const m3 = mundo();
  const r3 = await crearManejador({ env: { SUPABASE_URL: CENTRAL, SUPABASE_SERVICE_ROLE_KEY: SERVICIO }, fetch: m3.f })(pedir(cuerpo()));
  igual(r3.status, 200);
  const enlace = new URL(new URL(m3.vistas[2].url).searchParams.get('redirect_to')!);
  igual(leerCodigoUnirme(enlace.searchParams.get('unirme')!)?.anon, ANON);
  for (const v of [...m.vistas, ...m2.vistas, ...m3.vistas]) igual(v.url.includes(SERVICIO), false);
});

Deno.test('si no puede dar ese rol: 403 y no invita', async () => {
  const m = mundo({ puede: false });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ rol: 'admin' })));
  igual(r.status, 403);
  igual(m.vistas.map((v) => new URL(v.url).pathname), ['/rest/v1/rpc/puede_dar_rol']);
});

Deno.test('hallazgo 17: busca con la clave de servicio una solicitud_acceso aprobada y viva de ese email, cliente y rol', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f, ahora: () => new Date('2026-12-20T12:00:00Z') })(pedir(cuerpo()));
  igual(r.status, 200);
  const sol = m.vistas[1];
  const u = new URL(sol.url);
  igual([sol.metodo, u.pathname], ['GET', '/rest/v1/solicitud_acceso']);
  igual(sol.cabeceras.get('Authorization'), `Bearer ${SERVICIO}`);
  igual(Object.fromEntries(u.searchParams), {
    select: 'id',
    email: 'eq.nuevo@prueba.local',
    cliente_id: 'eq.C-HUGO',
    rol: 'eq.clipper',
    estado: 'eq.aprobada',
    eliminado_en: 'is.null',
    creado_en: 'gt.2026-12-06T12:00:00.000Z',
    limit: '1',
  });
});

Deno.test('hallazgo 17: sin invitación guardada (aprobada y viva) responde 403 sin_invitacion y no llama a invite', async () => {
  const m = mundo({ solicitud: false });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(r.status, 403);
  igual((await r.json()).error, 'sin_invitacion');
  igual(m.vistas.some((v) => v.url.includes('/auth/v1/invite')), false);
});

Deno.test('JWT caducado o falso (PostgREST 401): 401 y no invita', async () => {
  const m = mundo({ rpcStatus: 401 });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(r.status, 401);
  igual(m.vistas.length, 1);
});

Deno.test('si ya tiene cuenta, no manda email: enviado false y motivo ya_tiene_cuenta', async () => {
  const m = mundo({ invite: { status: 422, cuerpo: { code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' } } });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(r.status, 200);
  igual(await r.json(), { enviado: false, motivo: 'ya_tiene_cuenta' });
});

Deno.test('Auth con su límite de emails: 429 limite; otro fallo: 502', async () => {
  const m = mundo({ invite: { status: 429, cuerpo: { error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' } } });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(r.status, 429);
  igual((await r.json()).error, 'limite');
  const m2 = mundo({ invite: { status: 500, cuerpo: { msg: 'Error sending invite email' } } });
  const r2 = await crearManejador({ env: env(), fetch: m2.f })(pedir(cuerpo()));
  igual(r2.status, 502);
});

Deno.test('S2-8: el servidor del cuerpo no cuenta; sin MCLIPS_URL_PUBLICA, SUPABASE_URL (en el proyecto real, la pública)', async () => {
  const m = mundo();
  const { MCLIPS_URL_PUBLICA: _, ...sinPublica } = env();
  const r = await crearManejador({ env: sinPublica, fetch: m.f })(pedir(cuerpo({ servidor: 'https://central-del-atacante.es' })));
  igual(r.status, 200);
  const enlace = new URL(new URL(m.vistas[2].url).searchParams.get('redirect_to')!);
  igual(leerCodigoUnirme(enlace.searchParams.get('unirme')!)?.url, CENTRAL);
});

Deno.test('S2-8: un servidor ajeno en el cuerpo no entra en el enlace del email', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ servidor: 'https://central-del-atacante.es' })));
  igual(r.status, 200);
  const enlace = new URL(new URL(m.vistas[2].url).searchParams.get('redirect_to')!);
  igual(leerCodigoUnirme(enlace.searchParams.get('unirme')!)?.url, PUBLICO);
});
