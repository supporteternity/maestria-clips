// F2 · equipo, clientes y solicitudes de acceso en el central (modo central). Todo con el JWT de la persona: la RLS y
// las funciones del central (invitar, aprobar_solicitud, crear_cliente, quitar_de_cliente, rechazar_solicitud) son la
// barrera que vale. La app comprueba antes con quienPuedeInvitar para no llamar en balde y dar un mensaje claro.
import { ErrorApiLocal } from "../api";
import { emailValido } from "../sesion";
import { quienPuedeInvitar } from "../permisos";
import { crearClienteCentral } from "./cliente";
import { modoCentral } from "./config";
import { misClientes } from "./clientes";
import { ROLES, type Rol } from "./tipos";

export interface PersonaEquipo {
  persona_id: string;
  nombre: string;
  email: string;
  rol: Rol;
  en_prueba: boolean;
  responsable_id: string | null;
  /** El cliente de esta membresía (con «Todos los clientes», una fila por membresía); null en los superadmin. */
  cliente_id: string | null;
  /** C4 (ampliarEquipo): nombres de todos sus clientes que quien mira puede ver. */
  clientes?: string[];
  /** C4 (ampliarEquipo): último inicio de sesión; null = nunca ha entrado; undefined = el central no lo sabe dar. */
  ultimo_acceso?: string | null;
}

type ErrorSupabase = { code?: string | null; message?: string | null } | null;

const SIN_CONEXION_EN = "I can't reach the central server. Check the connection and try again.";

/** Un error del central, como lo entiende la app: 42501 → 403 sin_permiso; 22023 → 400; P0002 → 404; sin código → red. */
export function errorDeRpc(e: ErrorSupabase): ErrorApiLocal {
  const codigo = e?.code ?? "";
  if (codigo === "42501") return new ErrorApiLocal("sin_permiso", "No tienes permiso para hacer esto.", 403, { mensaje_en: "You don't have permission to do this." });
  if (codigo === "22023") return new ErrorApiLocal("datos_invalidos", `El servidor central no lo acepta: ${e?.message ?? ""}`.trim(), 400, { mensaje_en: "The central server does not accept this." });
  if (codigo === "P0002") return new ErrorApiLocal("no_existe", "Ya no existe en el servidor central.", 404, { mensaje_en: "It no longer exists on the central server." });
  if (!codigo) return new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, { mensaje_en: SIN_CONEXION_EN });
  return new ErrorApiLocal("error_central", `El servidor central ha dado un error (${codigo}).`, 502, { mensaje_en: `The central server returned an error (${codigo}).` });
}

function comprobar<T>(r: { data: T; error: ErrorSupabase }): T {
  if (r.error) throw errorDeRpc(r.error);
  return r.data;
}

const porNombre = (a: { nombre: string; persona_id?: string }, b: { nombre: string; persona_id?: string }) =>
  a.nombre.localeCompare(b.nombre, "es") || (a.persona_id ?? "").localeCompare(b.persona_id ?? "");

/**
 * Personas de un cliente con su rol (o, con `cliente` null, «Todos los clientes»: todas las membresías que la RLS deja
 * ver, más los superadmin). Por nombre.
 */
