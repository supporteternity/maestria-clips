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

type Otra = { cliente_id: string; rol: string };
function mundo(o: { puede?: boolean; invite?: { status: number; cuerpo: unknown }; enlace?: { status: number; cuerpo: unknown }; rpcStatus?: number; solicitud?: boolean; hoy?: number; otras?: Otra[]; puedeEn?: (cliente: string, rol: string) => boolean; miembro?: boolean; apunteStatus?: number } = {}) {
  const vistas: Vista[] = [];
  const f = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(entrada));
    const cabeceras = new Headers(init?.headers);
    vistas.push({ metodo: init?.method ?? 'GET', url: url.toString(), cabeceras, cuerpo: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.origin !== CENTRAL) throw new Error(`fuera de la prueba: ${url}`);
    if (url.pathname === '/rest/v1/rpc/puede_dar_rol') {
      if (o.rpcStatus) return Response.json({ message: 'JWT expired' }, { status: o.rpcStatus });
      const b = JSON.parse(String(init?.body)) as { cliente: string; rol: string };
      return Response.json(o.puedeEn ? o.puedeEn(b.cliente, b.rol) : (o.puede ?? true));
    }
    // Hallazgo A1 (auditoría 21-dic): las otras invitaciones vivas de ese email (otro cliente u otro rol).
    if (url.pathname === '/rest/v1/solicitud_acceso' && url.searchParams.has('or')) return Response.json(o.otras ?? []);
    // Ya tiene cuenta: la persona de ese email y su membresía en ese cliente con ese rol.
    if (url.pathname === '/rest/v1/persona') return Response.json(o.miembro ? [{ id: 'P-ANA' }] : []);
    if (url.pathname === '/rest/v1/membresia') return Response.json(o.miembro && url.searchParams.get('persona_id') === 'eq.P-ANA' ? [{ id: 'M-1' }] : []);
    // Hallazgo 17: la invitación guardada (solicitud_acceso aprobada y viva) que la función busca antes de mandar el email.
    // A1: el freno del modo enlace pregunta las solicitudes del cliente en 24 h (sin filtro de email).
    if (url.pathname === '/rest/v1/solicitud_acceso' && !url.searchParams.has('email')) return Response.json(Array.from({ length: o.hoy ?? 1 }, (_, i) => ({ id: `S-${i}` })));
    if (url.pathname === '/rest/v1/solicitud_acceso') return Response.json(o.solicitud === false ? [] : [{ id: 'S-1' }]);
    // 20261231000700: el apunte del cliente del enlace (enlace_invitacion), antes de pedirlo a Auth.
    if (url.pathname === '/rest/v1/enlace_invitacion') return new Response(null, { status: o.apunteStatus ?? 201 });
    if (url.pathname === '/auth/v1/admin/generate_link') {
      const r = o.enlace ?? { status: 200, cuerpo: { id: 'u-nuevo', action_link: `${CENTRAL}/auth/v1/verify?token=t0k&type=invite`, email_otp: '123456', hashed_token: 'h' } };
      return Response.json(r.cuerpo, { status: r.status });
    }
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

// A1 · invitar sin SMTP: modo "enlace" con /auth/v1/admin/generate_link (no manda email; devuelve action_link).
Deno.test('A1: modo enlace pide generate_link (tipo invite, con la vuelta a la app) y devuelve solo el action_link', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f, ahora: () => new Date('2026-12-20T12:00:00Z') })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 200);
  igual(await r.json(), { enlace: `${CENTRAL}/auth/v1/verify?token=t0k&type=invite` });
  const rutas = m.vistas.map((v) => new URL(v.url).pathname);
  igual(rutas.includes('/auth/v1/invite'), false);
  const gen = m.vistas.find((v) => v.url.includes('/auth/v1/admin/generate_link'))!;
  igual(gen.metodo, 'POST');
  igual(gen.cabeceras.get('Authorization'), `Bearer ${SERVICIO}`);
  const c = gen.cuerpo as { type: string; email: string; redirect_to: string };
  igual([c.type, c.email], ['invite', 'nuevo@prueba.local']);
  const vuelta = new URL(c.redirect_to);
  igual(`${vuelta.origin}${vuelta.pathname}`, `${APP}/bienvenida`);
  igual(leerCodigoUnirme(vuelta.searchParams.get('unirme')!), { url: PUBLICO, anon: ANON });
  // El freno: solicitudes del cliente en las últimas 24 h.
  const freno = m.vistas.find((v) => v.url.includes('/rest/v1/solicitud_acceso') && !new URL(v.url).searchParams.has('email'))!;
  const q = new URL(freno.url).searchParams;
  igual([q.get('cliente_id'), q.get('creado_en')], ['eq.C-HUGO', 'gt.2026-12-19T12:00:00.000Z']);
});

