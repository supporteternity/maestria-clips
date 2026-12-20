// E4 · «Mi perfil» de Ajustes (modo central): nombre y carpeta de Drive de la persona, con su sesión (forma A: JWT + RLS;
// la RLS solo deja cambiar esas dos columnas de la propia fila). El email es solo lectura: cambiarlo pide confirmar el email
// nuevo en Supabase Auth y queda fuera de esta tarea. «Cambiar contraseña» pide a Supabase Auth el email de restablecer.
import { ErrorApiLocal } from "../api";
import { crearClienteCentral } from "./cliente";
import { esErrorDeRed } from "./sesion-central";

export interface Perfil {
  nombre: string;
  email: string;
  carpeta_drive: string | null;
}

export const NOMBRE_MAX = 80;
const CARPETA_MAX = 500;
/** Solo carpetas de Drive por https (también con /u/N/ de varias cuentas), con o sin `?usp=sharing`. */
const CARPETA_DRIVE = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/[A-Za-z0-9_-]+\/?(?:\?[^\s#]*)?$/;

const SIN_CONEXION = () =>
  new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
    mensaje_en: "I can't reach the central server. Check the connection and try again.",
  });

/** Valida el cuerpo del PATCH: nombre obligatorio (1–80) y carpeta vacía (null) o un enlace https a una carpeta de Drive. */
export function validarPerfil(cuerpo: Record<string, unknown>): { nombre: string; carpeta_drive: string | null } {
  const nombre = typeof cuerpo.nombre === "string" ? cuerpo.nombre.trim() : "";
  if (!nombre || nombre.length > NOMBRE_MAX) {
    throw new ErrorApiLocal("datos_invalidos", `Escribe tu nombre (hasta ${NOMBRE_MAX} caracteres).`, 400, {
      mensaje_en: `Type your name (up to ${NOMBRE_MAX} characters).`,
      campo: "nombre",
    });
  }
  const bruta = cuerpo.carpeta_drive ?? "";
  const carpeta = typeof bruta === "string" ? bruta.trim() : null;
  if (carpeta === null || (carpeta && (carpeta.length > CARPETA_MAX || !CARPETA_DRIVE.test(carpeta)))) {
    throw new ErrorApiLocal("datos_invalidos", "La carpeta de Drive tiene que ser un enlace https://drive.google.com/drive/folders/… (o déjala vacía).", 400, {
      mensaje_en: "The Drive folder must be a https://drive.google.com/drive/folders/… link (or leave it empty).",
      campo: "carpeta_drive",
    });
  }
  return { nombre, carpeta_drive: carpeta || null };
}

export async function leerPerfil(access: string, persona_id: string): Promise<Perfil> {
  const r = await crearClienteCentral(access).from("persona").select("nombre, email, carpeta_drive").eq("id", persona_id).maybeSingle();
  if (r.error) {
    if (esErrorDeRed(r.error)) throw SIN_CONEXION();
    throw new Error(`persona: ${r.error.message}`);
  }
  const f = r.data as { nombre?: string | null; email?: string; carpeta_drive?: string | null } | null;
  if (!f) throw new ErrorApiLocal("sin_sesion", "Entra con tu email y contraseña para continuar.", 401);
  return { nombre: f.nombre ?? "", email: f.email ?? "", carpeta_drive: f.carpeta_drive || null };
}

export async function guardarPerfil(access: string, persona_id: string, v: { nombre: string; carpeta_drive: string | null }): Promise<Perfil> {
  const r = await crearClienteCentral(access).from("persona").update({ nombre: v.nombre, carpeta_drive: v.carpeta_drive }).eq("id", persona_id);
  if (r.error) {
    if (esErrorDeRed(r.error)) throw SIN_CONEXION();
    throw new Error(`persona: ${r.error.message}`);
  }
  return leerPerfil(access, persona_id);
}

/** Ruta de la app a la que lleva el enlace del email de restablecer (la página pide la contraseña nueva). */
export const RUTA_CONTRASENA_NUEVA = "/contrasena-nueva";

