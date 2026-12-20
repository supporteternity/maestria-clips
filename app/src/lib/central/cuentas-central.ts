// F3a · cuentas multi-red en modo central (V2-FR-020 a 023). Las cuentas viven en el central: crear, asignar
// (`clipper_id`), compartir y ubicación se escriben allí primero (con el JWT de la persona: la RLS decide) y luego
// **bajan** a la SQLite con el mismo id. Así una publicación de una cuenta bajada llega al central sin 23503.
// La clave de Zernio va al Vault del central con `guardar_clave_zernio`; aquí nunca se guarda en claro.
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "../api";
import { ahoraIso } from "../fechas";
import { nuevoId } from "../ulid";
import { exigirMeta, leerCuenta, METAS, normalizarUsuario, REDES, type CuentaPublica, type Red } from "../cuentas";
import { CONTROL, existeUbicacion } from "../ubicaciones";
import { tokenDe } from "../sesion";
import { hayCentral } from "./config";
import { crearClienteCentral } from "./cliente";
import { personaDelToken } from "./clientes";
import { tokenCentralDe, tokenCentralDeAlguna } from "./sesion-central";
import type { Rol } from "./tipos";

export type ModoUbicacion = "por_cuenta" | "global";

interface ErrorCentral {
  message?: string;
  code?: string;
}

export interface UbicacionCentral {
  id?: unknown;
  ciudad?: unknown;
  estado?: unknown;
  pais?: unknown;
  codigo?: unknown;
  latitud?: unknown;
  longitud?: unknown;
}

interface FilaCuentaCentral {
  id: string;
  red: Red;
  usuario: string;
  clipper_id: string | null;
  compartida: boolean;
  ubicacion: UbicacionCentral | null;
  zernio_cuenta_id: string | null;
  eliminado_en: string | null;
  /** 20261229000100; undefined si el central aún no la tiene (entonces no se tocan las de la SQLite). */
  meta_reels_dia?: number | null;
  meta_trials_dia?: number | null;
}

const SIN_CONEXION = () =>
  new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
    mensaje_en: "I can't reach the central server. Check the connection and try again.",
  });

/** Traduce un error del central (o de la red) a una respuesta de la API local. Nunca copia datos de la petición. */
function errorDe(e: ErrorCentral | null | undefined): ErrorApiLocal {
  const code = e?.code ?? "";
  if (code === "23505") return new ErrorApiLocal("ya_existe", "Esa cuenta ya está añadida en este cliente.", 409, { mensaje_en: "That account is already added to this client." });
  if (code === "42501") {
    return new ErrorApiLocal("sin_permiso", "Tu rol no permite hacer esto con esa cuenta.", 403, { mensaje_en: "Your role does not allow this on that account." });
  }
  if (!code || /fetch failed|network|ECONNREFUSED/i.test(e?.message ?? "")) return SIN_CONEXION();
  return new ErrorApiLocal("error_central", `El servidor central no lo ha aceptado (${code}).`, 502, { mensaje_en: `The central server did not accept it (${code}).` });
}

async function consulta<T>(p: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  let r: { data: unknown; error: unknown };
  try {
    r = await p;
  } catch {
    throw SIN_CONEXION();
  }
  if (r.error) throw errorDe(r.error as ErrorCentral);
  return r.data as T;
}

/** `ajuste_global.ubicacion_modo` (V2-FR-022). Si no hay fila, por cuenta (el valor por defecto del central). */
export async function modoUbicacion(token: string): Promise<ModoUbicacion> {
  return (await ajusteUbicacion(token)).modo;
}

/**
 * El modo y, en 'global', la ubicación de todas las cuentas (`ajuste_global.ubicacion_global`, C4) ya validada
 * (null si no hay o no es válida: entonces cada cuenta usa la de su marca, como antes de C4).
 */