export async function listarEquipo(token: string, cliente: string | null): Promise<PersonaEquipo[]> {
  const c = crearClienteCentral(token);
  let q = c.from("membresia").select("persona_id, cliente_id, rol, en_prueba, responsable_id").is("eliminado_en", null);
  if (cliente) q = q.eq("cliente_id", cliente);
  const membresias = (comprobar(await q) ?? []) as { persona_id: string; cliente_id: string; rol: Rol; en_prueba: boolean; responsable_id: string | null }[];
  const ids = [...new Set(membresias.map((m) => m.persona_id))];
  const personas = ids.length
    ? ((comprobar(await c.from("persona").select("id, nombre, email").in("id", ids).is("eliminado_en", null)) ?? []) as { id: string; nombre: string; email: string }[])
    : [];
  const porId = new Map(personas.map((p) => [p.id, p]));
  const lista: PersonaEquipo[] = membresias
    .filter((m) => porId.has(m.persona_id))
    .map((m) => ({ persona_id: m.persona_id, nombre: porId.get(m.persona_id)!.nombre, email: porId.get(m.persona_id)!.email, rol: m.rol, en_prueba: m.en_prueba, responsable_id: m.responsable_id, cliente_id: m.cliente_id }));
  if (!cliente) {
    const supers = (comprobar(await c.from("persona").select("id, nombre, email").eq("es_superadmin", true).is("eliminado_en", null)) ?? []) as { id: string; nombre: string; email: string }[];
    for (const s of supers) lista.push({ persona_id: s.id, nombre: s.nombre, email: s.email, rol: "superadmin", en_prueba: false, responsable_id: null, cliente_id: null });
  }
  return lista.sort(porNombre);
}

/** El central aún no tiene la función (PostgREST PGRST202 o Postgres 42883): central sin migrar. */
const sinFuncion = (e: ErrorSupabase) => e?.code === "PGRST202" || e?.code === "42883";

/**
 * C4 · columnas «Clientes» y «Último acceso» de Equipo y roles: a cada persona le añade los nombres de sus clientes
 * (los que la RLS deja ver a quien mira) y su último inicio de sesión (función ultimo_acceso del central, con la misma
 * regla que la RLS de `persona`). Si el central aún no tiene ultimo_acceso, el último acceso queda sin dato.
 */
export async function ampliarEquipo(token: string, personas: PersonaEquipo[]): Promise<PersonaEquipo[]> {
  const ids = [...new Set(personas.map((p) => p.persona_id))];
  if (!ids.length) return [];
  const c = crearClienteCentral(token);
  const [membresias, mios, acceso] = await Promise.all([
    c.from("membresia").select("persona_id, cliente_id").in("persona_id", ids).is("eliminado_en", null),
    misClientes(token),
    c.rpc("ultimo_acceso", { personas: ids }),
  ]);
  const nombres = new Map(mios.map((x) => [x.id, x.nombre]));
  const clientesDe = new Map<string, string[]>();
  for (const m of (comprobar(membresias) ?? []) as { persona_id: string; cliente_id: string }[]) {
    const nombre = nombres.get(m.cliente_id);
    if (nombre) clientesDe.set(m.persona_id, [...(clientesDe.get(m.persona_id) ?? []), nombre]);
  }
  let accesos: Map<string, string | null> | null = null;
  if (!sinFuncion(acceso.error)) {
    const filas = (comprobar(acceso) ?? []) as { persona_id: string; ultimo_acceso: string | null }[];
    accesos = new Map(filas.map((f) => [f.persona_id, f.ultimo_acceso]));
  }
  return personas.map((p) => ({
    ...p,
    clientes: (clientesDe.get(p.persona_id) ?? []).sort((a, b) => a.localeCompare(b, "es")),
    ultimo_acceso: accesos ? (accesos.has(p.persona_id) ? accesos.get(p.persona_id)! : undefined) : undefined,
  }));
}

/** El rol de quien llama en ese cliente (superadmin en todos); null si no tiene acceso. */
async function miRolEn(token: string, cliente: string): Promise<Rol | null> {
  return (await misClientes(token)).find((x) => x.id === cliente)?.rol ?? null;
}

const SIN_PERMISO = (rol: string) =>
  new ErrorApiLocal("sin_permiso", `No puedes dar el rol «${rol}» en este cliente.`, 403, { mensaje_en: `You can't give the «${rol}» role in this client.` });

