// Manejador de la Edge Function `invitar` (V2-FR-012, V2-FR-094): envía el email de invitación con el enlace para entrar.
// La app ya guardó la invitación con la función SQL `invitar` (con el JWT de la persona). Aquí:
// 1. Se comprueba con el JWT de quien llama que puede dar ese rol en ese cliente (`puede_dar_rol` por PostgREST).
// 2. Se exige la invitación ya guardada (solicitud_acceso aprobada y viva) de ese email, cliente y rol (hallazgo 17).
// 3. Se pide a Auth (con la clave de servicio, que nunca sale de aquí) el email de invitación. El enlace vuelve a
//    <app>/bienvenida?unirme=<código>, y el código lleva la URL del servidor y la clave pública (anon), nunca la de servicio.
//    A1 · con {"modo":"enlace"} (central sin SMTP) no manda email: pide el enlace a /auth/v1/admin/generate_link y lo
//    devuelve para que quien invita lo copie. Las llamadas admin no tienen límite de ritmo: freno de 20 al día por cliente.
//    Auditoría 21-dic: abrir ese enlace confirma el email, y al confirmarse TODAS las invitaciones vivas de ese email pasan
//    a membresía (membresias_invitadas). Decisión del dueño (21-dic, opción a): el enlace solo es para quien no tiene
//    invitaciones en otros clientes; en el mismo cliente, solo si quien invita podría dar también esos otros roles.
//    Y antes de pedir el enlace apunta su cliente en enlace_invitacion (20261231000700): al abrirlo, la base solo da
//    las invitaciones de ese cliente, aunque otro invite a ese email mientras tanto.
// Sin supabase-js: solo `fetch`, inyectable en las pruebas. Va sin verify_jwt (Preparar publica así todas las funciones):
// el JWT lo comprueba PostgREST en el paso 1.
type Entorno = Record<string, string | undefined>;

