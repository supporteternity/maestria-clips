// Manejador de la Edge Function `invitar` (V2-FR-012, V2-FR-094): envía el email de invitación con el enlace para entrar.
// La app ya guardó la invitación con la función SQL `invitar` (con el JWT de la persona). Aquí:
// 1. Se comprueba con el JWT de quien llama que puede dar ese rol en ese cliente (`puede_dar_rol` por PostgREST).
// 2. Se exige la invitación ya guardada (solicitud_acceso aprobada y viva) de ese email, cliente y rol (hallazgo 17).
// 3. Se pide a Auth (con la clave de servicio, que nunca sale de aquí) el email de invitación. El enlace vuelve a
//    <app>/bienvenida?unirme=<código>, y el código lleva la URL del servidor y la clave pública (anon), nunca la de servicio.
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

    // 1. ¿Puede quien llama dar ese rol en ese cliente? Con SU JWT: la regla es la de la base (plan §5).
    let puede: Response;
    try {
      puede = await f(`${base}/rest/v1/rpc/puede_dar_rol`, {
        method: 'POST',
        headers: { apikey: anon, Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ cliente, rol }),
      });
    } catch {
      return fallo('sin_conexion', 'No pude hablar con la base.', 502);
    }
    if (puede.status === 401) return fallo('sin_sesion', 'La sesión no vale o ha caducado.', 401);
    if (!puede.ok) return fallo('error_central', `La base respondió ${puede.status}.`, 502);
    if ((await puede.json().catch(() => false)) !== true) return fallo('sin_permiso', `No puedes dar el rol ${rol} en este cliente.`, 403);

    // 2. Hallazgo 17: solo con la invitación ya guardada (función SQL `invitar` o aprobar_solicitud): una solicitud_acceso
    // aprobada, sin borrar y de menos de 14 días (las mismas que membresias_invitadas convierte en membresía). El email ya
    // va en minúsculas (invitar y pedir_acceso lo guardan así).
    const filtro = new URLSearchParams({
      select: 'id',
      email: `eq.${email}`,
      cliente_id: `eq.${cliente}`,
      rol: `eq.${rol}`,
      estado: 'eq.aprobada',
      eliminado_en: 'is.null',
      creado_en: `gt.${new Date(ahora().getTime() - 14 * 86_400_000).toISOString()}`,
      limit: '1',
    });
    let sol: Response;
    try {
      sol = await f(`${base}/rest/v1/solicitud_acceso?${filtro}`, { headers: { apikey: servicio, Authorization: `Bearer ${servicio}` } });
    } catch {
      return fallo('sin_conexion', 'No pude hablar con la base.', 502);
    }
    if (!sol.ok) return fallo('error_central', `La base respondió ${sol.status}.`, 502);
    const filas = await sol.json().catch(() => []);
    if (!Array.isArray(filas) || filas.length === 0) {
      return fallo('sin_invitacion', 'No hay una invitación vigente para ese email, cliente y rol: guárdala antes de mandar el email.', 403);
    }

    // 3. El email de invitación. Vuelve a la entrada de la app con el servidor ya puesto.
    const vuelta = new URL('/bienvenida', app.origin);
    vuelta.searchParams.set('unirme', codigoUnirme({ url: servidor.toString().replace(/\/+$/, ''), anon }));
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
}