function validarInvitacion(d: { email: unknown; rol: unknown; cliente_id: unknown }): { email: string; rol: Rol; cliente_id: string } {
  if (!emailValido(d.email)) throw new ErrorApiLocal("datos_invalidos", "Escribe un email válido.", 400, { mensaje_en: "Enter a valid email.", campo: "email" });
  if (typeof d.rol !== "string" || !ROLES.includes(d.rol as Rol) || d.rol === "superadmin") {
    throw new ErrorApiLocal("datos_invalidos", "Elige un rol válido.", 400, { mensaje_en: "Choose a valid role.", campo: "rol" });
  }
  if (typeof d.cliente_id !== "string" || !d.cliente_id.trim()) {
    throw new ErrorApiLocal("datos_invalidos", "Elige el cliente.", 400, { mensaje_en: "Choose the client.", campo: "cliente_id" });
  }
  return { email: (d.email as string).trim().toLowerCase(), rol: d.rol as Rol, cliente_id: d.cliente_id.trim() };
}

/** R3: la dirección de ESTA app (del Host, que exigirPeticionLocal ya validó como local), a la que vuelve el email. */
export function origenApp(req: Request): string {
  return `http://${req.headers.get("host") ?? new URL(req.url).host}`;
}

/** R3: qué pasó con el email de invitación. `no_enviado`: la invitación vale igual (entrará con «Pide acceso»). */
export type EmailInvitacion = "enviado" | "ya_tiene_cuenta" | "no_enviado";

type ConFunciones = { functions?: { invoke: (nombre: string, o: { body: unknown }) => Promise<{ data: unknown; error: unknown }> } };

/**
 * R3 (V2-FR-012, 094): pide a la Edge Function `invitar` (con el JWT de quien invita) el email con el enlace para entrar,
 * que vuelve a `app` (esta app, sacada del Host) con la URL del servidor y su anon. La función comprueba otra vez el
 * permiso. Nunca lanza: si no hay app, la función no está publicada o falla, la invitación ya guardada vale igual.
 */
async function enviarEmailInvitacion(token: string, d: { email: string; rol: Rol; cliente_id: string }, app: string | undefined): Promise<EmailInvitacion> {
  if (!app) return "no_enviado";
  try {
    const c = crearClienteCentral(token) as unknown as ConFunciones;
    if (!c.functions?.invoke) return "no_enviado";
    const servidor = modoCentral()?.url;
    const r = await c.functions.invoke("invitar", { body: { email: d.email, cliente: d.cliente_id, rol: d.rol, app, servidor } });
    if (r.error) return "no_enviado";
    const datos = (r.data ?? {}) as { enviado?: unknown; motivo?: unknown };
    if (datos.enviado === true) return "enviado";
    return datos.motivo === "ya_tiene_cuenta" ? "ya_tiene_cuenta" : "no_enviado";
  } catch {
    return "no_enviado";
  }
}

/**
 * Invita (o cambia el rol de quien ya está). La app comprueba quienPuedeInvitar; el central lo vuelve a comprobar.
 * Con `app` (la dirección de esta app), además manda el email de invitación (R3).
 */
export async function invitarPersona(
  token: string,
  datos: { email: unknown; rol: unknown; cliente_id: unknown },
  opciones: { app?: string } = {},
): Promise<{ email: EmailInvitacion }> {
  const d = validarInvitacion(datos);
  const mio = await miRolEn(token, d.cliente_id);
  if (!mio || !quienPuedeInvitar(mio).includes(d.rol)) throw SIN_PERMISO(d.rol);
  comprobar(await crearClienteCentral(token).rpc("invitar", { email: d.email, cliente: d.cliente_id, rol: d.rol }));
  return { email: await enviarEmailInvitacion(token, d, opciones.app) };
}

/**
 * A1 · invitar sin SMTP: guarda la invitación igual que invitarPersona y pide a la función `invitar` (modo "enlace") el
 * enlace para entrar, sin email, para que quien invita se lo mande a mano. `enlace: null`: ya tiene cuenta y no lo necesita.
 * A diferencia del email, aquí un fallo sí se dice: sin enlace no hay nada que copiar.
 */