const ROLES = ['admin', 'director', 'admin_clippers', 'clipper', 'usuario'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const responder = (cuerpo: unknown, status = 200) => Response.json(cuerpo, { status });
const fallo = (error: string, mensaje: string, status: number) => responder({ error, mensaje }, status);

function b64url(texto: string): string {
  const bytes = new TextEncoder().encode(texto);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function deB64url(texto: string): string {
  const b = texto.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Código del enlace: base64url de {"url","anon"}. El mismo formato lee app/src/lib/central/config.ts (leerEnlaceUnirme). */
export function codigoUnirme(d: { url: string; anon: string }): string {
  return b64url(JSON.stringify({ url: d.url, anon: d.anon }));
}

export function leerCodigoUnirme(codigo: string): { url: string; anon: string } | null {
  try {
    const d = JSON.parse(deB64url(codigo)) as { url?: unknown; anon?: unknown };
    return typeof d.url === 'string' && typeof d.anon === 'string' ? { url: d.url, anon: d.anon } : null;
  } catch {
    return null;
  }
}

function urlHttp(v: unknown): URL | null {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
}

/** ¿Es una clave de servicio? La misma del entorno, una sb_secret_… o un JWT con role service_role. */
function esDeServicio(clave: string, servicio: string): boolean {
  if (clave === servicio || clave.startsWith('sb_secret_')) return true;
  try {
    const carga = JSON.parse(deB64url(clave.split('.')[1] ?? '')) as { role?: unknown };
    return carga.role === 'service_role';
  } catch {
    return false;
  }
}

const yaTieneCuenta = () =>
  responder({ enlace: null, motivo: 'ya_tiene_cuenta', mensaje: 'Esa persona ya tiene cuenta: no necesita enlace. Que entre con su email y su contraseña.' });

export function crearManejador(o: { env: Entorno; fetch?: typeof fetch; ahora?: () => Date }): (req: Request) => Promise<Response> {
  const f = o.fetch ?? fetch;
  const ahora = o.ahora ?? (() => new Date());
  return async (req) => {
    if (req.method !== 'POST') return fallo('metodo', 'Solo POST.', 405);
    const base = o.env.SUPABASE_URL?.replace(/\/+$/, '');
    const servicio = o.env.SUPABASE_SERVICE_ROLE_KEY ?? o.env.SUPABASE_SECRET_KEY;
    if (!base || !servicio) return fallo('config', 'Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY.', 500);
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (!jwt || jwt === servicio) return fallo('sin_sesion', 'Hace falta la sesión de quien invita.', 401);

    let d: Record<string, unknown>;
    try {
      d = (await req.json()) as Record<string, unknown>;
    } catch {
      return fallo('datos_invalidos', 'El cuerpo no es JSON.', 400);
    }
    const email = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
    const cliente = typeof d.cliente === 'string' ? d.cliente.trim() : '';
    const rol = typeof d.rol === 'string' ? d.rol : '';
    const app = urlHttp(d.app);
    // S2-8: el servidor del enlace nunca sale del cuerpo (un admin podría mandar un email oficial hacia su propio
    // Supabase). MCLIPS_URL_PUBLICA solo para el local, donde SUPABASE_URL es la dirección interna de Docker.
    const servidor = urlHttp(o.env.MCLIPS_URL_PUBLICA || base);
    if (!servidor) return fallo('config', 'La URL del servidor no es válida.', 500);
    if (!EMAIL.test(email) || !cliente || !ROLES.includes(rol) || !app) {
      return fallo('datos_invalidos', 'Faltan el email, el cliente, el rol o la app, o no son válidos.', 400);
    }

    // La clave pública que lleva el enlace: la anon del proyecto o, si no está, la apikey de quien llama. Nunca la de servicio.
    const candidatas = [o.env.SUPABASE_ANON_KEY, req.headers.get('apikey') ?? undefined].filter((x): x is string => !!x?.trim());
    const anon = candidatas.find((c) => !esDeServicio(c, servicio));
    if (!anon) return fallo('config', 'No tengo la clave pública (anon) del proyecto.', 500);

    // ¿Puede quien llama dar ese rol en ese cliente? Con SU JWT: la regla es la de la base (plan §5).
    const puedeDar = async (c: string, r: string): Promise<boolean | Response> => {
      let puede: Response;
      try {
        puede = await f(`${base}/rest/v1/rpc/puede_dar_rol`, {
          method: 'POST',
          headers: { apikey: anon, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ cliente: c, rol: r }),
        });
      } catch {
        return fallo('sin_conexion', 'No pude hablar con la base.', 502);
      }
      if (puede.status === 401) return fallo('sin_sesion', 'La sesión no vale o ha caducado.', 401);
      if (!puede.ok) return fallo('error_central', `La base respondió ${puede.status}.`, 502);
      return (await puede.json().catch(() => false)) === true;
    };
    const sr = { headers: { apikey: servicio, Authorization: `Bearer ${servicio}` } };
    const leer = async (ruta: string, q: Record<string, string>): Promise<unknown[] | Response> => {
      let r: Response;
      try {
        r = await f(`${base}/rest/v1/${ruta}?${new URLSearchParams(q)}`, sr);
      } catch {
        return fallo('sin_conexion', 'No pude hablar con la base.', 502);
      }
      if (!r.ok) return fallo('error_central', `La base respondió ${r.status}.`, 502);
      const filas = await r.json().catch(() => []);
      return Array.isArray(filas) ? filas : [];
    };
    const hace14 = new Date(ahora().getTime() - 14 * 86_400_000).toISOString();

    // 1. ¿Puede quien llama dar ese rol en ese cliente?
    const puede = await puedeDar(cliente, rol);
    if (puede instanceof Response) return puede;
    if (!puede) return fallo('sin_permiso', `No puedes dar el rol ${rol} en este cliente.`, 403);

    // 2. Hallazgo 17: solo con la invitación ya guardada (función SQL `invitar` o aprobar_solicitud): una solicitud_acceso
    // aprobada, sin borrar y de menos de 14 días (las mismas que membresias_invitadas convierte en membresía). El email ya
    // va en minúsculas (invitar y pedir_acceso lo guardan así).
    const filas = await leer('solicitud_acceso', {
      select: 'id',
      email: `eq.${email}`,
      cliente_id: `eq.${cliente}`,
      rol: `eq.${rol}`,
      estado: 'eq.aprobada',
      eliminado_en: 'is.null',
      creado_en: `gt.${hace14}`,
      limit: '1',
    });
    if (filas instanceof Response) return filas;
    if (filas.length === 0) {
      // Si ya confirmó su cuenta, la función SQL invitar le dio la membresía al momento y no guardó solicitud.
      const personas = await leer('persona', { select: 'id', email: `eq.${email}`, limit: '1' });
      if (personas instanceof Response) return personas;
      const id = (personas[0] as { id?: unknown } | undefined)?.id;
      const miembro = typeof id === 'string'
        ? await leer('membresia', { select: 'id', persona_id: `eq.${id}`, cliente_id: `eq.${cliente}`, rol: `eq.${rol}`, eliminado_en: 'is.null', limit: '1' })
        : [];
      if (miembro instanceof Response) return miembro;
      if (miembro.length > 0) return d.modo === 'enlace' ? yaTieneCuenta() : responder({ enviado: false, motivo: 'ya_tiene_cuenta' });
      return fallo('sin_invitacion', 'No hay una invitación vigente para ese email, cliente y rol: guárdala antes de mandar el email.', 403);
    }

    // 3. El email de invitación. Vuelve a la entrada de la app con el servidor ya puesto.
    const vuelta = new URL('/bienvenida', app.origin);
    vuelta.searchParams.set('unirme', codigoUnirme({ url: servidor.toString().replace(/\/+$/, ''), anon }));
    if (d.modo === 'enlace') {
      // Auditoría 21-dic · A1: las otras invitaciones vivas de ese email (otro cliente u otro rol) que pasarían a membresía
      // al abrir el enlace. Opción a: ninguna de otro cliente; las de este, solo si quien invita podría darlas él mismo.
      const otras = await leer('solicitud_acceso', {
        select: 'cliente_id,rol',
        email: `eq.${email}`,
        estado: 'eq.aprobada',
        eliminado_en: 'is.null',
        creado_en: `gt.${hace14}`,
        or: `(cliente_id.neq.${cliente},rol.neq.${rol})`,
        limit: '50',
      });
      if (otras instanceof Response) return otras;
      const pares = new Set((otras as { cliente_id?: unknown; rol?: unknown }[]).map((o) => JSON.stringify([o.cliente_id, o.rol])));
      for (const par of pares) {
        const [c, r] = JSON.parse(par) as [unknown, unknown];
        const ok = c === cliente && typeof r === 'string' ? await puedeDar(c, r) : false;
        if (ok instanceof Response) return ok;
        if (!ok) {
          return fallo('otras_invitaciones', 'El enlace solo es para quien no tiene invitaciones en otros clientes (ni con otro rol que tú no das): mándale la invitación por email.', 409);
        }
      }
      return await enlace(base, servicio, email, cliente, vuelta.toString());
    }
    let inv: Response;
    try {
      inv = await f(`${base}/auth/v1/invite?redirect_to=${encodeURIComponent(vuelta.toString())}`, {
        method: 'POST',
        headers: { apikey: servicio, Authorization: `Bearer ${servicio}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    } catch {
      return fallo('sin_conexion', 'No pude hablar con Auth.', 502);
    }
    if (inv.ok) return responder({ enviado: true });
    const e = (await inv.json().catch(() => ({}))) as { error_code?: string; msg?: string; message?: string };
    const texto = `${e.msg ?? e.message ?? ''}`;
    if (e.error_code === 'email_exists' || /already been registered|already registered/i.test(texto)) {
      return responder({ enviado: false, motivo: 'ya_tiene_cuenta' });
    }
    if (inv.status === 429) return fallo('limite', 'Auth no deja enviar más emails ahora. Prueba más tarde.', 429);
    return fallo('email', `Auth no pudo enviar el email (${inv.status}).`, 502);
  };

  async function enlace(base: string, servicio: string, email: string, cliente: string, vuelta: string): Promise<Response> {
    const cab = { apikey: servicio, Authorization: `Bearer ${servicio}` };
    // 20 invitaciones del equipo por cliente en 24 h; la de ahora ya está guardada y cuenta. Solo las aprobadas: las
    // pendientes de «Pide acceso» (anon, con el enlace público) no pueden agotar el cupo (auditoría 21-dic).
    const filtro = new URLSearchParams({ select: 'id', cliente_id: `eq.${cliente}`, estado: 'eq.aprobada', creado_en: `gt.${new Date(ahora().getTime() - 86_400_000).toISOString()}`, limit: '21' });
    let gen: Response;
    try {
      const hoy = await f(`${base}/rest/v1/solicitud_acceso?${filtro}`, { headers: cab });
      if (!hoy.ok) return fallo('error_central', `La base respondió ${hoy.status}.`, 502);
      const filas = await hoy.json().catch(() => []);
      if (Array.isArray(filas) && filas.length > 20) return fallo('limite', 'Hoy ya van 20 invitaciones en este cliente. Prueba mañana.', 429);
      // 20261231000700: al abrir el enlace, la base solo da las invitaciones de este cliente (vale el último apunte).
      // Va antes del enlace: sin apunte, el enlace podría dar también las de otro cliente que invite después.
      const apunte = await f(`${base}/rest/v1/enlace_invitacion?on_conflict=email`, {
        method: 'POST',
        headers: { ...cab, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ email, cliente_id: cliente }),
      });
      if (!apunte.ok) return fallo('error_central', `La base respondió ${apunte.status}.`, 502);
      gen = await f(`${base}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: { ...cab, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'invite', email, redirect_to: vuelta }),
      });
    } catch {
      return fallo('sin_conexion', 'No pude hablar con el central.', 502);
    }
    const e = (await gen.json().catch(() => ({}))) as { action_link?: unknown; error_code?: string; msg?: string; message?: string };
    if (gen.ok && typeof e.action_link === 'string') return responder({ enlace: e.action_link });
    if (e.error_code === 'email_exists' || /already been registered|already registered/i.test(`${e.msg ?? e.message ?? ''}`)) {
      return yaTieneCuenta();
    }
    return fallo('enlace', `Auth no pudo dar el enlace (${gen.status}).`, 502);
  }
}