Deno.test('A1: modo enlace también exige permiso e invitación guardada antes (sin generate_link)', async () => {
  for (const o of [{ puede: false }, { solicitud: false }, { rpcStatus: 401 }]) {
    const m = mundo(o);
    const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
    igual([JSON.stringify(o), r.ok], [JSON.stringify(o), false]);
    igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
  }
});

Deno.test('A1: freno de 20 al día por cliente: con más de 20 solicitudes en 24 h, 429 limite y sin enlace', async () => {
  const m = mundo({ hoy: 21 });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 429);
  igual((await r.json()).error, 'limite');
  igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
  // 20 justas (la de ahora incluida) aún valen.
  const m2 = mundo({ hoy: 20 });
  igual((await crearManejador({ env: env(), fetch: m2.f })(pedir(cuerpo({ modo: 'enlace' })))).status, 200);
});

Deno.test('A1: 422 email_exists en modo enlace: 200 sin enlace, motivo ya_tiene_cuenta y un mensaje claro', async () => {
  const m = mundo({ enlace: { status: 422, cuerpo: { code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' } } });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 200);
  const d = await r.json();
  igual([d.enlace, d.motivo], [null, 'ya_tiene_cuenta']);
  igual(/ya tiene cuenta/.test(d.mensaje), true);
});

Deno.test('A1: otro fallo de generate_link: 502 sin enlace', async () => {
  const m = mundo({ enlace: { status: 500, cuerpo: { msg: 'boom' } } });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 502);
  igual((await r.json()).error, 'enlace');
});

// Auditoría 21-dic · A1: el action_link confirma el email al abrirlo, y al confirmarse TODAS las invitaciones vivas de
// ese email pasan a membresía. Quien invita no puede llevarse así las de otros clientes u otros roles que él no da.
Deno.test('A1 auditoría: sin enlace si el email tiene invitaciones vivas que quien invita no podría dar (otro cliente u otro rol)', async () => {
  const m = mundo({ otras: [{ cliente_id: 'C-OTRO', rol: 'admin' }], puedeEn: (c) => c === 'C-HUGO' });
  const r = await crearManejador({ env: env(), fetch: m.f, ahora: () => new Date('2026-12-20T12:00:00Z') })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 409);
  const d = await r.json();
  igual(d.error, 'otras_invitaciones');
  igual(/por email/.test(d.mensaje), true);
  igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
  // La consulta: aprobadas, vivas, de menos de 14 días y que no sean este cliente y este rol.
  const q = new URL(m.vistas.find((v) => new URL(v.url).searchParams.has('or'))!.url).searchParams;
  igual(Object.fromEntries(q), {
    select: 'cliente_id,rol',
    email: 'eq.nuevo@prueba.local',
    estado: 'eq.aprobada',
    eliminado_en: 'is.null',
    creado_en: 'gt.2026-12-06T12:00:00.000Z',
    or: '(cliente_id.neq.C-HUGO,rol.neq.clipper)',
    limit: '50',
  });
});

// Decisión del dueño (21-dic, opción a): el enlace solo para quien no tiene invitaciones en otros clientes, aunque
// quien invita también esté en ellos. Si no, el que abra el enlace se llevaría las de todos esos clientes.
Deno.test('A1 opción a: con invitaciones en otro cliente no hay enlace, aunque quien invita pueda darlas (sin preguntarlo)', async () => {
  const m = mundo({ otras: [{ cliente_id: 'C-DOS', rol: 'clipper' }] });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 409);
  const d = await r.json();
  igual(d.error, 'otras_invitaciones');
  igual(/otros clientes/.test(d.mensaje) && /por email/.test(d.mensaje), true);
  igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
  // Solo la comprobación de su propio rol: la del otro cliente ya no se pregunta.
  igual(m.vistas.filter((v) => v.url.endsWith('/rpc/puede_dar_rol')).map((v) => v.cuerpo), [{ cliente: 'C-HUGO', rol: 'clipper' }]);
});

Deno.test('A1 opción a: en el mismo cliente con otro rol que quien invita puede dar, sí hay enlace (lo pregunta con SU JWT)', async () => {
  const m = mundo({ otras: [{ cliente_id: 'C-HUGO', rol: 'usuario' }] });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 200);
  igual(typeof (await r.json()).enlace, 'string');
  const rpcs = m.vistas.filter((v) => v.url.endsWith('/rpc/puede_dar_rol'));
  igual(rpcs.map((v) => v.cuerpo), [{ cliente: 'C-HUGO', rol: 'clipper' }, { cliente: 'C-HUGO', rol: 'usuario' }]);
  igual(rpcs[1].cabeceras.get('Authorization'), `Bearer ${JWT}`);
});