export async function enlaceInvitacion(
  token: string,
  datos: { email: unknown; rol: unknown; cliente_id: unknown },
  opciones: { app: string },
): Promise<{ enlace: string | null }> {
  const d = validarInvitacion(datos);
  const mio = await miRolEn(token, d.cliente_id);
  if (!mio || !quienPuedeInvitar(mio).includes(d.rol)) throw SIN_PERMISO(d.rol);
  const c = crearClienteCentral(token);
  comprobar(await c.rpc("invitar", { email: d.email, cliente: d.cliente_id, rol: d.rol }));
  const sinEnlace = (mensaje = "No pude sacar el enlace de invitación del central. ¿Está publicada la función «invitar»?") =>
    new ErrorApiLocal("sin_enlace", mensaje, 502, { mensaje_en: "I couldn't get the invitation link from the central server." });
  const fn = (c as unknown as ConFunciones).functions;
  if (!fn?.invoke) throw sinEnlace();
  const r = await fn.invoke("invitar", { body: { email: d.email, cliente: d.cliente_id, rol: d.rol, app: opciones.app, modo: "enlace" } }).catch(() => ({ data: null, error: {} }));
  if (r.error) {
    // FunctionsHttpError lleva la respuesta en `context`: su mensaje (p. ej. el freno de 20 al día) es el que vale.
    const cuerpo = await (r.error as { context?: Response }).context?.json?.().catch(() => null);
    // Auditoría 21-dic: abrir el enlace le daría también las invitaciones de otros clientes; por email sí puede ir.
    if (cuerpo?.error === "otras_invitaciones") {
      throw new ErrorApiLocal("otras_invitaciones", "El enlace solo es para quien no tiene invitaciones en otros clientes (ni con otro rol que tú no das): mándale la invitación por email.", 409, {
        mensaje_en: "The link is only for people with no invitations from other clients (or with a role you can't give): send them the invitation by email.",
      });
    }
    throw sinEnlace(typeof cuerpo?.mensaje === "string" ? cuerpo.mensaje : undefined);
  }
  const enlace = (r.data as { enlace?: unknown } | null)?.enlace;
  return { enlace: typeof enlace === "string" ? enlace : null };
}

/** Quita a alguien del cliente (borrado suave de su membresía). Las reglas las pone quitar_de_cliente del central. */
export async function quitarDeCliente(token: string, persona: unknown, cliente: unknown): Promise<void> {
  if (typeof persona !== "string" || !persona || typeof cliente !== "string" || !cliente) {
    throw new ErrorApiLocal("datos_invalidos", "Falta la persona o el cliente.", 400, { mensaje_en: "The person or the client is missing." });
  }
  comprobar(await crearClienteCentral(token).rpc("quitar_de_cliente", { persona, cliente }));
}

/** Nuevo cliente (solo superadmin) y, si se dan, las invitaciones de su usuario (cliente final) y su director. */
export async function crearCliente(
  token: string,
  datos: { nombre: unknown; email_usuario?: unknown; email_director?: unknown },
  opciones: { app?: string } = {},
): Promise<{ id: string }> {
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim() : "";
  if (!nombre) throw new ErrorApiLocal("datos_invalidos", "Escribe el nombre de la marca.", 400, { mensaje_en: "Enter the brand name.", campo: "nombre" });
  for (const [campo, v] of [["email_usuario", datos.email_usuario], ["email_director", datos.email_director]] as const) {
    if (v !== undefined && v !== null && v !== "" && !emailValido(v)) throw new ErrorApiLocal("datos_invalidos", "Escribe un email válido.", 400, { mensaje_en: "Enter a valid email.", campo });
  }
  const c = crearClienteCentral(token);
  const id = comprobar(await c.rpc("crear_cliente", { nombre })) as string;
  const invitaciones: [unknown, Rol][] = [[datos.email_director, "director"], [datos.email_usuario, "usuario"]];
  for (const [email, rol] of invitaciones) {
    if (typeof email === "string" && email.trim()) {
      const e = email.trim().toLowerCase();
      comprobar(await c.rpc("invitar", { email: e, cliente: id, rol }));
      await enviarEmailInvitacion(token, { email: e, rol, cliente_id: id }, opciones.app);
    }
  }
  return { id };
}