async function ajusteUbicacion(token: string): Promise<{ modo: ModoUbicacion; global: ReturnType<typeof ubicacionLocal> }> {
  const f = await consulta<{ ubicacion_modo?: string; ubicacion_global?: UbicacionCentral | null } | null>(
    crearClienteCentral(token).from("ajuste_global").select("ubicacion_modo, ubicacion_global").eq("id", "global").maybeSingle(),
  );
  const modo: ModoUbicacion = f?.ubicacion_modo === "global" ? "global" : "por_cuenta";
  return { modo, global: modo === "global" ? ubicacionLocal(f?.ubicacion_global ?? null, "global") : null };
}

const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() && v.length <= max && !CONTROL.test(v.trim()) ? v.trim() : null);
const numero = (v: unknown, min: number, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);

/** La ubicación del central (de una cuenta o la global) como fila local (misma id); null si no es válida. */
export function ubicacionLocal(u: UbicacionCentral | null, cuenta_id: string) {
  if (!u || typeof u !== "object") return null;
  const ciudad = texto(u.ciudad, 80);
  const pais = texto(u.pais, 80);
  const latitud = numero(u.latitud, -90, 90);
  const longitud = numero(u.longitud, -180, 180);
  if (!ciudad || !pais || latitud === null || longitud === null) return null;
  return { id: texto(u.id, 100) ?? `ubicacion-${cuenta_id}`, ciudad, estado: texto(u.estado, 80), pais, codigo: texto(u.codigo, 20), latitud, longitud };
}

/** Última sincronización por base y cliente (para la de cada 5 min). */
const ultimas = new WeakMap<Database.Database, Map<string, number>>();
export const CADA_CUENTAS_MS = 5 * 60_000;

/**
 * Baja las `cuenta_social` del cliente que la persona puede leer (la RLS decide: el clipper, las suyas y las
 * compartidas) a la SQLite con el mismo id: las crea, las actualiza y marca borradas las borradas en el central y las
 * que ya no puede leer. Las cuentas solo locales (sin `sincronizada_en`) no se tocan. Devuelve cuántas quedan vivas.
 * Si el central no responde, lanza `sin_conexion` y no cambia nada.
 */