/**
 * URL de /contrasena-nueva de ESTA app, sacada del Host de la petición (que exigirPeticionLocal ya ha validado como local:
 * 127.0.0.1, localhost o [::1], con su puerto). Nunca a fuego: la app puede ir en el 4317 o en otro puerto.
 */
export function urlContrasenaNueva(req: Request): string {
  const host = req.headers.get("host") ?? new URL(req.url).host;
  return new URL(RUTA_CONTRASENA_NUEVA, `http://${host}`).toString();
}

/**
 * Pide a Supabase Auth el email de restablecer la contraseña, con el enlace de vuelta a `redirectTo`. Neutro: si el central
 * dice que no (su propio límite, etc.), se anota sin el email y se responde igual; solo un fallo de red se dice.
 * Con `conSesion` (el email es el de la propia persona) no es neutro: si no sale, 502 `email_no_enviado` (hallazgo 14).
 */
export async function pedirCambioContrasena(email: string, redirectTo: string, conSesion = false): Promise<void> {
  let error: unknown = null;
  try {
    ({ error } = await crearClienteCentral(null).auth.resetPasswordForEmail(email, { redirectTo }));
  } catch (e) {
    error = e;
  }
  if (!error) return;
  if (esErrorDeRed(error)) throw SIN_CONEXION();
  console.error("[mclips] perfil/contrasena: el central no envió el email:", (error as { message?: string }).message ?? String(error));
  if (conSesion) {
    throw new ErrorApiLocal("email_no_enviado", "El servidor central no ha podido enviar el email. Vuelve a probar más tarde o cámbiala con la contraseña actual.", 502, {
      mensaje_en: "The central server could not send the email. Try again later or change it with your current password.",
    });
  }
}

/** Mínimo 8: el central pide 6 (config.jsonc), pero la entrada de la app pide 8; máximo 72 (bcrypt de Supabase Auth). */
export const CONTRASENA_MIN = 8;
export const CONTRASENA_MAX = 72;

const ENLACE_CADUCADO = () =>
  new ErrorApiLocal("enlace_caducado", "El enlace ha caducado o ya se usó. Pide otro desde Ajustes → Contraseña → «¿No recuerdas la actual?».", 400, {
    mensaje_en: "The link has expired or was already used. Ask for another one from Settings → Password → “Forgot the current one?”.",
  });

/**
 * Pone la contraseña nueva con la sesión de recuperación del enlace del email (flujo implícito de supabase-js: el enlace
 * vuelve con #access_token=…&refresh_token=…&type=recovery). Abre esa sesión en un cliente de usar y tirar, llama a
 * updateUser y la cierra (scope local: solo esa sesión).
 */
export async function ponerContrasenaNueva(cuerpo: Record<string, unknown>): Promise<{ id: string; email: string } | null> {
  const { access_token, refresh_token, contrasena } = cuerpo;
  if (typeof contrasena !== "string" || contrasena.length < CONTRASENA_MIN || contrasena.length > CONTRASENA_MAX) {
    throw new ErrorApiLocal("datos_invalidos", `La contraseña tiene que tener entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres.`, 400, {
      mensaje_en: `The password must be between ${CONTRASENA_MIN} and ${CONTRASENA_MAX} characters long.`,
      campo: "contrasena",
    });
  }
  if (typeof access_token !== "string" || !access_token || access_token.length > 8192 || typeof refresh_token !== "string" || !refresh_token || refresh_token.length > 1024) {
    throw ENLACE_CADUCADO();
  }
  const c = crearClienteCentral(null);
  let r: { data?: { session?: { user?: { id?: string; email?: string } } | null }; error: unknown };
  try {
    r = await c.auth.setSession({ access_token, refresh_token });
  } catch (e) {
    r = { error: e };
  }
  if (r.error) {
    if (esErrorDeRed(r.error)) throw SIN_CONEXION();
    throw ENLACE_CADUCADO();
  }
  await actualizarContrasena(c, contrasena, "contrasena", ENLACE_CADUCADO);
  const u = r.data?.session?.user;
  return u?.id && u.email ? { id: u.id, email: u.email.trim().toLowerCase() } : null;
}