export interface ResumenCliente {
  id: string;
  nombre: string;
  directores: string[];
  cuentas: number;
  clippers: number;
  /** Vistas ganadas este mes (kpis del central, del día 1 del mes a ahora), con la RLS de quien mira. */
  vistas_mes: number;
}

/** Vistas ganadas por un cliente del día 1 del mes (hora de este equipo) a `ahora` (kpis del central). */
async function vistasDelMes(token: string, cliente: string, ahora: Date): Promise<number> {
  const desde = new Date(ahora.getFullYear(), ahora.getMonth(), 1).toISOString();
  const d = comprobar(await crearClienteCentral(token).rpc("kpis", { cliente, desde, hasta: ahora.toISOString() })) as unknown;
  const fila = ((Array.isArray(d) ? d[0] : d) ?? {}) as { vistas?: unknown };
  return Number(fila.vistas ?? 0) || 0;
}

/**
 * T8-4: las vistas del mes de todos los clientes con una sola consulta (metricas_por por cliente, central
 * 20261222000100). Si el central no la tiene o falla, la vía de antes: kpis cliente a cliente.
 */
async function vistasDelMesDeTodos(token: string, ids: string[], ahora: Date): Promise<number[]> {
  const desde = new Date(ahora.getFullYear(), ahora.getMonth(), 1).toISOString();
  try {
    const r = await crearClienteCentral(token).rpc("metricas_por", { cliente: null as unknown as string, desde, hasta: ahora.toISOString(), por: "cliente" });
    if (!r.error && Array.isArray(r.data)) {
      const por = new Map((r.data as { clave: string; vistas: unknown }[]).map((f) => [f.clave, Number(f.vistas ?? 0) || 0]));
      return ids.map((id) => por.get(id) ?? 0);
    }
  } catch {
    /* sin red o sin la función: la vía de antes */
  }
  return Promise.all(ids.map((id) => vistasDelMes(token, id, ahora)));
}

/** Tarjetas de la pantalla Clientes: nombre, directores, nº de cuentas y de clippers y vistas del mes (lo que la RLS deja ver). */
export async function resumenClientes(token: string, ahora: Date = new Date()): Promise<ResumenCliente[]> {
  const clientes = await misClientes(token);
  if (!clientes.length) return [];
  const ids = clientes.map((x) => x.id);
  const c = crearClienteCentral(token);
  const equipo = await listarEquipo(token, null);
  const cuentas = (comprobar(await c.from("cuenta_social").select("id, cliente_id").in("cliente_id", ids).is("eliminado_en", null)) ?? []) as { cliente_id: string }[];
  const vistas = await vistasDelMesDeTodos(token, ids, ahora);
  return clientes.map((cl, i) => ({
    id: cl.id,
    nombre: cl.nombre,
    directores: equipo.filter((p) => p.cliente_id === cl.id && p.rol === "director").map((p) => p.nombre),
    cuentas: cuentas.filter((x) => x.cliente_id === cl.id).length,
    clippers: equipo.filter((p) => p.cliente_id === cl.id && p.rol === "clipper").length,
    vistas_mes: vistas[i],
  }));
}

export interface SolicitudPendiente {
  id: string;
  email: string;
  nombre: string;
  creado_en: string;
}

/** Solicitudes «Pide acceso» pendientes (las ve quien puede aprobar: la RLS decide). */
export async function listarSolicitudes(token: string): Promise<SolicitudPendiente[]> {
  const r = await crearClienteCentral(token).from("solicitud_acceso").select("id, email, nombre, creado_en").eq("estado", "pendiente").is("eliminado_en", null);
  return ((comprobar(r) ?? []) as SolicitudPendiente[]).sort((a, b) => a.creado_en.localeCompare(b.creado_en));
}

/** Una invitación vigente (aprobada, no anulada, de menos de 14 días): la que `membresias_invitadas` aún convertiría. */
export interface InvitacionVigente {
  id: string;
  email: string;
  rol: Rol;
  creado_en: string;
}