export async function sincronizarCuentas(db: Database.Database, token: string, cliente: string): Promise<number> {
  const persona = personaDelToken(token);
  const { modo, global } = await ajusteUbicacion(token);
  const leer = (extra: string) =>
    crearClienteCentral(token).from("cuenta_social").select(`id, red, usuario, clipper_id, compartida, ubicacion, zernio_cuenta_id, eliminado_en${extra}`).eq("cliente_id", cliente);
  // Un central sin la migración de las metas (42703) sigue bajando las cuentas: las metas se quedan como estaban.
  let filas: FilaCuentaCentral[];
  try {
    filas = await consulta<FilaCuentaCentral[]>(leer(", meta_reels_dia, meta_trials_dia"));
  } catch (e) {
    if (!(e instanceof ErrorApiLocal && e.message.includes("(42703)"))) throw e;
    filas = await consulta<FilaCuentaCentral[]>(leer(""));
  }
  const vivas = (filas ?? []).filter((f) => !f.eliminado_en && REDES.includes(f.red));
  const ahora = ahoraIso();
  db.transaction(() => {
    const ids = new Set(vivas.map((f) => f.id));
    const locales = db.prepare("SELECT id FROM cuenta_social WHERE marca_id = ? AND sincronizada_en IS NOT NULL AND eliminado_en IS NULL").all(cliente) as { id: string }[];
    const borrar = db.prepare("UPDATE cuenta_social SET eliminado_en = ?, actualizado_en = ? WHERE id = ?");
    for (const l of locales) if (!ids.has(l.id)) borrar.run(ahora, ahora, l.id);
    for (const f of vivas) {
      // El central manda: otra cuenta viva con la misma red y usuario (y otro id) deja paso (índice único local).
      db.prepare("UPDATE cuenta_social SET eliminado_en = ?, actualizado_en = ? WHERE marca_id = ? AND red = ? AND usuario = ? AND id <> ? AND eliminado_en IS NULL").run(
        ahora,
        ahora,
        cliente,
        f.red,
        f.usuario,
        f.id,
      );
      // C4: en modo global, la ubicación global (si está elegida) para todas; si no, null → la de la marca.
      const u = modo === "por_cuenta" ? ubicacionLocal(f.ubicacion, f.id) : global;
      if (u) {
        db.prepare(
          `INSERT INTO ubicacion (id, marca_id, persona_id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET ciudad = excluded.ciudad, estado = excluded.estado, pais = excluded.pais, codigo = excluded.codigo,
             latitud = excluded.latitud, longitud = excluded.longitud, actualizado_en = excluded.actualizado_en, eliminado_en = NULL`,
        ).run(u.id, cliente, persona, u.ciudad, u.estado, u.pais, u.codigo, u.latitud, u.longitud, ahora, ahora);
      }
      db.prepare(
        `INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, ubicacion_id, clipper_id, compartida, sincronizada_en, creado_en, actualizado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET red = excluded.red, usuario = excluded.usuario, zernio_cuenta_id = excluded.zernio_cuenta_id,
           ubicacion_id = excluded.ubicacion_id, clipper_id = excluded.clipper_id, compartida = excluded.compartida,
           sincronizada_en = excluded.sincronizada_en, actualizado_en = excluded.actualizado_en, eliminado_en = NULL`,
      ).run(f.id, cliente, persona, f.red, f.usuario, f.zernio_cuenta_id, u?.id ?? null, f.clipper_id, f.compartida ? 1 : 0, ahora, ahora, ahora);
      if ("meta_reels_dia" in f) {
        db.prepare("UPDATE cuenta_social SET meta_reels_dia = ?, meta_trials_dia = ? WHERE id = ?").run(f.meta_reels_dia ?? null, f.meta_trials_dia ?? null, f.id);
      }
    }
  })();
  let porCliente = ultimas.get(db);
  if (!porCliente) ultimas.set(db, (porCliente = new Map()));
  porCliente.set(cliente, Date.now());
  return vivas.length;
}

/** Sincroniza si no se ha hecho en los últimos 5 min en esta base. Sin red, lo deja para la siguiente (no lanza). */
export async function sincronizarSiToca(db: Database.Database, token: string, cliente: string): Promise<boolean> {
  const ultima = ultimas.get(db)?.get(cliente) ?? 0;
  if (Date.now() - ultima < CADA_CUENTAS_MS) return false;
  try {
    await sincronizarCuentas(db, token, cliente);
    return true;
  } catch {
    return false;
  }
}

/** Para el trabajo de fondo (cada 5 min): la sesión central más reciente, en su cliente activo. null si no toca. */
export async function pasadaCuentas(db: Database.Database): Promise<number | null> {
  if (!hayCentral()) return null;
  const s = await tokenCentralDeAlguna(db);
  if (!s) return null;
  const f = db.prepare("SELECT cliente_activo FROM sesion_central WHERE persona_id = ? AND cliente_activo IS NOT NULL ORDER BY actualizado_en DESC LIMIT 1").get(s.persona_id) as
    | { cliente_activo: string }
    | undefined;
  return f ? sincronizarCuentas(db, s.token, f.cliente_activo) : null;
}

function exigirRed(v: unknown): Red {
  if (typeof v !== "string" || !REDES.includes(v as Red)) {
    throw new ErrorApiLocal("datos_invalidos", "Elige la red: Instagram, TikTok, YouTube o Facebook.", 400, { mensaje_en: "Choose the network: Instagram, TikTok, YouTube or Facebook.", campo: "red" });
  }
  return v as Red;
}

function exigirZernio(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !v.trim() || v.length > 100) {
    throw new ErrorApiLocal("datos_invalidos", "El identificador de la cuenta en Zernio no es válido.", 400, { mensaje_en: "The account ID in Zernio is not valid.", campo: "zernio_cuenta_id" });
  }
  return v.trim();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function exigirClipper(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !UUID.test(v)) throw new ErrorApiLocal("datos_invalidos", "Elige un clipper de la lista.", 400, { mensaje_en: "Choose a clipper from the list.", campo: "clipper_id" });
  return v;
}