Deno.test('A1 opción a: en el mismo cliente con un rol que quien invita no puede dar, 409 sin enlace', async () => {
  const m = mundo({ otras: [{ cliente_id: 'C-HUGO', rol: 'admin' }], puedeEn: (_c, r) => r === 'clipper' });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 409);
  igual((await r.json()).error, 'otras_invitaciones');
  igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
});

Deno.test('A1 auditoría: el modo email no mira las otras invitaciones (el enlace solo llega al buzón de esa persona)', async () => {
  const m = mundo({ otras: [{ cliente_id: 'C-OTRO', rol: 'admin' }], puedeEn: (c) => c === 'C-HUGO' });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(r.status, 200);
  igual(await r.json(), { enviado: true });
});

// Auditoría 21-dic · si ya confirmó su cuenta, la función SQL invitar le da la membresía al momento y no guarda solicitud.
Deno.test('A1 auditoría: sin solicitud pero ya con esa membresía (cuenta confirmada): 200 ya_tiene_cuenta, no 403', async () => {
  const m = mundo({ solicitud: false, miembro: true });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 200);
  const d = await r.json();
  igual([d.enlace, d.motivo], [null, 'ya_tiene_cuenta']);
  igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
  const mem = new URL(m.vistas.find((v) => v.url.includes('/rest/v1/membresia'))!.url).searchParams;
  igual([mem.get('cliente_id'), mem.get('rol'), mem.get('eliminado_en')], ['eq.C-HUGO', 'eq.clipper', 'is.null']);
  const per = new URL(m.vistas.find((v) => v.url.includes('/rest/v1/persona'))!.url).searchParams;
  igual(per.get('email'), 'eq.nuevo@prueba.local');
  // Modo email: igual, sin mandar nada.
  const m2 = mundo({ solicitud: false, miembro: true });
  const r2 = await crearManejador({ env: env(), fetch: m2.f })(pedir(cuerpo()));
  igual([r2.status, await r2.json()], [200, { enviado: false, motivo: 'ya_tiene_cuenta' }]);
  igual(m2.vistas.some((v) => v.url.includes('/auth/v1/invite')), false);
});

Deno.test('A1 auditoría: el freno de 20 al día solo cuenta las invitaciones del equipo (aprobadas), no las de «Pide acceso»', async () => {
  const m = mundo();
  await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  const freno = m.vistas.find((v) => v.url.includes('/rest/v1/solicitud_acceso') && !new URL(v.url).searchParams.has('email'))!;
  igual(new URL(freno.url).searchParams.get('estado'), 'eq.aprobada');
});

// Opción a (20261231000700): al abrir el enlace, la base solo da el cliente apuntado. El apunte va antes que el enlace.
Deno.test('A1 opción a: apunta el cliente del enlace (enlace_invitacion, clave de servicio, vale el último) antes de generate_link', async () => {
  const m = mundo();
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 200);
  const rutas = m.vistas.map((v) => new URL(v.url).pathname);
  const i = rutas.indexOf('/rest/v1/enlace_invitacion');
  igual(i >= 0 && i < rutas.indexOf('/auth/v1/admin/generate_link'), true);
  const v = m.vistas[i];
  igual([v.metodo, v.cuerpo], ['POST', { email: 'nuevo@prueba.local', cliente_id: 'C-HUGO' }]);
  igual(new URL(v.url).searchParams.get('on_conflict'), 'email');
  igual(/resolution=merge-duplicates/.test(v.cabeceras.get('Prefer') ?? ''), true);
  igual(v.cabeceras.get('Authorization'), `Bearer ${SERVICIO}`);
});

Deno.test('A1 opción a: si no se puede apuntar el cliente, 502 y sin enlace', async () => {
  const m = mundo({ apunteStatus: 500 });
  const r = await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo({ modo: 'enlace' })));
  igual(r.status, 502);
  igual(m.vistas.some((v) => v.url.includes('generate_link')), false);
});

Deno.test('A1 opción a: el modo email no apunta nada', async () => {
  const m = mundo();
  await crearManejador({ env: env(), fetch: m.f })(pedir(cuerpo()));
  igual(m.vistas.some((v) => v.url.includes('enlace_invitacion')), false);
});