/** Auditoría 18-dic: las invitaciones vigentes que ve quien gestiona (la RLS de solicitud_acceso decide cuáles). */
export async function listarInvitaciones(token: string, ahora: Date = new Date()): Promise<InvitacionVigente[]> {
  const desde = new Date(ahora.getTime() - 14 * 24 * 3_600_000).toISOString();
  const r = await crearClienteCentral(token).from("solicitud_acceso").select("id, email, rol, creado_en").eq("estado", "aprobada").is("eliminado_en", null).gt("creado_en", desde);
  return ((comprobar(r) ?? []) as InvitacionVigente[]).sort((a, b) => b.creado_en.localeCompare(a.creado_en));
}

/** «Anular invitación» (auditoría 18-dic): anular_invitacion del central decide quién puede. */
export async function anularInvitacion(token: string, id: string): Promise<void> {
  comprobar(await crearClienteCentral(token).rpc("anular_invitacion", { solicitud: id }));
}

export async function aprobarSolicitud(token: string, id: string, datos: { cliente_id: unknown; rol: unknown }): Promise<void> {
  const d = validarInvitacion({ email: "x@x.es", rol: datos.rol, cliente_id: datos.cliente_id });
  const mio = await miRolEn(token, d.cliente_id);
  if (!mio || !quienPuedeInvitar(mio).includes(d.rol)) throw SIN_PERMISO(d.rol);
  comprobar(await crearClienteCentral(token).rpc("aprobar_solicitud", { solicitud: id, cliente: d.cliente_id, rol: d.rol }));
}

export async function rechazarSolicitud(token: string, id: string): Promise<void> {
  comprobar(await crearClienteCentral(token).rpc("rechazar_solicitud", { solicitud: id }));
}

/**
 * «Pide acceso» (sin sesión): crea la cuenta en Supabase Auth (la persona nace `pendiente`) y la solicitud pendiente,
 * con el cliente del enlace (`codigo`, DECISIONES 3.8). Si ya estaba invitada, el registro le da sus membresías y puede
 * entrar ya (`activa`), sin solicitud. Con la invitación por email sin abrir, estado_pedir_acceso responde como a
 * cualquier email (sin oráculo) y es Auth (la base, invitada_sin_robo) quien rechaza el registro: el mismo sin_enlace.
 */
