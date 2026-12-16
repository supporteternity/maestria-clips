// Sesión con el central (modo central, B2). La cookie lleva un token local; en `sesion_central` (migración 0021) va su
// huella y el access/refresh de Supabase cifrados (lib/cifrado.ts). El access dura 1 h: se refresca solo cuando faltan
// menos de 5 min. Un refresh rechazado cierra la sesión; un fallo de red no (la parte local sigue funcionando).
import { randomBytes } from "node:crypto";
import type Database from "better-sqlite3";
import { obtenerBase } from "../base";
import { cifrar, descifrar, claveMaestra } from "../cifrado";
import { ahoraIso } from "../fechas";
import { huella, type PersonaPublica } from "../sesion";
import { ErrorApiLocal } from "../api";
import { crearClienteCentral } from "./cliente";
import { misClientes, fijarClienteActivo } from "./clientes";
import type { Rol } from "./tipos";

const MARGEN_REFRESCO_MS = 5 * 60 * 1000;

interface SesionSupabase {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user: { id: string; email?: string };
}

interface ErrorAuth {
  name?: string;
  status?: number;
  message?: string;
}

/** Error de red de supabase-js (AuthRetryableFetchError, status 0): el central no responde, no ha dicho que no. */
export function esErrorDeRed(e: unknown): boolean {
  const x = e as ErrorAuth | null;
  return !!x && (x.name === "AuthRetryableFetchError" || x.status === 0 || /fetch failed|network|ECONNREFUSED/i.test(x.message ?? ""));
}

const SIN_CONEXION = () =>
  new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
    mensaje_en: "I can't reach the central server. Check the connection and try again.",
  });

function caducaEn(s: SesionSupabase): string {
  const seg = s.expires_at ?? Math.floor(Date.now() / 1000) + 3600;
  return new Date(seg * 1000).toISOString();
}

/** La persona local del central: mismo id que en Supabase. Si el email ya lo usa una cuenta v1 de este equipo, no se toca. */
function asegurarPersonaLocal(db: Database.Database, id: string, email: string): void {
  if (db.prepare("SELECT 1 FROM persona WHERE id = ?").get(id)) return;
  const ocupado = db.prepare("SELECT 1 FROM persona WHERE email = ? AND eliminado_en IS NULL").get(email);
  const ahora = ahoraIso();
  // hash_* = «central»: no es un hash scrypt, así que la entrada local (v1) nunca la acepta.
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES (?, ?, 'central', 'central', ?, ?)").run(
    id,
    ocupado ? `central+${id}@maestria.local` : email,
    ahora,
    ahora,
  );
}

function publica(db: Database.Database, id: string, email: string): PersonaPublica {
  const f = db.prepare("SELECT idioma_interfaz FROM persona WHERE id = ?").get(id) as { idioma_interfaz: "es" | "en" };
  return { id, email, idioma_interfaz: f.idioma_interfaz };
}