/**
 * Crea la cuenta en el central (cualquiera de las 4 redes) y la baja. Un clipper solo crea cuentas a su nombre
 * (`clipper_id` = él, como exige la RLS). Devuelve la cuenta local, con el mismo id.
 */
export async function crearCuentaCentral(
  db: Database.Database,
  token: string,
  cliente: string,
  datos: Record<string, unknown>,
  opciones: { rol?: Rol | null } = {},
): Promise<CuentaPublica> {
  const red = exigirRed(datos.red);
  const usuario = normalizarUsuario(red, datos.usuario);
  const zernio = exigirZernio(datos.zernio_cuenta_id);
  const yo = personaDelToken(token);
  const clipper = opciones.rol === "clipper" ? yo : exigirClipper(datos.clipper_id);
  const id = nuevoId();
  await consulta(
    crearClienteCentral(token).from("cuenta_social").insert({ id, cliente_id: cliente, red, usuario, clipper_id: clipper, compartida: datos.compartida === true, ubicacion: null, zernio_cuenta_id: zernio }),
  );
  await sincronizarCuentas(db, token, cliente);
  if (!db.prepare("SELECT 1 FROM cuenta_social WHERE id = ? AND eliminado_en IS NULL").get(id)) {
    throw new ErrorApiLocal("sin_permiso", "La cuenta se ha creado, pero tu rol no te deja verla.", 403, { mensaje_en: "The account was created, but your role does not let you see it." });
  }
  return leerCuenta(db, id);
}

/**
 * Cambia en el central la asignación (`clipper_id`), el id de Zernio, si está compartida y la ubicación propia (`ubicacion_id` local, o
 * null para usar la de la marca), y lo baja. En modo de ubicación global no se puede poner una por cuenta (409).
 */
export async function cambiarCuentaCentral(
  db: Database.Database,
  token: string,
  cliente: string,
  id: string,
  datos: Record<string, unknown>,
  opciones: { rol?: Rol | null } = {},
): Promise<CuentaPublica> {
  const cambios: Record<string, unknown> = {};
  if ("clipper_id" in datos) {
    const c = exigirClipper(datos.clipper_id);
    if (opciones.rol === "clipper" && c !== personaDelToken(token)) {
      throw new ErrorApiLocal("sin_permiso", "Un clipper no puede asignar cuentas a otra persona.", 403, { mensaje_en: "A clipper cannot assign accounts to someone else." });
    }
    cambios.clipper_id = c;
  }
  if ("zernio_cuenta_id" in datos) cambios.zernio_cuenta_id = exigirZernio(datos.zernio_cuenta_id);
  if ("compartida" in datos) {
    if (typeof datos.compartida !== "boolean") throw new ErrorApiLocal("datos_invalidos", "«compartida» es sí o no.", 400, { mensaje_en: "«compartida» is true or false.", campo: "compartida" });
    cambios.compartida = datos.compartida;
  }
  if ("ubicacion_id" in datos) {
    if ((await modoUbicacion(token)) === "global") {
      throw new ErrorApiLocal("ubicacion_global", "La ubicación es la misma para todas las cuentas (lo decide el admin en Ajustes).", 409, {
        mensaje_en: "The location is the same for every account (the admin decides it in Settings).",
      });
    }
    const u = datos.ubicacion_id;
    if (u !== null && !existeUbicacion(db, u, cliente)) {
      throw new ErrorApiLocal("datos_invalidos", "Elige una ubicación que exista, o null para usar la de la marca.", 400, {
        mensaje_en: "Choose a location that exists, or null to use the brand's one.",
        campo: "ubicacion_id",
      });
    }
    cambios.ubicacion = u === null ? null : db.prepare("SELECT id, ciudad, estado, pais, codigo, latitud, longitud FROM ubicacion WHERE id = ? AND marca_id = ?").get(u, cliente);
  }
  for (const m of METAS) {
    if (!(m in datos)) continue;
    cambios[m] = exigirMeta(datos, m);
    // Como cuenta_social_proteger en el central: las metas las pone la dirección del cliente.
    if (!opciones.rol || !["superadmin", "admin", "director"].includes(opciones.rol)) {
      throw new ErrorApiLocal("sin_permiso", "Las metas de la cuenta las pone el admin o el director.", 403, { mensaje_en: "The account goals are set by the admin or the director." });
    }
  }
  if (!Object.keys(cambios).length) throw new ErrorApiLocal("datos_invalidos", "No hay nada que cambiar.", 400, { mensaje_en: "There is nothing to change." });
  const filas = await consulta<unknown>(crearClienteCentral(token).from("cuenta_social").update(cambios).eq("id", id).eq("cliente_id", cliente).select("id"));
  // La RLS no da error al no dejar cambiar una fila: simplemente no la cambia.
  if (Array.isArray(filas) && filas.length === 0) {
    throw new ErrorApiLocal("sin_permiso", "No existe esa cuenta o tu rol no te deja cambiarla.", 403, { mensaje_en: "That account does not exist or your role does not let you change it." });
  }
  await sincronizarCuentas(db, token, cliente);
  if (!db.prepare("SELECT 1 FROM cuenta_social WHERE id = ?").get(id)) throw new ErrorApiLocal("no_encontrado", "No existe esa cuenta.", 404, { mensaje_en: "That account does not exist." });
  return leerCuenta(db, id);
}