export async function pedirAcceso(datos: { nombre: unknown; email: unknown; contrasena: unknown; codigo?: unknown }): Promise<{ estado: "pendiente" | "activa" }> {
  const nombre = typeof datos.nombre === "string" ? datos.nombre.trim().slice(0, 120) : "";
  if (!nombre) throw new ErrorApiLocal("datos_invalidos", "Escribe tu nombre.", 400, { mensaje_en: "Enter your name.", campo: "nombre" });
  if (!emailValido(datos.email)) throw new ErrorApiLocal("datos_invalidos", "Escribe un email válido.", 400, { mensaje_en: "Enter a valid email.", campo: "email" });
  if (typeof datos.contrasena !== "string" || datos.contrasena.length < 8) {
    throw new ErrorApiLocal("datos_invalidos", "La contraseña debe tener al menos 8 caracteres.", 400, { mensaje_en: "The password must be at least 8 characters long.", campo: "contrasena" });
  }
  const email = (datos.email as string).trim().toLowerCase();
  const codigo = typeof datos.codigo === "string" && datos.codigo.trim() && datos.codigo.length <= 200 ? datos.codigo.trim() : null;
  // Antes de crear la cuenta en Auth (DECISIONES 3.8): sin el enlace de un cliente, no se pide a ciegas.
  const estado = comprobar(await crearClienteCentral(null).rpc("estado_pedir_acceso", { email, codigo })) as string | null;
  if (estado !== "con_enlace" && estado !== "invitado") throw SIN_ENLACE();
  const anonimo = crearClienteCentral(null);
  let alta: { data: { user: { id: string } | null; session: { access_token: string } | null }; error: { status?: number; message?: string; code?: string; name?: string } | null };
  try {
    alta = (await anonimo.auth.signUp({ email, password: datos.contrasena, options: { data: { nombre } } })) as typeof alta;
  } catch {
    throw errorDeRpc(null);
  }
  if (alta.error) {
    if (alta.error.status === 0 || alta.error.name === "AuthRetryableFetchError") throw errorDeRpc(null);
    // L8 (20261231000900): el central rechaza registrarse sobre una invitación por email sin abrir (invitada_sin_robo, un
    // before update: GoTrue dice «updating user»). Otro 500 (p. ej. «saving new user» de un alta nueva) es del servidor (S1).
    // shortcut: un fallo de persona_confirmada en un update también sale sin_enlace; separarlo pide un código propio en L8.
    if (alta.error.status === 500 && /database error updating user/i.test(alta.error.message ?? "")) throw SIN_ENLACE();
    if (alta.error.status === 500) throw errorDeRpc({ code: alta.error.code || "500" });
    if (alta.error.code === "user_already_exists" || /already registered/i.test(alta.error.message ?? "")) {
      throw new ErrorApiLocal("ya_existe", "Ya hay una cuenta con este email. Entra con tu contraseña.", 409, { mensaje_en: "There is already an account with this email. Sign in with your password.", campo: "email" });
    }
    throw new ErrorApiLocal("datos_invalidos", alta.error.message || "El servidor central no acepta estos datos.", 400, { mensaje_en: "The central server does not accept these details." });
  }
  // Ya invitada (invitación guardada): al registrarse, el central le da la membresía; no hace falta solicitud.
  if (estado === "invitado") return { estado: "activa" };
  // Con sesión (sin confirmar el email) se sabe si ya estaba invitada: entonces ya está activa y no hace falta solicitud.
  const access = alta.data.session?.access_token;
  if (access && alta.data.user) {
    const p = await crearClienteCentral(access).from("persona").select("estado").eq("id", alta.data.user.id).maybeSingle();
    if (!p.error && (p.data as { estado?: string } | null)?.estado === "activa") return { estado: "activa" };
  }
  comprobar(await crearClienteCentral(null).rpc("pedir_acceso", { codigo, email, nombre }));
  return { estado: "pendiente" };
}

const SIN_ENLACE = () =>
  new ErrorApiLocal("sin_enlace", "Para pedir acceso necesitas el enlace que te comparte un administrador o un director de tu equipo. Pídeselo y ábrelo en esta app. Si te invitaron por email, abre el enlace de ese email.", 400, {
    mensaje_en: "To request access you need the link an administrator or director of your team shares with you. Ask them for it and open it in this app. If you were invited by email, open the link in that email.",
  });

/** Enlace para pedir acceso a `cliente` (DECISIONES 3.8): lo comparte quien gestiona ese cliente. El central decide quién. */
export async function enlacePedirAcceso(token: string, cliente: string, app: string): Promise<{ codigo: string; enlace: string }> {
  const codigo = comprobar(await crearClienteCentral(token).rpc("enlace_pedir_acceso", { cliente })) as string;
  const c = modoCentral();
  const u = new URL("/bienvenida", app);
  if (c) u.searchParams.set("unirme", Buffer.from(JSON.stringify({ url: c.url.replace(/\/+$/, ""), anon: c.anon })).toString("base64url"));
  u.searchParams.set("acceso", codigo);
  return { codigo, enlace: u.toString() };
}

/** 403 si el rol de la sesión (en el cliente activo) no está entre los permitidos. Devuelve el rol. */
export function exigirRol(rol: Rol | null, permitido: (rol: Rol) => boolean): Rol {
  if (!rol || !permitido(rol)) throw new ErrorApiLocal("sin_permiso", "Tu rol no tiene acceso a esto.", 403, { mensaje_en: "Your role does not have access to this." });
  return rol;
}

/** El cliente activo de la sesión, o 409 sin_cliente. */
export function exigirCliente(cliente: string | null): string {
  if (!cliente) throw new ErrorApiLocal("sin_cliente", "Aún no tienes clientes asignados.", 409, { mensaje_en: "You have not been assigned any clients yet." });
  return cliente;
}