export async function entrarCentral(email: string, contrasena: string): Promise<{ token: string; persona: PersonaPublica }> {
  const db = obtenerBase();
  const anonimo = crearClienteCentral(null);
  let respuesta: { data: { session: SesionSupabase | null }; error: ErrorAuth | null };
  try {
    respuesta = (await anonimo.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: contrasena })) as typeof respuesta;
  } catch {
    throw SIN_CONEXION();
  }
  const { data, error } = respuesta;
  if (error || !data.session) {
    if (esErrorDeRed(error)) throw SIN_CONEXION();
    throw new ErrorApiLocal("credenciales", "El email o la contraseña no son correctos.", 401);
  }
  const s = data.session;
  const correo = (s.user.email ?? email).trim().toLowerCase();
  // La persona tiene que estar aprobada (Pide acceso → aprobar). La RLS deja leer la propia fila.
  const { data: p } = (await crearClienteCentral(s.access_token).from("persona").select("estado, nombre").eq("id", s.user.id).maybeSingle()) as {
    data: { estado: string; nombre?: string | null } | null;
  };
  if (p && p.estado !== "activa") {
    const bloqueada = p.estado === "bloqueada";
    throw new ErrorApiLocal(
      bloqueada ? "cuenta_bloqueada" : "cuenta_pendiente",
      bloqueada ? "Tu cuenta está bloqueada. Habla con tu administrador." : "Tu cuenta aún no está aprobada. Te avisarán cuando puedas entrar.",
      403,
      { mensaje_en: bloqueada ? "Your account is blocked. Talk to your administrator." : "Your account has not been approved yet. You will be told when you can sign in." },
    );
  }
  asegurarPersonaLocal(db, s.user.id, correo);
  const token = randomBytes(32).toString("base64url");
  const ahora = ahoraIso();
  const clave = claveMaestra();
  db.prepare(
    `INSERT INTO sesion_central (token_local_hash, persona_id, email, access_cifrado, refresh_cifrado, caduca_en, creado_en, actualizado_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(huella(token), s.user.id, correo, cifrar(s.access_token, clave), cifrar(s.refresh_token, clave), caducaEn(s), ahora, ahora);
  guardarNombre(huella(token), p?.nombre);
  // B3: el primer cliente (por nombre) queda elegido; sin ninguno, las rutas responden 409 sin_cliente hasta elegir uno.
  try {
    const [primero] = await misClientes(s.access_token);
    if (primero) {
      fijarClienteActivo(db, token, primero);
      await releerRolCentral(db, token, s.access_token);
    }
  } catch {
    /* sin clientes legibles ahora: se elige luego en el selector (PUT /api/central/clientes) */
  }
  return { token, persona: publica(db, s.user.id, correo) };
}

interface FilaSesion {
  token_local_hash: string;
  persona_id: string;
  email: string;
  access_cifrado: string;
  refresh_cifrado: string;
  caduca_en: string;
}

function filaDe(db: Database.Database, tokenLocal: string): FilaSesion | undefined {
  return db.prepare("SELECT * FROM sesion_central WHERE token_local_hash = ?").get(huella(tokenLocal)) as FilaSesion | undefined;
}

/** Persona de una sesión central abierta (para leerSesion y GET /api/sesion), sin llamar al central. */
export function sesionCentralDe(db: Database.Database, tokenLocal: string): { persona_id: string; email: string } | null {
  const f = filaDe(db, tokenLocal);
  return f ? { persona_id: f.persona_id, email: f.email } : null;
}

export function personaPublicaCentral(db: Database.Database, tokenLocal: string): PersonaPublica | null {
  const s = sesionCentralDe(db, tokenLocal);
  return s ? publica(db, s.persona_id, s.email) : null;
}

/**
 * D1: nombre de la persona del central por sesión (huella del token local), para el saludo de la cabecera («Buenas tardes,
 * Mateo»). Se lee al entrar; si el servidor se reinició, se pregunta una vez al central. Solo en memoria: no hace falta migración.
 */
const nombres = new Map<string, string | null>();

function guardarNombre(hash: string, nombre: unknown): void {
  nombres.set(hash, typeof nombre === "string" && nombre.trim() ? nombre.trim() : null);
}

/** E4: al guardar «Mi perfil», el saludo de esta sesión pasa al nombre nuevo sin volver a preguntar al central. */
export function fijarNombreCentral(tokenLocal: string, nombre: string): void {
  guardarNombre(huella(tokenLocal), nombre);
}

/** El nombre de la persona de esta sesión central (null si no tiene, no hay sesión o no se puede preguntar ahora). */
export async function nombreCentralDe(tokenLocal: string): Promise<string | null> {
  const hash = huella(tokenLocal);
  if (nombres.has(hash)) return nombres.get(hash) ?? null;
  const db = obtenerBase();
  const f = filaDe(db, tokenLocal);
  if (!f) return null;
  const access = await tokenDeFila(db, f);
  if (!access) return null;
  try {
    const r = await crearClienteCentral(access).from("persona").select("nombre").eq("id", f.persona_id).maybeSingle();
    if (r.error) return null;
    guardarNombre(hash, (r.data as { nombre?: unknown } | null)?.nombre);
  } catch {
    return null; // sin red: se vuelve a probar en la próxima llamada
  }
  return nombres.get(hash) ?? null;
}

/** Refrescos en marcha por sesión: dos peticiones a la vez gastan un solo refresh token (Supabase solo acepta uno). */
const refrescando = new Map<string, Promise<string | null>>();

async function refrescar(db: Database.Database, f: FilaSesion): Promise<string | null> {
  const clave = claveMaestra();
  let r: { data: { session: SesionSupabase | null }; error: ErrorAuth | null };
  try {
    r = (await crearClienteCentral(null).auth.refreshSession({ refresh_token: descifrar(f.refresh_cifrado, clave) })) as typeof r;
  } catch {
    return null; // sin red: la sesión local sigue; se reintenta en la próxima llamada
  }
  if (r.error || !r.data.session) {
    if (!esErrorDeRed(r.error)) db.prepare("DELETE FROM sesion_central WHERE token_local_hash = ?").run(f.token_local_hash);
    return null;
  }
  const s = r.data.session;
  db.prepare("UPDATE sesion_central SET access_cifrado = ?, refresh_cifrado = ?, caduca_en = ?, actualizado_en = ? WHERE token_local_hash = ?").run(
    cifrar(s.access_token, clave),
    cifrar(s.refresh_token, clave),
    caducaEn(s),
    ahoraIso(),
    f.token_local_hash,
  );
  // Review Focus 1: con cada refresco, el rol y en_prueba del cliente activo vuelven a salir del central.
  await releerRolDeFila(db, f.token_local_hash, f.persona_id, s.access_token);
  return s.access_token;
}

/**
 * ¿La persona de esta sesión está «en prueba» en el cliente activo? Sale de `sesion_central.en_prueba` (migración 0031),
 * releída del central al refrescar la sesión y al elegir cliente. null si no se sabe o no tiene rol (entonces no publica).
 */
export function enPruebaDe(db: Database.Database, tokenLocal: string): boolean | null {
  const f = db.prepare("SELECT en_prueba FROM sesion_central WHERE token_local_hash = ?").get(huella(tokenLocal)) as { en_prueba: number | null } | undefined;
  return f?.en_prueba == null ? null : f.en_prueba === 1;
}

/**
 * Review Focus 1: relee del central el rol y `en_prueba` de la persona en el cliente activo y los deja en la sesión local
 * (`rol_activo` y `en_prueba`). Sin membresía, bloqueada o pendiente: la sesión se queda sin cliente activo (las
 * rutas responden 409 sin_cliente). Si el central no responde, se queda todo como estaba.
 */
export async function releerRolCentral(db: Database.Database, tokenLocal: string, access: string): Promise<void> {
  const f = filaDe(db, tokenLocal);
  if (f) await releerRolDeFila(db, f.token_local_hash, f.persona_id, access);
}

async function releerRolDeFila(db: Database.Database, hash: string, persona_id: string, access: string): Promise<void> {
  const fila = db.prepare("SELECT cliente_activo FROM sesion_central WHERE token_local_hash = ?").get(hash) as { cliente_activo: string | null } | undefined;
  const cliente = fila?.cliente_activo;
  if (!cliente) return;
  let rol: Rol | null = null;
  let prueba: boolean | null = null;
  try {
    const c = crearClienteCentral(access);
    const yo = await c.from("persona").select("es_superadmin, estado").eq("id", persona_id).maybeSingle();
    if (yo.error) return;
    const p = yo.data as { es_superadmin?: boolean; estado?: string } | null;
    if (p?.estado === "activa" && p.es_superadmin) {
      rol = "superadmin";
      prueba = false;
    } else if (p?.estado === "activa") {
      const m = await c.from("membresia").select("rol, en_prueba").eq("persona_id", persona_id).eq("cliente_id", cliente).is("eliminado_en", null).maybeSingle();
      if (m.error) return;
      const fm = m.data as { rol: Rol; en_prueba: boolean } | null;
      if (fm) {
        rol = fm.rol;
        prueba = fm.en_prueba !== false;
      }
    }
  } catch {
    return; // sin red: se queda lo de antes
  }
  if (rol) {
    db.prepare("UPDATE sesion_central SET rol_activo = ?, en_prueba = ?, actualizado_en = ? WHERE token_local_hash = ?").run(rol, prueba === false ? 0 : 1, ahoraIso(), hash);
  } else {
    db.prepare("UPDATE sesion_central SET cliente_activo = NULL, rol_activo = NULL, en_prueba = NULL, actualizado_en = ? WHERE token_local_hash = ?").run(ahoraIso(), hash);
  }
}

/**
 * El access token del central para esta sesión local. Si faltan menos de 5 min, lo refresca. null si no hay sesión, si el
 * central rechaza el refresh (y entonces la sesión se cierra) o si no hay red (la sesión local sigue abierta).
 */
export async function tokenCentralDe(tokenLocal: string): Promise<string | null> {
  const db = obtenerBase();
  const f = filaDe(db, tokenLocal);
  return f ? tokenDeFila(db, f) : null;
}

/**
 * Para los trabajos de fondo (bandeja, encargos): el token de la sesión central más reciente de este equipo, con su
 * persona. null si no hay ninguna abierta o no se puede refrescar.
 */
export async function tokenCentralDeAlguna(db: Database.Database): Promise<{ token: string; persona_id: string } | null> {
  const f = db.prepare("SELECT * FROM sesion_central ORDER BY actualizado_en DESC LIMIT 1").get() as FilaSesion | undefined;
  if (!f) return null;
  const token = await tokenDeFila(db, f);
  return token ? { token, persona_id: f.persona_id } : null;
}

async function tokenDeFila(db: Database.Database, f: FilaSesion): Promise<string | null> {
  if (Date.parse(f.caduca_en) - Date.now() > MARGEN_REFRESCO_MS) return descifrar(f.access_cifrado, claveMaestra());
  const enMarcha = refrescando.get(f.token_local_hash);
  if (enMarcha) return enMarcha;
  const p = refrescar(db, f).finally(() => refrescando.delete(f.token_local_hash));
  refrescando.set(f.token_local_hash, p);
  return p;
}

/** Sale: avisa al central (si responde) y borra la sesión local siempre. */
export async function salirCentral(tokenLocal: string): Promise<void> {
  const db = obtenerBase();
  const f = filaDe(db, tokenLocal);
  if (!f) return;
  db.prepare("DELETE FROM sesion_central WHERE token_local_hash = ?").run(f.token_local_hash);
  nombres.delete(f.token_local_hash);
  try {
    // supabase-js no guarda la sesión (persistSession: false): se cierra con el JWT de esta sesión (POST /logout).
    const access = descifrar(f.access_cifrado, claveMaestra());
    await crearClienteCentral(access).auth.admin.signOut(access, "local");
  } catch {
    /* mejor esfuerzo: la sesión local ya está cerrada */
  }
}