/**
 * Guarda (o rota) la clave de Zernio de quien llama en el Vault del central. La clave no sale en ningún error.
 * T6 (20261218001500): el rol usuario (y quien no tiene rol en ningún cliente) no puede: el central da 42501.
 */
export async function guardarClaveZernioCentral(token: string, clave: string): Promise<void> {
  try {
    await consulta(crearClienteCentral(token).rpc("guardar_clave_zernio", { clave }));
  } catch (e) {
    if (e instanceof ErrorApiLocal && e.codigo === "sin_permiso") {
      throw new ErrorApiLocal("sin_permiso", "Tu rol no puede conectar Zernio. Lo conecta un admin, un director, un admin de clippers o un clipper.", 403, {
        mensaje_en: "Your role cannot connect Zernio. An admin, a director, a clipper admin or a clipper connects it.",
      });
    }
    throw e;
  }
}

/** Clippers del cliente (para «Asignar a clipper»). La RLS decide a quién se ve: el clipper, solo a sí mismo. */
export async function clippersDe(token: string, cliente: string): Promise<{ id: string; nombre: string }[]> {
  const c = crearClienteCentral(token);
  const m = await consulta<{ persona_id: string }[]>(c.from("membresia").select("persona_id").eq("cliente_id", cliente).eq("rol", "clipper").is("eliminado_en", null));
  const ids = (m ?? []).map((x) => x.persona_id);
  if (!ids.length) return [];
  const p = await consulta<{ id: string; nombre: string | null; email: string }[]>(c.from("persona").select("id, nombre, email").in("id", ids));
  return (p ?? []).map((x) => ({ id: x.id, nombre: x.nombre?.trim() || x.email })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** El access token del central de esta petición; null en modo local o sin sesión central (claves de CLI/MCP). */
export async function tokenCentralDePeticion(req: Request): Promise<string | null> {
  if (!hayCentral()) return null;
  const local = tokenDe(req);
  return local ? tokenCentralDe(local) : null;
}

/** En modo central, las cuentas y la clave de Zernio se escriben en el central: sin su sesión (o sin red), no se puede. */
export async function exigirTokenCentral(req: Request): Promise<string> {
  const token = await tokenCentralDePeticion(req);
  if (!token) throw SIN_CONEXION();
  return token;
}