/**
 * Pone `contrasena` con la sesión ya abierta en `c` (updateUser), traduce sus errores con `campo` y cierra esa sesión
 * (scope local: solo la de usar y tirar). `sinSesion` es el error si el central no la acepta.
 */
async function actualizarContrasena(c: ReturnType<typeof crearClienteCentral>, contrasena: string, campo: string, sinSesion: () => Error): Promise<void> {
  let u: { error: unknown };
  try {
    u = await c.auth.updateUser({ password: contrasena });
  } catch (e) {
    u = { error: e };
  }
  if (u.error) {
    const e = u.error as { code?: string; name?: string; message?: string; status?: number };
    if (esErrorDeRed(e)) throw SIN_CONEXION();
    if (e.code === "same_password") {
      throw new ErrorApiLocal("contrasena_igual", "Esa es tu contraseña de ahora. Escribe una distinta.", 400, {
        mensaje_en: "That is your current password. Type a different one.",
        campo,
      });
    }
    if (e.code === "weak_password" || e.name === "AuthWeakPasswordError") {
      throw new ErrorApiLocal("contrasena_debil", "El servidor central no acepta esa contraseña por ser poco segura. Prueba con una más larga.", 400, {
        mensaje_en: "The central server does not accept that password because it is too weak. Try a longer one.",
        campo,
      });
    }
    if (e.status === 401 || e.status === 403 || e.name === "AuthSessionMissingError") throw sinSesion();
    throw new Error(`updateUser: ${e.message ?? String(e)}`);
  }
  try {
    await c.auth.signOut({ scope: "local" });
  } catch {
    /* mejor esfuerzo: la contraseña ya está cambiada */
  }
}

const largoValido = (x: unknown, min: number): x is string => typeof x === "string" && x.length >= min && x.length <= CONTRASENA_MAX;

/** Valida el cuerpo de «Cambiar contraseña»: `nueva` de 8 a 72 caracteres y `actual` no vacía (hasta 72). */
export function validarCambioContrasena(cuerpo: Record<string, unknown>): { actual: string; nueva: string } {
  const { actual, nueva } = cuerpo;
  if (!largoValido(nueva, CONTRASENA_MIN)) {
    throw new ErrorApiLocal("datos_invalidos", `La contraseña nueva tiene que tener entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres.`, 400, {
      mensaje_en: `The new password must be between ${CONTRASENA_MIN} and ${CONTRASENA_MAX} characters long.`,
      campo: "nueva",
    });
  }
  if (!largoValido(actual, 1)) {
    throw new ErrorApiLocal("datos_invalidos", "Escribe tu contraseña actual.", 400, { mensaje_en: "Type your current password.", campo: "actual" });
  }
  return { actual, nueva };
}

/**
 * «Cambiar contraseña» de Ajustes, sin email: comprueba `actual` entrando en el central con `email` (el de la sesión, nunca
 * del cuerpo) en un cliente de usar y tirar, y pone `nueva` con esa misma sesión.
 */
export async function cambiarContrasena(email: string, { actual, nueva }: { actual: string; nueva: string }): Promise<void> {
  const c = crearClienteCentral(null);
  let r: { error: unknown };
  try {
    r = await c.auth.signInWithPassword({ email, password: actual });
  } catch (e) {
    r = { error: e };
  }
  if (r.error) {
    if (esErrorDeRed(r.error)) throw SIN_CONEXION();
    throw ACTUAL_MAL();
  }
  await actualizarContrasena(c, nueva, "nueva", ACTUAL_MAL);
}

const ACTUAL_MAL = () =>
  new ErrorApiLocal("contrasena_actual_mal", "La contraseña actual no es correcta.", 400, { mensaje_en: "The current password is not correct.", campo: "actual" });
