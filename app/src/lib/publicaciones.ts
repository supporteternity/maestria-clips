// Publicar en Instagram por Zernio: validación, reglas FR-031 (4 días, 10 Trial Reels al día, 30-45 min) y envío.
// Un Reel (version_id) o, desde C7, un carrusel cerrado (carrusel_id; regla 56): a este no le tocan los 4 días ni la huella.
// Nunca se reintenta solo (FR-028b). La clave de idempotencia es el id de la publicación.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { carpetaDatos } from "./base";
import { leerSecreto, simulando } from "./conexiones";
import { registrarError } from "./registro";
import { nuevoId } from "./ulid";
import { ahoraIso, fechaHoraLocal } from "./fechas";
import { crearClienteZernio, horaPublicacion, type PostZernio, type ResultadoPublicacion } from "@/integraciones/zernio/cliente";
import { seguirPublicacion } from "./estado-publicacion";
import { traducirErrorZernio, accionDeCodigoZernio } from "./errores-zernio";
import { ErrorIntegracion, type Fetch } from "@/integraciones/comun/http";
import { ubicacionParaCuenta, type Ubicacion } from "./ubicaciones";
import { ejecutarMotor, carpetaTrabajo } from "./motores";
import { ERROR_CIERRE_PUBLICANDO } from "./cola";
import { carruselParaPublicar, avisosLimitesCarrusel } from "./publicar-carrusel";
import { alQuedarFallida, alQuedarProgramada, alQuedarPublicada } from "./central/bandeja";
import { hayCentral } from "./central/config";
import { crearClienteCentral } from "./central/cliente";
import { tokenCentralDeAlguna } from "./central/sesion-central";
import { puede } from "./permisos";
import { huella as huellaSesion } from "./sesion";
import { descripcionPorRed, type RedSocial } from "./descripciones";
import { textoDelJugoParaVersion } from "./jugo";
import type { Rol } from "./central/tipos";

const MIN = 60_000;
const DIAS_ENTRE_REPETICIONES = 4;
const MAXIMO_TRIAL_AL_DIA = 10;
const MINUTOS_MINIMOS = 30;
const MINUTOS_RECOMENDADOS = 45;
/** V2-FR-027: más de 6 Trial Reels por cada reel de feed en una cuenta → aviso (no bloquea). */
const TRIALS_POR_FEED = 6;
/** Ventana de lo que se pide al central y de la proporción trials/feed. Las reglas de 4 días y 24 h caben de sobra. */
export const DIAS_PUBLICACIONES_EQUIPO = 30;

/** Una publicación de la cuenta según el central (de cualquier clipper o equipo): lo mínimo para las reglas. */
export interface PublicacionDeCuenta {
  id: string;
  huella_dhash: string | null;
  tipo: string;
  publicada_en: string;
  /** T6: cuándo se pasó ese trial al feed (`publicaciones_de_cuenta_con_feed`); null si no; sin el campo si el central es viejo. */
  al_feed_en?: string | null;
}

/** El central aún no tiene la función (proyecto sin la migración): PostgREST da PGRST202, Postgres 42883. */
const faltaFuncion = (e: { code?: string } | null) => !!e && (e.code === "PGRST202" || e.code === "42883");

/**
 * V2-FR-026 (Review Focus 2): las publicaciones de TODOS en esa cuenta (también las de otros clientes que la tienen dada
 * de alta), con el JWT de la persona. `publicaciones_de_cuenta_con_feed` (T6) da id, huella, tipo, fecha y `al_feed_en`;
 * si el central aún no la tiene, la vieja `publicaciones_de_cuenta` (A5), sin `al_feed_en`.
 * Si el central no responde o lo niega: 503 sin_conexion (quien llama decide si sigue con lo local).
 */
export async function publicacionesDeCuenta(token: string, cuenta: string, desde: Date | string): Promise<PublicacionDeCuenta[]> {
  const iso = typeof desde === "string" ? desde : desde.toISOString();
  let r: { data: unknown; error: { message?: string; code?: string } | null };
  try {
    const central = crearClienteCentral(token);
    r = (await central.rpc("publicaciones_de_cuenta_con_feed", { cuenta, desde: iso })) as typeof r;
    if (faltaFuncion(r.error)) r = (await central.rpc("publicaciones_de_cuenta", { cuenta, desde: iso })) as typeof r;
  } catch (e) {
    r = { data: null, error: { message: (e as Error)?.message } };
  }
  if (r.error) {
    throw new ErrorApiLocal("sin_conexion", `No puedo leer del servidor central lo publicado en esa cuenta${r.error.message ? ` (${r.error.message})` : ""}.`, 503, {
      mensaje_en: "I can't read from the central server what has been published on that account.",
    });
  }
  return ((r.data ?? []) as PublicacionDeCuenta[]).map((f) => ({ id: f.id, huella_dhash: f.huella_dhash ?? null, tipo: f.tipo, publicada_en: f.publicada_en, ...("al_feed_en" in f ? { al_feed_en: f.al_feed_en ?? null } : {}) }));
}

/** Aviso cuando se publica sin poder mirar el central: las reglas solo ven lo de este equipo. */
const AVISO_SIN_CENTRAL = "No pude consultar el servidor central: las reglas de publicación solo han mirado lo de este equipo, no lo de otros clippers en esta cuenta.";
const AVISO_SIN_CENTRAL_EN = "I could not check the central server: the posting rules only looked at this computer, not at other clippers on this account.";

/**
 * En modo central, lo publicado en la cuenta por todos (desde hace 30 días). En modo local, nada. Si no hay token o el
 * central no responde, sigue sin ello y lo avisa (nunca bloquea por eso: la parte local sigue funcionando).
 */
export async function publicacionesDelEquipo(
  db: Database.Database,
  cuenta_id: string,
  opciones: { tokenCentral?: string | null; ahora?: Date } = {},
): Promise<{ externas: PublicacionDeCuenta[]; avisos: string[]; avisos_en: string[] }> {
  if (!hayCentral()) return { externas: [], avisos: [], avisos_en: [] };
  const desde = new Date((opciones.ahora ?? new Date()).getTime() - DIAS_PUBLICACIONES_EQUIPO * 24 * 60 * MIN);
  try {
    const token = opciones.tokenCentral ?? (await tokenCentralDeAlguna(db))?.token ?? null;
    if (!token) throw new Error("sin sesión central");
    return { externas: await publicacionesDeCuenta(token, cuenta_id, desde), avisos: [], avisos_en: [] };
  } catch {
    return { externas: [], avisos: [AVISO_SIN_CENTRAL], avisos_en: [AVISO_SIN_CENTRAL_EN] };
  }
}

/** V2-FR-027: trials y reels de feed («feed» en el central, «normal» en local) y si pasa de 6:1. Nunca bloquea. */
export function avisoFeed(pubs: { tipo: string }[]): { trials: number; feed: number; aviso: boolean } {
  const trials = pubs.filter((p) => p.tipo === "trial").length;
  const feed = pubs.filter((p) => p.tipo === "feed" || p.tipo === "normal").length;
  return { trials, feed, aviso: trials / Math.max(feed, 1) > TRIALS_POR_FEED };
}

/**
 * V2-FR-030/031: publicar directo (la ruta de la persona). Un clipper en prueba no puede: lo envía a Revisión. El camino
 * del encargo aprobado (lib/central/encargos.ts) no pasa por aquí. Sin rol central (modo local o clave de CLI), nada.
 */
export function exigirPublicarDirecto(rol: Rol | null, enPrueba: boolean): void {
  if (!rol) return;
  if (puede(rol, "publicar", { enPrueba })) return;
  if (rol === "clipper") {
    throw new ErrorApiLocal("en_prueba", "Aún estás en prueba: no puedes publicar directo. Envíalo a revisión y tu director lo aprobará.", 403, {
      mensaje_en: "You are still on trial: you can't publish directly. Send it for review and your director will approve it.",
    });
  }
  throw new ErrorApiLocal("sin_permiso", "Tu rol no tiene permiso para publicar.", 403, { mensaje_en: "Your role is not allowed to publish." });
}

/** ¿Sigue en prueba esta persona en ese cliente? Lo dice el central (membresia.en_prueba). Sin respuesta: 503. */
export async function enPruebaEnCentral(token: string, persona_id: string, cliente_id: string): Promise<boolean> {
  let r: { data: { en_prueba?: boolean } | null; error: { message?: string } | null };
  try {
    r = (await crearClienteCentral(token).from("membresia").select("en_prueba").eq("persona_id", persona_id).eq("cliente_id", cliente_id).is("eliminado_en", null).maybeSingle()) as typeof r;
  } catch (e) {
    r = { data: null, error: { message: (e as Error)?.message } };
  }
  if (r.error) {
    throw new ErrorApiLocal("sin_conexion", "No puedo comprobar en el servidor central si puedes publicar directo. Vuelve a intentarlo.", 503, {
      mensaje_en: "I can't check on the central server whether you can publish directly. Try again.",
    });
  }
  return r.data?.en_prueba !== false;
}

/**
 * Lo último que la sesión local sabe de `en_prueba` (Review Focus 1: A1 lo guarda en `sesion_central` al refrescar la
 * sesión). null si la columna aún no existe o no tiene valor.
 */
function enPruebaGuardado(db: Database.Database, tokenLocal: string | null): boolean | null {
  if (!tokenLocal) return null;
  const columnas = db.prepare("PRAGMA table_info(sesion_central)").all() as { name: string }[];
  if (!columnas.some((c) => c.name === "en_prueba")) return null;
  const f = db.prepare("SELECT en_prueba FROM sesion_central WHERE token_local_hash = ?").get(huellaSesion(tokenLocal)) as { en_prueba: number | null } | undefined;
  return f?.en_prueba === null || f?.en_prueba === undefined ? null : f.en_prueba === 1;
}

/**
 * La barrera de la ruta de publicar directo: con rol de clipper, pregunta al central si sigue en prueba. Si el central no
 * responde, vale lo último guardado en la sesión; sin eso, 503 (no se deja publicar a ciegas).
 */
export async function comprobarPublicarDirecto(
  ctx: { db: Database.Database; persona_id: string; marca_id: string; rol_central: Rol | null; quien?: string },
  tokenCentral: string | null,
  tokenLocal: string | null = null,
): Promise<void> {
  // B7: una clave de CLI/MCP no trae sesión (rol_central null): en modo central vale el rol de su persona en el cliente.
  if (ctx.quien && ctx.quien !== "persona") return comprobarPublicarDirectoDePersona(ctx.db, ctx.persona_id, ctx.marca_id, null);
  if (!ctx.rol_central) return;
  let enPrueba = false;
  if (ctx.rol_central === "clipper") {
    try {
      if (!tokenCentral) throw new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
        mensaje_en: "I can't reach the central server. Check the connection and try again.",
      });
      enPrueba = await enPruebaEnCentral(tokenCentral, ctx.persona_id, ctx.marca_id);
    } catch (e) {
      const guardado = enPruebaGuardado(ctx.db, tokenLocal);
      if (guardado === null) throw e;
      enPrueba = guardado;
    }
  }
  exigirPublicarDirecto(ctx.rol_central, enPrueba);
}

/** Lo último que este equipo sabe del rol y `en_prueba` de una persona en un cliente (su sesión más reciente en él). */
function rolGuardadoDePersona(db: Database.Database, persona_id: string, marca_id: string): { rol: Rol | null; enPrueba: boolean | null } | null {
  const columnas = db.prepare("PRAGMA table_info(sesion_central)").all() as { name: string }[];
  const conPrueba = columnas.some((c) => c.name === "en_prueba");
  const f = db
    .prepare(`SELECT rol_activo, ${conPrueba ? "en_prueba" : "NULL AS en_prueba"} FROM sesion_central WHERE persona_id = ? AND cliente_activo = ? ORDER BY actualizado_en DESC LIMIT 1`)
    .get(persona_id, marca_id) as { rol_activo: Rol | null; en_prueba: number | null } | undefined;
  return f ? { rol: f.rol_activo, enPrueba: f.en_prueba == null ? null : f.en_prueba === 1 } : null;
}

/**
 * B7: publicar directo por un camino sin la sesión de la ruta (clave de CLI/MCP, fijados). Solo en modo central. El rol
 * es `rolConocido` (el de la sesión) o el guardado de esa persona en el cliente; sin rol, 403. Un clipper pregunta al
 * central con el token de su propia sesión (si es la más reciente); si no se puede, vale lo guardado; sin nada, 503.
 */
export async function comprobarPublicarDirectoDePersona(db: Database.Database, persona_id: string, marca_id: string, rolConocido: Rol | null): Promise<void> {
  if (!hayCentral()) return;
  const guardado = rolGuardadoDePersona(db, persona_id, marca_id);
  const rol = rolConocido ?? guardado?.rol ?? null;
  if (!rol) {
    throw new ErrorApiLocal("sin_permiso", "No sé tu rol en este cliente. Entra en la app con tu cuenta, elige este cliente y vuelve a intentarlo.", 403, {
      mensaje_en: "I don't know your role in this client. Sign in to the app with your account, pick this client and try again.",
    });
  }
  let enPrueba = false;
  if (rol === "clipper") {
    let enCentral: boolean | null = null;
    let fallo: unknown = null;
    try {
      const alguna = await tokenCentralDeAlguna(db);
      if (alguna?.persona_id === persona_id) enCentral = await enPruebaEnCentral(alguna.token, persona_id, marca_id);
    } catch (e) {
      fallo = e;
    }
    const sabido = enCentral ?? guardado?.enPrueba ?? null;
    if (sabido === null) {
      if (fallo) throw fallo;
      throw new ErrorApiLocal("sin_conexion", "No puedo comprobar en el servidor central si puedes publicar directo. Abre la app con tu cuenta y vuelve a intentarlo.", 503, {
        mensaje_en: "I can't check on the central server whether you can publish directly. Open the app with your account and try again.",
      });
    }
    enPrueba = sabido;
  }
  exigirPublicarDirecto(rol, enPrueba);
}

/**
 * R5 (T6, `publicacion_crear`): el encargo «publicar» lo ejecuta la app de `persona_id`, sin la ruta de publicar directo.
 * El central nunca deja crear publicaciones al admin de clippers ni al usuario: se para ANTES de publicar en Zernio (si
 * no, la publicación sale, la bandeja no la puede subir y acaba en Errores). El rol es el guardado de su sesión en ese
 * cliente; sin rol conocido, decide el central (no se bloquea a ciegas). El clipper en prueba sí: el encargo es su
 * aprobación (`publicar_aprobado`).
 */
export function exigirPublicarEncargo(db: Database.Database, persona_id: string, marca_id: string): void {
  if (!hayCentral()) return;
  const rol = rolGuardadoDePersona(db, persona_id, marca_id)?.rol ?? null;
  if (rol === "admin_clippers" || rol === "usuario") {
    throw new ErrorApiLocal("sin_permiso", "Tu rol no publica en este cliente: lo publica el clipper, un director o un admin.", 403, {
      mensaje_en: "Your role does not post in this client: a clipper, a director or an admin posts it.",
    });
  }
}

export interface PedidoPublicar {
  /** Lo que se publica: una versión (Reel) o un carrusel cerrado (C7). Siempre uno y solo uno. */
  version_id: string | null;
  carrusel_id: string | null;
  cuenta_social_id: string;
  tipo: "trial" | "normal";
  texto: string;
  /** ISO en el futuro; vacío = publicar ya. */
  programada_para: string | null;
  /** Si es un reintento manual: la publicación fallida o dudosa que se vuelve a enviar (FR-028b). */
  reintentar_id: string | null;
  /** Tanda 3 §16: el texto (y en YouTube, el título) sale del jugo del clip. */
  usar_jugo?: true;
}

export interface Preparada {
  pedido: PedidoPublicar;
  usuario: string;
  zernio_cuenta_id: string;
  /** El vídeo de la versión; en un carrusel, vacío (van `rutas_imagenes`). */
  ruta_absoluta: string;
  /** C7: los JPG del carrusel (1.jpg … N.jpg), en orden; vacío en un Reel. */
  rutas_imagenes: string[];
  huella: string | null;
  avisos: string[];
  /** Regla 36: la misma lista que `avisos`, en el mismo orden y con los mismos datos, en inglés. */
  avisos_en: string[];
  /** Regla 20: la ubicación que se escribirá en la copia que se sube (la de la cuenta o la de la marca). */
  ubicacion: Ubicacion | null;
  /** v2 (F4b): la red de la cuenta; TikTok, YouTube y Facebook se publican sin Trial. */
  red: RedSocial;
  /** YouTube: el título del Short (el gancho, hasta 100 caracteres); null en las demás. */
  titulo: string | null;
}

const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function fechaLarga(d: Date, idioma: "es" | "en" = "es"): string {
  return fechaHoraLocal(d, idioma);
}

/** Sin la clave de Zernio no se puede publicar ni leer métricas (fuera de simulación): todos lo dicen igual (H27, regla 41). */
export function exigirClaveZernio(db: Database.Database, marca_id: string, simular: boolean): void {
  if (!simular && !leerSecreto(db, marca_id, "zernio")) {
    throw new ErrorApiLocal("sin_clave", "Falta la clave de Zernio. Añádela en Ajustes → Conexiones.", 400, { mensaje_en: "The Zernio key is missing. Add it in Settings → Connections." });
  }
}

/**
 * Una imagen suelta en el feed (fijados, V2-FR-063): sube la imagen y crea el post en Zernio. FR-034: solo este módulo
 * llama a crearPublicacion; quien la usa ya ha exigido `confirmar: true`, permisos, cuenta activa y la clave de Zernio.
 */
export async function publicarImagenSuelta(
  zernio: ReturnType<typeof crearClienteZernio>,
  p: { cuentaId: string; texto: string; nombre: string; datos: Buffer; claveIdempotencia: string; programadaPara?: string; alSubir?: () => void },
): Promise<ResultadoPublicacion> {
  const url = await zernio.subirImagen({ nombre: p.nombre, tipo: "image/jpeg", datos: p.datos });
  p.alSubir?.(); // P4-3: desde aquí, un fallo sin respuesta deja el envío en duda (no se sabe si llegó)
  return zernio.crearPublicacion({ cuentaId: p.cuentaId, texto: p.texto, imagenes: [url], trial: null, claveIdempotencia: p.claveIdempotencia, programadaPara: p.programadaPara });
}

/** Valida el pedido, las reglas, el archivo y que esté la clave de Zernio. No escribe nada. */
export function prepararPublicacion(
  db: Database.Database,
  marca_id: string,
  cuerpo: Record<string, unknown>,
  ahora: Date = new Date(),
  opciones: { externas?: PublicacionDeCuenta[] } = {},
): Preparada {
  const externas = opciones.externas ?? [];
  cuerpo = { ...cuerpo };
  const reintentar_id = texto(cuerpo.reintentar_id) ?? null;
  if (reintentar_id) {
    const previa = db
      .prepare("SELECT version_id, carrusel_id, cuenta_social_id, tipo, estado, zernio_post_id, error_id, publicada_en FROM publicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL")
      .get(reintentar_id, marca_id) as { version_id: string | null; carrusel_id: string | null; cuenta_social_id: string; tipo: string; estado: string; zernio_post_id: string | null; error_id: string | null; publicada_en: string | null } | undefined;
    if (!previa) throw new ErrorApiLocal("no_encontrado", "No existe esa publicación.", 404, { mensaje_en: "That post does not exist." });
    if (!reintentable(previa)) {
      throw new ErrorApiLocal("no_reintentable", "Solo se pueden reintentar las publicaciones fallidas o las que quedaron dudosas.", 409, {
        mensaje_en: "Only failed posts or posts left in doubt can be retried.",
      });
    }
    if (enVuelo.has(reintentar_id)) throw new ErrorApiLocal("en_envio", "Esa publicación se está enviando ahora mismo. Espera a que termine.", 409, { mensaje_en: EN_ENVIO_EN });
    // Un reintento repite exactamente lo que se intentó.
    cuerpo = { ...cuerpo, version_id: previa.version_id, carrusel_id: previa.carrusel_id, cuenta_social_id: previa.cuenta_social_id, tipo: previa.tipo };
    // P4-2: una dudosa programada (pendiente con su hora, aún por llegar) se reintenta para esa hora, no para ya.
    const hora = previa.estado === "pendiente" && previa.publicada_en ? Date.parse(previa.publicada_en) : NaN;
    if (cuerpo.programada_para === undefined && hora > ahora.getTime()) cuerpo.programada_para = previa.publicada_en;
  }
  const version_id = texto(cuerpo.version_id);
  const carrusel_id = texto(cuerpo.carrusel_id);
  const cuenta_id = texto(cuerpo.cuenta_social_id);
  if (version_id && carrusel_id) {
    throw new ErrorApiLocal("datos_invalidos", "Elige una versión o un carrusel, no los dos.", 400, { mensaje_en: "Choose a version or a carousel, not both.", campo: "carrusel_id" });
  }
  if (!version_id && !carrusel_id) throw new ErrorApiLocal("datos_invalidos", "Falta la versión que quieres publicar.", 400, { mensaje_en: "The version to publish is missing.", campo: "version_id" });
  if (!cuenta_id) throw new ErrorApiLocal("datos_invalidos", "Falta la cuenta donde publicar.", 400, { mensaje_en: "The account to publish to is missing.", campo: "cuenta_social_id" });
  // Un carrusel siempre es publicación normal: los Trial son solo de Reels (regla 56).
  const tipoPedido = cuerpo.tipo as "trial" | "normal" | undefined;
  if (tipoPedido !== undefined && tipoPedido !== "trial" && tipoPedido !== "normal") throw new ErrorApiLocal("datos_invalidos", "El tipo debe ser «trial» o «normal».", 400, { mensaje_en: "The type must be \"trial\" or \"normal\".", campo: "tipo" });
  if (carrusel_id && tipoPedido === "trial") {
    throw new ErrorApiLocal("trial_no_carrusel", "Un carrusel no puede ir como Trial Reel: los Trial son solo de Reels. Publícalo como publicación normal.", 400, {
      mensaje_en: "A carousel cannot go out as a Trial Reel: Trials are only for Reels. Publish it as a regular post.",
      campo: "tipo",
    });
  }
  let programada: Date | null = null;
  if (cuerpo.programada_para !== undefined && cuerpo.programada_para !== null && cuerpo.programada_para !== "") {
    programada = typeof cuerpo.programada_para === "string" ? new Date(cuerpo.programada_para) : new Date(NaN);
    if (Number.isNaN(programada.getTime())) throw new ErrorApiLocal("datos_invalidos", "La fecha para programar no es válida (usa el formato 2026-12-31T18:00:00Z).", 400, { mensaje_en: "The scheduling date is not valid (use the format 2026-12-31T18:00:00Z).", campo: "programada_para" });
    if (programada.getTime() <= ahora.getTime()) throw new ErrorApiLocal("datos_invalidos", "La fecha para programar ya pasó.", 400, { mensaje_en: "The scheduling date has already passed.", campo: "programada_para" });
    // El mismo tope que el central (publicacion_proteger, 20261230000100).
    if (programada.getTime() > ahora.getTime() + 60 * 24 * 60 * MIN) throw new ErrorApiLocal("datos_invalidos", "La fecha para programar no puede pasar de 60 días desde hoy.", 400, { mensaje_en: "The scheduling date cannot be more than 60 days from today.", campo: "programada_para" });
  }

  const cuenta = db
    .prepare("SELECT id, red, usuario, zernio_cuenta_id, estado FROM cuenta_social WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL")
    .get(cuenta_id, marca_id) as { id: string; red: RedSocial; usuario: string; zernio_cuenta_id: string | null; estado: string } | undefined;
  if (!cuenta) throw new ErrorApiLocal("no_encontrado", "No existe esa cuenta.", 404, { mensaje_en: "That account does not exist." });
  if (cuenta.estado !== "activa") {
    throw new ErrorApiLocal("cuenta_inactiva", `@${cuenta.usuario} está ${cuenta.estado}. Actívala antes de publicar.`, 400, {
      mensaje_en: `@${cuenta.usuario} is not active (${cuenta.estado}). Activate it before publishing.`,
    });
  }
  if (!cuenta.zernio_cuenta_id) {
    throw new ErrorApiLocal("cuenta_sin_zernio", `@${cuenta.usuario} no tiene el identificador de Zernio. Añádelo en la cuenta antes de publicar.`, 400, {
      mensaje_en: `@${cuenta.usuario} has no Zernio ID. Add it to the account before publishing.`,
    });
  }

  // Sin tipo: Trial Reel en Instagram; en TikTok, YouTube o Facebook (y un carrusel), normal. Los Trial son solo de Instagram.
  const tipo: "trial" | "normal" = tipoPedido ?? (carrusel_id || cuenta.red !== "instagram" ? "normal" : "trial");
  if (tipo === "trial" && cuenta.red !== "instagram") {
    throw new ErrorApiLocal("trial_solo_instagram", `@${cuenta.usuario} es de ${cuenta.red}: los Trial Reels son solo de Instagram. Publícalo como publicación normal.`, 400, {
      mensaje_en: `@${cuenta.usuario} is a ${cuenta.red} account: Trial Reels are only for Instagram. Publish it as a regular post.`,
      campo: "tipo",
    });
  }

  if (carrusel_id) return prepararCarrusel(db, marca_id, carrusel_id, { cuenta: { ...cuenta, zernio_cuenta_id: cuenta.zernio_cuenta_id }, tipo, programada, ahora, reintentar_id, textoPedido: texto(cuerpo.texto), externas });

  const v = db
    .prepare("SELECT id, gancho, descripcion, huella_dhash, ruta, limpio FROM version WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL")
    .get(version_id, marca_id) as { id: string; gancho: string | null; descripcion: string | null; huella_dhash: string | null; ruta: string | null; limpio: number } | undefined;
  if (!v) throw new ErrorApiLocal("no_encontrado", "No existe esa versión.", 404, { mensaje_en: "That version does not exist." });
  if (!v.limpio) {
    throw new ErrorApiLocal("version_sin_limpiar", "A esta versión aún no se le han quitado los metadatos. Límpiala antes de publicar.", 400, {
      mensaje_en: "The metadata has not been removed from this version yet. Clean it before publishing.",
    });
  }
  const datos = path.resolve(carpetaDatos());
  const absoluta = v.ruta ? path.resolve(datos, v.ruta) : null;
  if (!absoluta || !absoluta.startsWith(datos + path.sep) || !fs.existsSync(absoluta) || !fs.statSync(absoluta).isFile()) {
    throw new ErrorApiLocal("archivo_falta", "No encuentro el vídeo de esta versión. Puede que se haya movido o borrado.", 404, {
      mensaje_en: "I can't find the video for this version. It may have been moved or deleted.",
    });
  }

  exigirClaveZernio(db, marca_id, simulando());
  const { avisos, avisos_en } = comprobarReglas(db, { cuenta, version: v, tipo, momento: programada ?? ahora, excluir: reintentar_id, externas });
  // V2-FR-025: el texto de cada red (su límite de caracteres) y, en YouTube, el título (el gancho).
  // Tanda 3 §16: «Usar los textos del jugo» (sin texto escrito a mano): el texto de esa red del paquete del clip, ya validado.
  // Al confirmar, el pedido del token trae ese mismo texto y `usar_jugo`: sigue valiendo (y en YouTube, su título).
  const jugo = cuerpo.usar_jugo === true || cuerpo.usar_jugo === "1" ? textoDelJugoParaVersion(db, marca_id, v.id, cuenta.red) : null;
  const delJugo = jugo && (!texto(cuerpo.texto) || texto(cuerpo.texto) === jugo.texto.trim()) ? jugo : null;
  const { texto: textoFinal, titulo } = delJugo
    ? { texto: delJugo.texto, titulo: cuenta.red === "youtube" ? delJugo.titulo : null }
    : descripcionPorRed(cuenta.red, { gancho: v.gancho, descripcion: texto(cuerpo.texto) ?? v.descripcion ?? "" });
  if (!textoFinal.trim()) {
    // Se deja publicar (decisión del dueño), pero que no pille por sorpresa.
    avisos.push("Esta versión no tiene descripción: se publicará sin texto. Escríbela en Editar («Escribir descripciones») o pon un texto arriba.");
    avisos_en.push("This version has no description: it will be published without text. Write it in Edit (“Write descriptions”) or enter a text above.");
  }
  return {
    pedido: { version_id: v.id, carrusel_id: null, cuenta_social_id: cuenta.id, tipo, texto: textoFinal, programada_para: programada ? programada.toISOString() : null, reintentar_id, ...(delJugo ? { usar_jugo: true } : {}) },
    usuario: cuenta.usuario,
    zernio_cuenta_id: cuenta.zernio_cuenta_id,
    ruta_absoluta: absoluta,
    rutas_imagenes: [],
    huella: v.huella_dhash,
    avisos,
    avisos_en,
    ubicacion: ubicacionParaCuenta(db, marca_id, cuenta.id),
    red: cuenta.red,
    titulo,
  };
}

/**
 * C7 (regla 56): la parte de prepararPublicacion propia de un carrusel. Solo `cerrado` y con sus JPG; texto por defecto,
 * su descripción. Reglas: no aplican los 4 días ni la huella (son de vídeo); sí los 30 minutos entre subidas a la cuenta.
 * Sin ubicación aparte: los JPG ya la llevan desde el cierre del carrusel (la de la marca).
 */
function prepararCarrusel(
  db: Database.Database,
  marca_id: string,
  carrusel_id: string,
  a: { cuenta: { id: string; red: RedSocial; usuario: string; zernio_cuenta_id: string }; tipo: "trial" | "normal"; programada: Date | null; ahora: Date; reintentar_id: string | null; textoPedido: string | undefined; externas: PublicacionDeCuenta[] },
): Preparada {
  const c = carruselParaPublicar(db, marca_id, carrusel_id);
  exigirClaveZernio(db, marca_id, simulando());
  const { avisos, avisos_en } = comprobarReglas(db, { cuenta: a.cuenta, version: null, tipo: a.tipo, momento: a.programada ?? a.ahora, excluir: a.reintentar_id, externas: a.externas });
  const textoFinal = a.textoPedido ?? c.descripcion ?? "";
  if (!textoFinal.trim()) {
    avisos.push("Este carrusel no tiene descripción: se publicará sin texto. Escríbela en Carruseles o pon un texto arriba.");
    avisos_en.push("This carousel has no description: it will be published without text. Write it in Carousels or enter a text above.");
  }
  return {
    pedido: { version_id: null, carrusel_id: c.id, cuenta_social_id: a.cuenta.id, tipo: a.tipo, texto: textoFinal, programada_para: a.programada ? a.programada.toISOString() : null, reintentar_id: a.reintentar_id },
    usuario: a.cuenta.usuario,
    zernio_cuenta_id: a.cuenta.zernio_cuenta_id,
    ruta_absoluta: "",
    rutas_imagenes: c.rutas,
    huella: null,
    avisos,
    avisos_en,
    ubicacion: null,
    red: a.cuenta.red,
    titulo: null,
  };
}

/** Instagram rechaza el Trial Reel de una cuenta con menos seguidores que esto (ensayo R3-11 del 12-dic). */
export const SEGUIDORES_TRIAL = 200;

/**
 * Mejora 1 del informe de R3-11: antes de un Trial Reel, los seguidores de la cuenta en Zernio (lectura gratis). Si se
 * sabe que no llega a 200, 422 trial_sin_seguidores: Instagram lo rechazaría. Si Zernio no da el dato (sin acceso a
 * analíticas, la cuenta no aparece o falla), no bloquea: sigue como antes. Un Reel normal no pregunta nada.
 */
export async function exigirSeguidoresTrial(db: Database.Database, marca_id: string, p: Preparada, opciones: { fetch?: Fetch } = {}): Promise<void> {
  if (p.pedido.tipo !== "trial" || p.pedido.carrusel_id) return;
  const dato = await seguidoresEnZernio(db, marca_id, p.zernio_cuenta_id, opciones);
  if (!dato || dato.seguidores >= SEGUIDORES_TRIAL) return;
  throw new ErrorApiLocal(
    "trial_sin_seguidores",
    `@${p.usuario} tiene ${dato.seguidores} seguidores según Zernio, e Instagram solo permite Trial Reels desde ${SEGUIDORES_TRIAL}. Publícalo como Reel normal.`,
    422,
    { mensaje_en: `@${p.usuario} has ${dato.seguidores} followers according to Zernio, and Instagram only allows Trial Reels from ${SEGUIDORES_TRIAL}. Publish it as a Regular Reel.`, campo: "tipo" },
  );
}

/** Seguidores de una cuenta en Zernio (lectura gratis); null si Zernio no da el dato o falla. */
async function seguidoresEnZernio(db: Database.Database, marca_id: string, zernio_cuenta_id: string, opciones: { fetch?: Fetch } = {}): Promise<{ seguidores: number } | null> {
  try {
    const zernio = crearClienteZernio({ clave: () => leerSecreto(db, marca_id, "zernio"), simular: simulando(), fetch: opciones.fetch });
    return await zernio.seguidoresDeCuenta(zernio_cuenta_id);
  } catch {
    return null;
  }
}

/** Publicar arranca en «Post normal» si la cuenta no llega a SEGUIDORES_TRIAL: sus seguidores, o null si no se saben. */
export async function seguidoresDeCuenta(db: Database.Database, marca_id: string, cuenta_id: string): Promise<number | null> {
  const c = db.prepare("SELECT zernio_cuenta_id FROM cuenta_social WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(cuenta_id, marca_id) as
    | { zernio_cuenta_id: string | null }
    | undefined;
  if (!c) throw new ErrorApiLocal("no_encontrado", "No existe esa cuenta.", 404, { mensaje_en: "That account does not exist." });
  if (!c.zernio_cuenta_id) return null;
  return (await seguidoresEnZernio(db, marca_id, c.zernio_cuenta_id))?.seguidores ?? null;
}

/** Avisos de límites de la vista previa: los del vídeo (avisosLimitesInstagram) o, en un carrusel, 8 MB por imagen. */
export async function avisosLimites(p: Preparada): Promise<{ avisos: string[]; avisos_en: string[] }> {
  return p.pedido.carrusel_id ? avisosLimitesCarrusel(p.rutas_imagenes) : avisosLimitesInstagram(p.ruta_absoluta);
}

const UMBRAL_DHASH = 8; // el mismo que usa el motor de huella (motores/comun/huella.py)

function bitsDistintos(a: bigint, b: bigint): number {
  let x = a ^ b;
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

/** La comparación de siempre, con BigInt: solo para huellas que no son una lista de hashes hexadecimales de hasta 64 bits. */
function huellasParecidasLenta(a: string, b: string): boolean {
  try {
    const x = (JSON.parse(a) as string[]).map((h) => BigInt("0x" + h));
    const y = (JSON.parse(b) as string[]).map((h) => BigInt("0x" + h));
    if (!x.length || x.length !== y.length) return false;
    const lisa = (h: bigint) => h === 0n || h === (1n << 64n) - 1n;
    if (x.some(lisa) || y.some(lisa)) return false;
    return x.reduce((t, h, i) => t + bitsDistintos(h, y[i]), 0) / x.length <= UMBRAL_DHASH;
  } catch {
    return a === b; // no es una huella legible: solo vale si es exactamente la misma cadena
  }
}

const popcount32 = (v: number) => {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};

// T8-2: cada huella se lee una sola vez (pares de 32 bits); agruparGanadores la compara con cientos de publicaciones.
// shortcut: la caché se vacía entera al pasar de 10 000 huellas; basta para una pasada de ganadores.
const huellasLeidas = new Map<string, Uint32Array | null>();
function leerHuella(h: string): Uint32Array | null {
  const ya = huellasLeidas.get(h);
  if (ya !== undefined) return ya;
  let leida: Uint32Array | null = null; // null: no es una lista de hashes de hasta 16 cifras → camino lento
  try {
    const lista = JSON.parse(h) as unknown;
    if (Array.isArray(lista) && lista.every((x) => typeof x === "string" && /^[0-9a-fA-F]{1,16}$/.test(x))) {
      leida = new Uint32Array(lista.length * 2);
      (lista as string[]).forEach((x, i) => {
        const p = x.padStart(16, "0");
        leida![2 * i] = parseInt(p.slice(0, 8), 16);
        leida![2 * i + 1] = parseInt(p.slice(8), 16);
      });
    }
  } catch {
    leida = null;
  }
  if (huellasLeidas.size >= 10_000) huellasLeidas.clear();
  huellasLeidas.set(h, leida);
  return leida;
}

/** ¿Son el mismo vídeo? Media de bits distintos de la huella ≤ 8. Las huellas ilegibles o de fotogramas lisos no sirven para decidir. */
export function huellasParecidas(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const x = leerHuella(a);
  const y = leerHuella(b);
  if (!x || !y) return huellasParecidasLenta(a, b);
  if (!x.length || x.length !== y.length) return false;
  const lisa = (h: Uint32Array) => {
    for (let i = 0; i < h.length; i += 2) {
      if ((h[i] === 0 && h[i + 1] === 0) || (h[i] === 0xffffffff && h[i + 1] === 0xffffffff)) return true;
    }
    return false;
  };
  if (lisa(x) || lisa(y)) return false;
  let distintos = 0;
  for (let i = 0; i < x.length; i++) distintos += popcount32((x[i] ^ y[i]) >>> 0);
  return distintos / (x.length / 2) <= UMBRAL_DHASH;
}

/** Regla 41: `en_envio` en inglés (vista previa y confirmar dicen lo mismo). */
const EN_ENVIO_EN = "That post is being sent right now. Wait for it to finish.";

/**
 * Publicaciones que se están enviando ahora mismo en este proceso. Vive en globalThis (como el lector horario): la ruta
 * de publicar y el lector (arrancado desde instrumentation.ts, empaquetado aparte) tienen que ver el mismo conjunto.
 */
const CLAVE_EN_VUELO = Symbol.for("mclips.publicacionesEnVuelo");
type GlobalEnVuelo = typeof globalThis & { [CLAVE_EN_VUELO]?: Set<string> };
export function publicacionesEnVuelo(): Set<string> {
  const g = globalThis as GlobalEnVuelo;
  return (g[CLAVE_EN_VUELO] ??= new Set<string>());
}
const enVuelo = publicacionesEnVuelo();

/** Para buscarDuplicado: un post de Zernio cuyo id ya es de otra publicación de la app no puede ser esta. */
function deOtraPublicacion(db: Database.Database, id: string): (zernioId: string) => boolean {
  const q = db.prepare("SELECT 1 FROM publicacion WHERE zernio_post_id = ? AND id <> ? LIMIT 1");
  return (zernioId) => !!q.get(zernioId, id);
}

/** Fallida, o dudosa (se envió y no sabemos si llegó): sin id de Zernio y con su error anotado. */
export function reintentable(p: { estado: string; zernio_post_id: string | null; error_id: string | null }): boolean {
  return p.estado === "fallida" || (p.estado === "pendiente" && p.zernio_post_id === null && p.error_id !== null);
}

/** Reglas FR-031 contra lo ya publicado o pendiente en esa cuenta. Devuelve avisos (y en inglés, regla 36); si se incumple, lanza. */
function comprobarReglas(
  db: Database.Database,
  a: { cuenta: { id: string; usuario: string }; version: { id: string; huella_dhash: string | null } | null; tipo: string; momento: Date; excluir: string | null; externas?: PublicacionDeCuenta[] },
): { avisos: string[]; avisos_en: string[] } {
  const todas = db
    .prepare(
      `SELECT p.id, p.version_id, CASE WHEN p.carrusel_id IS NOT NULL THEN 'carrusel' ELSE p.tipo END AS tipo, COALESCE(p.publicada_en, p.creado_en) AS cuando, v.huella_dhash AS huella, p.al_feed_en AS al_feed
         FROM publicacion p LEFT JOIN version v ON v.id = p.version_id
        WHERE p.cuenta_social_id = ? AND p.estado IN ('pendiente','publicada') AND p.eliminado_en IS NULL
       UNION ALL
       -- P4-3: los fijados enviados también son subidas a la cuenta (no tienen fila en publicacion).
       SELECT f.id, NULL, 'fijado', COALESCE(f.publicada_en, f.actualizado_en), NULL, NULL
         FROM fijado f WHERE f.cuenta_social_id = ? AND f.estado IN ('en_zernio','dudoso','publicada') AND f.eliminado_en IS NULL`,
    )
    .all(a.cuenta.id, a.cuenta.id) as { id: string; version_id: string | null; tipo: string; cuando: string; huella: string | null; al_feed?: string | null }[];
  // V2-FR-026: más lo que el central sabe de esa cuenta (otros clippers y equipos), sin contar dos veces lo que ya está aquí.
  const locales = new Set(todas.map((p) => p.id));
  for (const e of a.externas ?? []) {
    if (locales.has(e.id)) continue;
    // V2-FR-027: «feed» del central es un Reel de feed («normal» en local); carruseles y fijados quedan con su tipo.
    // T6: un trial que alguien pasó al feed en el central cuenta como feed en el 6:1 (como al_feed_en en local).
    todas.push({ id: e.id, version_id: null, tipo: e.tipo === "feed" ? "normal" : e.tipo, cuando: e.publicada_en, huella: e.huella_dhash, al_feed: e.al_feed_en ?? null });
  }
  const previas = todas.filter((p) => p.id !== a.excluir);
  const t = a.momento.getTime();
  const avisos: string[] = [];
  const avisos_en: string[] = [];

  // Los 4 días y la huella son de vídeo: un carrusel (version null) no los mira (regla 56).
  const version = a.version;
  for (const p of version ? previas : []) {
    const d = new Date(p.cuando).getTime();
    const mismo = p.version_id === version!.id || huellasParecidas(version!.huella_dhash, p.huella);
    if (mismo && Math.abs(t - d) < DIAS_ENTRE_REPETICIONES * 24 * 60 * MIN) {
      const hasta = new Date(Math.max(t, d) + DIAS_ENTRE_REPETICIONES * 24 * 60 * MIN);
      throw new ErrorApiLocal(
        "regla_4_dias",
        `Este vídeo ya se usó en @${a.cuenta.usuario} el ${fechaLarga(new Date(d))}. Debe pasar un mínimo de ${DIAS_ENTRE_REPETICIONES} días: puedes repetirlo desde el ${fechaLarga(hasta)}.`,
        409,
        { mensaje_en: `This video was already used on @${a.cuenta.usuario} on ${fechaLarga(new Date(d), "en")}. At least ${DIAS_ENTRE_REPETICIONES} days must pass: you can repeat it from ${fechaLarga(hasta, "en")}.` },
      );
    }
  }

  if (a.tipo === "trial") {
    const ventana = previas.filter((p) => p.tipo === "trial" && Math.abs(t - new Date(p.cuando).getTime()) < 24 * 60 * MIN);
    if (ventana.length >= MAXIMO_TRIAL_AL_DIA) {
      throw new ErrorApiLocal("regla_10_al_dia", `@${a.cuenta.usuario} ya tiene ${ventana.length} Trial Reels en 24 horas (el máximo es ${MAXIMO_TRIAL_AL_DIA}). Espera a que pase la ventana.`, 409, {
        mensaje_en: `@${a.cuenta.usuario} already has ${ventana.length} Trial Reels in 24 hours (the maximum is ${MAXIMO_TRIAL_AL_DIA}). Wait until the window has passed.`,
      });
    }
  }

  for (const p of previas) {
    const d = new Date(p.cuando).getTime();
    const hueco = Math.abs(t - d) / MIN;
    if (hueco < MINUTOS_MINIMOS) {
      const hasta = new Date(Math.max(t, d + MINUTOS_MINIMOS * MIN));
      throw new ErrorApiLocal(
        "regla_30_minutos",
        `La última subida a @${a.cuenta.usuario} fue hace menos de ${MINUTOS_MINIMOS} minutos. Espera hasta las ${fechaLarga(hasta)} (lo ideal son ${MINUTOS_MINIMOS} a ${MINUTOS_RECOMENDADOS} minutos entre subidas).`,
        409,
        { mensaje_en: `The last upload to @${a.cuenta.usuario} was less than ${MINUTOS_MINIMOS} minutes ago. Wait until ${fechaLarga(hasta, "en")} (ideally ${MINUTOS_MINIMOS} to ${MINUTOS_RECOMENDADOS} minutes between uploads).` },
      );
    }
    if (hueco < MINUTOS_RECOMENDADOS && !avisos.length) {
      avisos.push(`Hay otra subida a @${a.cuenta.usuario} hace menos de ${MINUTOS_RECOMENDADOS} minutos: lo recomendable es dejar de ${MINUTOS_MINIMOS} a ${MINUTOS_RECOMENDADOS} minutos entre subidas.`);
      avisos_en.push(`There is another upload to @${a.cuenta.usuario} less than ${MINUTOS_RECOMENDADOS} minutes away: it is best to leave ${MINUTOS_MINIMOS} to ${MINUTOS_RECOMENDADOS} minutes between uploads.`);
    }
  }
  if (a.tipo === "trial" && a.version) {
    // V2-FR-027: la proporción de los últimos 30 días, contando el que se va a publicar. Solo avisa.
    const desde = t - DIAS_PUBLICACIONES_EQUIPO * 24 * 60 * MIN;
    const f = avisoFeed([...previas.filter((p) => new Date(p.cuando).getTime() >= desde).map((p) => ({ tipo: p.al_feed ? "feed" : p.tipo })), { tipo: "trial" }]);
    if (f.aviso) {
      avisos.push(`@${a.cuenta.usuario} tendrá ${f.trials} Trial Reels por ${f.feed} reel${f.feed === 1 ? "" : "es"} de feed en 30 días (lo sano es no pasar de ${TRIALS_POR_FEED} por cada uno). Pasa algún ganador al feed.`);
      avisos_en.push(`@${a.cuenta.usuario} will have ${f.trials} Trial Reels for ${f.feed} feed reel${f.feed === 1 ? "" : "s"} in 30 days (it is healthy not to go over ${TRIALS_POR_FEED} for each one). Move a winner to the feed.`);
    }
  }
  return { avisos, avisos_en };
}

/** Qué pasará al confirmar. `en` (regla 32): el mismo contenido en inglés, con los mismos datos (cuenta, fecha, texto y ubicación). */
// ── Límites de Instagram (spec: «MP4 o MOV de 3 s a 15 min, máximo 300 MB, 9:16»). Solo avisan: no bloquean la publicación. ──
export const LIMITE_INSTAGRAM_BYTES = 300 * 1024 * 1024;
export const LIMITE_INSTAGRAM_MIN_S = 3;
export const LIMITE_INSTAGRAM_MAX_S = 15 * 60;
const ejecutar = promisify(execFile);

/** Ancho, alto (ya girados si el vídeo lleva rotación) y duración con ffprobe; null si ffprobe no lo lee. */
async function medirVideo(archivo: string): Promise<{ ancho: number; alto: number; duracion: number | null } | null> {
  try {
    const { stdout } = await ejecutar(
      "ffprobe",
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:stream_tags=rotate:stream_side_data=rotation:format=duration", "-of", "json", archivo],
      { timeout: 30_000 },
    );
    const j = JSON.parse(stdout) as { streams?: { width?: number; height?: number; tags?: { rotate?: string }; side_data_list?: { rotation?: number }[] }[]; format?: { duration?: string } };
    const v = j.streams?.[0];
    if (!v?.width || !v?.height) return null;
    const giro = Math.abs(Number(v.tags?.rotate ?? v.side_data_list?.find((x) => x.rotation !== undefined)?.rotation ?? 0)) % 180;
    const d = Number.parseFloat(j.format?.duration ?? "");
    return { ancho: giro === 90 ? v.height : v.width, alto: giro === 90 ? v.width : v.height, duracion: Number.isFinite(d) && d > 0 ? d : null };
  } catch {
    return null;
  }
}

/**
 * Avisos de la vista previa si el vídeo se sale de los límites de Instagram: más de 300 MB, menos de 3 s, más de 15 min o no 9:16.
 * El tamaño se mira siempre; la duración y la forma, solo si ffprobe puede leer el vídeo (si no, no se inventa nada).
 * `avisos_en` (regla 36): los mismos, en el mismo orden y con los mismos datos, en inglés.
 */
export async function avisosLimitesInstagram(archivo: string): Promise<{ avisos: string[]; avisos_en: string[] }> {
  const avisos: string[] = [];
  const avisos_en: string[] = [];
  const bytes = fs.statSync(archivo).size;
  if (bytes > LIMITE_INSTAGRAM_BYTES) {
    const mb = Math.round(bytes / 1024 / 1024);
    avisos.push(`El vídeo pesa ${mb} MB y Instagram admite como máximo 300 MB: es probable que lo rechace. Vuelve a exportarlo más ligero antes de publicar.`);
    avisos_en.push(`The video is ${mb} MB and Instagram accepts at most 300 MB: it will probably reject it. Export it lighter before publishing.`);
  }
  const m = await medirVideo(archivo);
  if (m?.duracion != null && m.duracion < LIMITE_INSTAGRAM_MIN_S) {
    const s = m.duracion.toFixed(1);
    avisos.push(`El vídeo dura ${s.replace(".", ",")} s, menos de 3 segundos (el mínimo de Instagram): es probable que lo rechace. Usa un clip más largo.`);
    avisos_en.push(`The video lasts ${s} s, less than 3 seconds (Instagram's minimum): it will probably reject it. Use a longer clip.`);
  }
  if (m?.duracion != null && m.duracion > LIMITE_INSTAGRAM_MAX_S) {
    const min = Math.floor(m.duracion / 60);
    const seg = Math.round(m.duracion % 60);
    avisos.push(`El vídeo dura más de 15 minutos (${min} min ${seg} s), el máximo de Instagram: es probable que lo rechace. Recórtalo antes de publicar.`);
    avisos_en.push(`The video is longer than 15 minutes (${min} min ${seg} s), Instagram's maximum: it will probably reject it. Trim it before publishing.`);
  }
  if (m && Math.abs(m.ancho * 16 - m.alto * 9) > m.alto * 9 * 0.01) {
    avisos.push(`El vídeo mide ${m.ancho}×${m.alto} y no es vertical 9:16 (por ejemplo, 1080×1920): Instagram lo recortará o le pondrá bandas. Usa una versión vertical.`);
    avisos_en.push(`The video is ${m.ancho}×${m.alto} and not vertical 9:16 (for example, 1080×1920): Instagram will crop it or add bars. Use a vertical version.`);
  }
  return { avisos, avisos_en };
}

export function describirPublicacion(p: Preparada, idioma: "es" | "en" = "es"): string {
  const fecha = p.pedido.programada_para ? fechaLarga(new Date(p.pedido.programada_para), idioma) : null;
  const n = p.rutas_imagenes.length;
  if (p.pedido.carrusel_id && idioma === "en") {
    const cuando = fecha ? `scheduled for ${fecha}` : "right now";
    const reintento = p.pedido.reintentar_id ? "Retry: before sending I will check in Zernio that it is not already published. " : "";
    return `${reintento}It will publish a carousel of ${n} images on @${p.usuario} ${cuando}, through Zernio. Text: “${p.pedido.texto || "(no text)"}”. The images carry the location they were given when the carousel was closed.`;
  }
  if (p.pedido.carrusel_id) {
    const cuando = fecha ? `programado para el ${fecha}` : "ahora mismo";
    const reintento = p.pedido.reintentar_id ? "Reintento: antes de enviar comprobaré en Zernio que no esté ya publicada. " : "";
    return `${reintento}Se publicará un carrusel de ${n} imágenes en @${p.usuario} ${cuando}, a través de Zernio. Texto: «${p.pedido.texto || "(sin texto)"}». Las imágenes llevan la ubicación que se les puso al cerrar el carrusel.`;
  }
  if (idioma === "en") {
    const que = p.pedido.tipo === "trial" ? "a Trial Reel (only non-followers will see it; you will graduate it by hand)" : "a regular Reel";
    const cuando = fecha ? `scheduled for ${fecha}` : "right now";
    const reintento = p.pedido.reintentar_id ? "Retry: before sending I will check in Zernio that it is not already published. " : "";
    const donde = p.ubicacion ? `Location: ${p.ubicacion.ciudad}, ${p.ubicacion.pais}.` : "No location set: the video will go without a location.";
    return `${reintento}It will publish ${que} on @${p.usuario} ${cuando}, through Zernio. Text: “${p.pedido.texto || "(no text)"}”. ${donde}`;
  }
  const que = p.pedido.tipo === "trial" ? "un Trial Reel (solo lo verán quienes no te siguen; lo graduarás tú a mano)" : "un Reel normal";
  const cuando = fecha ? `programado para el ${fecha}` : "ahora mismo";
  const reintento = p.pedido.reintentar_id ? "Reintento: antes de enviar comprobaré en Zernio que no esté ya publicada. " : "";
  const donde = p.ubicacion ? `Ubicación: ${p.ubicacion.ciudad}, ${p.ubicacion.pais}.` : "Sin ubicación configurada: el vídeo irá sin ubicación.";
  return `${reintento}Se publicará ${que} en @${p.usuario} ${cuando}, a través de Zernio. Texto: «${p.pedido.texto || "(sin texto)"}». ${donde}`;
}

export interface PublicacionHecha {
  id: string;
  estado: "pendiente" | "publicada";
  tipo: "trial" | "normal";
  version_id: string | null;
  /** C7: el carrusel publicado (entonces version_id es null). */
  carrusel_id: string | null;
  cuenta_social_id: string;
  zernio_post_id: string | null;
  url: string | null;
  publicada_en: string | null;
  /** Regla 37: lo que la persona debe saber del resultado (p. ej. un 409 de duplicado sin id), en español y en inglés. */
  avisos: string[];
  avisos_en: string[];
}

/**
 * Crea (o reintenta) la publicación, sube el vídeo y la manda a Zernio. Nunca se reintenta sola.
 * - Zernio dice que falló, o falla algo antes de enviar → «fallida».
 * - Se envió y no sabemos si llegó (sin respuesta, corte de red, 5xx) → sigue «pendiente» con su error: cuenta para las
 *   reglas (no se duplica) y se puede reintentar a mano, comprobando antes en Zernio que no esté ya.
 * - Sin red antes de subir nada → 503 `sin_conexion` (regla 22) sin dejar una publicación nueva.
 */
export async function publicar(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  p: Preparada,
  opciones: { fetch?: Fetch; simular?: boolean; seguir?: (id: string) => void; tokenCentral?: string | null } = {},
): Promise<PublicacionHecha> {
  // V2-FR-026: justo antes de escribir, lo que el central sabe de esa cuenta (también desde un encargo).
  const equipo = await publicacionesDelEquipo(db, p.pedido.cuenta_social_id, { tokenCentral: opciones.tokenCentral });
  const hecha = await publicarEnZernio(db, ids, p, { ...opciones, externas: equipo.externas });
  // Mejoras 19-dic: Publicar propone la próxima vez el tipo que se usó (un carrusel va siempre como normal: no cuenta).
  if (!p.pedido.carrusel_id) db.prepare("UPDATE cuenta_social SET ultimo_tipo = ? WHERE id = ?").run(p.pedido.tipo, p.pedido.cuenta_social_id);
  hecha.avisos.push(...equipo.avisos);
  hecha.avisos_en.push(...equipo.avisos_en);
  // v2 (B4): en modo central, la publicación (y su evento «subido») van a la bandeja del central. En modo local, nada.
  // T4 (V2-FR-026): una programada también sube (sin evento), para que las reglas de los otros equipos la vean.
  if (hecha.estado === "publicada") alQuedarPublicada(db, hecha.id);
  else alQuedarProgramada(db, hecha.id);
  return hecha;
}

async function publicarEnZernio(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  p: Preparada,
  opciones: { fetch?: Fetch; simular?: boolean; seguir?: (id: string) => void; externas: PublicacionDeCuenta[] },
): Promise<PublicacionHecha> {
  const simular = opciones.simular ?? simulando();
  // R3-11 (hallazgo 2): si Zernio la deja en curso, se consulta a los pocos segundos (en segundo plano, nunca lanza).
  const seguir = opciones.seguir ?? ((pid: string) => void seguirPublicacion(db, ids, pid, { fetch: opciones.fetch, simular }).catch(() => {}));
  exigirClaveZernio(db, ids.marca_id, simular);
  const reintento = p.pedido.reintentar_id;
  const id = reintento ?? nuevoId();
  // T4: cómo estaba antes del reintento (si estaba en el central como programada, al fallar sube como fallida).
  const antes = reintento ? (db.prepare("SELECT estado, publicada_en FROM publicacion WHERE id = ?").get(id) as { estado: string; publicada_en: string | null } | undefined) : undefined;
  if (enVuelo.has(id)) throw new ErrorApiLocal("en_envio", "Esa publicación se está enviando ahora mismo.", 409, { mensaje_en: EN_ENVIO_EN });
  enVuelo.add(id);
  let archivo = p.ruta_absoluta;
  // Mejoras 19-dic: una ubicación con solo ciudad y país es válida; sin coordenadas no hay GPS que escribir.
  const conGps = p.ubicacion?.latitud != null && p.ubicacion?.longitud != null;
  try {
    if (conGps) archivo = await copiaConUbicacion(db, ids, id, p);
    const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch: opciones.fetch });

    /** El post ya estaba en Zernio (reintento o 409): programado y aún sin salir → pendiente con su hora e id; si no, publicada. */
    const guardarHallada = (hallada: PostZernio): PublicacionHecha => {
      const programada = !!p.pedido.programada_para && hallada.status !== "published";
      const estado = programada ? "pendiente" : "publicada";
      const cuando = programada ? p.pedido.programada_para : (horaPublicacion(hallada) ?? ahoraIso());
      const url = hallada.platforms?.find((x) => x.platformPostUrl)?.platformPostUrl ?? null;
      db.prepare("UPDATE publicacion SET estado = ?, zernio_post_id = ?, publicada_en = ?, url = COALESCE(?, url), error_id = NULL, actualizado_en = ? WHERE id = ?").run(estado, hallada._id, cuando, url, ahoraIso(), id);
      return { id, estado, tipo: p.pedido.tipo, version_id: p.pedido.version_id, carrusel_id: p.pedido.carrusel_id, cuenta_social_id: p.pedido.cuenta_social_id, zernio_post_id: hallada._id, url, publicada_en: cuando, avisos: [], avisos_en: [] };
    };

    if (reintento) {
      // FR-028b: antes de volver a enviar, comprobar que Zernio no la tiene ya. Si no se puede comprobar, NO se reenvía.
      let hallada;
      try {
        // Lo que se mandó la otra vez (publicacion.texto); en las de antes de la 0011, el texto de ahora.
        const enviado = (db.prepare("SELECT texto FROM publicacion WHERE id = ?").get(id) as { texto: string | null }).texto;
        hallada = await zernio.buscarDuplicado({ cuentaId: p.zernio_cuenta_id, texto: enviado ?? p.pedido.texto, desde: creadoEn(db, id), descartar: deOtraPublicacion(db, id) });
      } catch (e) {
        if (e instanceof ErrorIntegracion && e.codigo === "sin_conexion") {
          // Regla 22: sin red → 503 sin_conexion, a Logs, y la publicación queda como estaba (no se ha enviado nada).
          registrarError(db, { ...ids, sitio: "publicar.zernio", texto: `${e.codigo}: ${e.message}` });
          throw new ErrorApiLocal("sin_conexion", e.message, 503);
        }
        throw new ErrorApiLocal("no_se_pudo_comprobar", `No pude comprobar en Zernio si ya estaba publicada${e instanceof ErrorIntegracion ? ` (${e.message})` : ""}. No la reenvío para no duplicarla: inténtalo en unos minutos.`, 502, {
          mensaje_en: "I could not check in Zernio whether it was already published. I won't resend it so it is not duplicated: try again in a few minutes.",
        });
      }
      if (hallada) return guardarHallada(hallada);
      volverAComprobarReglas(db, p, opciones.externas);
      // actualizado_en = el último envío: desde ahí cuentan los plazos de resolverDudosas.
      db.prepare("UPDATE publicacion SET estado = 'pendiente', error_id = NULL, publicada_en = ?, texto = ?, actualizado_en = ? WHERE id = ?").run(p.pedido.programada_para, p.pedido.texto, ahoraIso(), id);
    } else {
      volverAComprobarReglas(db, p, opciones.externas);
      const ahora = ahoraIso();
      db.prepare(
        `INSERT INTO publicacion (id, marca_id, persona_id, version_id, carrusel_id, cuenta_social_id, tipo, estado, publicada_en, texto, creado_en, actualizado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?, ?, ?)`,
      ).run(id, ids.marca_id, ids.persona_id, p.pedido.version_id, p.pedido.carrusel_id, p.pedido.cuenta_social_id, p.pedido.tipo, p.pedido.programada_para, p.pedido.texto, ahora, ahora);
    }

    const anotarError = (detalle: string): string => {
      const e = registrarError(db, { ...ids, sitio: "publicar.zernio", texto: detalle });
      db.prepare("UPDATE publicacion SET error_id = ?, actualizado_en = ? WHERE id = ?").run(e.id, ahoraIso(), id);
      return e.id;
    };
    /** A2: `accion` (y su `mensaje_en`) cuando Zernio dio un código conocido: la pantalla ofrece qué hacer. */
    const fallar = (mensaje: string, detalle: string, conocido?: { accion: string; mensaje_en?: string }): never => {
      anotarError(detalle || mensaje);
      db.prepare("UPDATE publicacion SET estado = 'fallida', publicada_en = NULL, actualizado_en = ? WHERE id = ?").run(ahoraIso(), id);
      alQuedarFallida(db, id, antes);
      throw new ErrorApiLocal("publicacion_fallida", `${mensaje} La publicación quedó como fallida: no se reintenta sola; puedes reintentarla tú.`, 502, {
        mensaje_en: `${conocido?.mensaje_en ? `${conocido.mensaje_en} ` : "Zernio could not publish it. "}The post was marked as failed: it is not retried automatically; you can retry it yourself. The details are in Logs → Errors.`,
        accion: conocido?.accion,
      });
    };

    /**
     * Regla 37 (N6): Zernio dice 409 (ese contenido ya está en la cuenta): se busca su post para guardar el id.
     * Si no aparece (o no se puede mirar), queda «pendiente» sin id y con su error anotado: dudosa, reintentable a mano
     * (el reintento vuelve a buscar antes de enviar) y lib/cola.ts no la toma por una publicación interrumpida.
     */
    const resolverDuplicado = async (): Promise<PublicacionHecha> => {
      let hallada: Awaited<ReturnType<typeof zernio.buscarDuplicado>> = null;
      let fallo = "";
      try {
        hallada = await zernio.buscarDuplicado({ cuentaId: p.zernio_cuenta_id, texto: p.pedido.texto, desde: creadoEn(db, id), descartar: deOtraPublicacion(db, id) });
      } catch (e) {
        fallo = e instanceof Error ? e.message : String(e);
      }
      if (hallada) return guardarHallada(hallada);
      const base = { id, tipo: p.pedido.tipo, version_id: p.pedido.version_id, carrusel_id: p.pedido.carrusel_id, cuenta_social_id: p.pedido.cuenta_social_id };
      anotarError(`duplicado (409): Zernio dice que ya tenía este contenido en @${p.usuario}, pero no encontré su publicación${fallo ? ` (${fallo})` : ""}.`);
      db.prepare("UPDATE publicacion SET estado = 'pendiente', zernio_post_id = NULL, actualizado_en = ? WHERE id = ?").run(ahoraIso(), id);
      return {
        ...base,
        estado: "pendiente",
        zernio_post_id: null,
        url: null,
        publicada_en: p.pedido.programada_para,
        avisos: [`Zernio dice que ya tenía este mismo contenido en @${p.usuario} (409), pero no encontré esa publicación en su lista. Queda pendiente: míralo en Zernio y, si no está, reintenta desde aquí (la app lo comprobará antes para no duplicarla).`],
        avisos_en: [`Zernio says it already had this same content on @${p.usuario} (409), but I could not find that post in its list. It stays pending: check it in Zernio and, if it is not there, retry from here (the app will check first so it is not duplicated).`],
      };
    };

    let fase: "subida" | "envio" = "subida";
    const sinValidar = { avisos: [] as string[], avisos_en: [] as string[] }; // A2: si la validación previa no se pudo hacer
    try {
      // C7: un carrusel sube cada JPG en orden (presign + PUT, image/jpeg) y manda las imágenes en ese orden.
      const medios: { videoUrl?: string; imagenes?: string[] } = {};
      if (p.pedido.carrusel_id) {
        medios.imagenes = [];
        for (const [i, ruta] of p.rutas_imagenes.entries()) {
          medios.imagenes.push(await zernio.subirImagen({ nombre: `${id}-${i + 1}.jpg`, tipo: "image/jpeg", datos: fs.readFileSync(ruta) }));
        }
      } else {
        medios.videoUrl = await zernio.subirVideo({ nombre: `${id}.mp4`, tipo: "video/mp4", datos: fs.readFileSync(archivo) });
      }
      const pedido = {
        cuentaId: p.zernio_cuenta_id,
        texto: p.pedido.texto,
        ...medios,
        trial: p.pedido.tipo === "trial" ? ("MANUAL" as const) : null,
        plataforma: p.red,
        titulo: p.titulo ?? undefined,
        claveIdempotencia: id, // el mismo id en cada reintento: Zernio no la duplica
        programadaPara: p.pedido.programada_para ?? undefined,
      };
      // A2 «Antes de publicar»: prueba en seco en Zernio con el vídeo ya subido (validate/post necesita su URL). Solo bloquea
      // si dice que no vale (200 valid:false), que es un duplicado (409) o que la cuenta está desconectada. Con cualquier otro
      // fallo (red, clave, pago, permiso o ritmo del PROPIO endpoint de validación, sin verificar que sea gratis y del plan:
      // auditoría 21-dic) no bloquea: se avisa y se publica; si POST /v1/posts falla de verdad, da su propio error.
      try {
        const problemas = await zernio.validarPublicacion(pedido);
        if (problemas.length) {
          return fallar(`Zernio revisó la publicación antes de enviarla y no la acepta: ${problemas.map((x) => x.es).join("; ")}.`, `validacion: ${problemas.map((x) => x.es).join("; ")}`, {
            accion: "cambiar_contenido",
            mensaje_en: `Zernio checked the post before sending it and does not accept it: ${problemas.map((x) => x.en).join("; ")}.`,
          });
        }
      } catch (e) {
        if (e instanceof ErrorApiLocal || (e instanceof ErrorIntegracion && (e.codigo === "duplicado" || e.codigo === "cuenta_desconectada"))) throw e;
        registrarError(db, { ...ids, sitio: "publicar.zernio.validar", texto: e instanceof ErrorIntegracion ? `${e.codigo}${e.status ? ` (${e.status})` : ""}: ${e.detalle ?? e.message}` : String(e) });
        sinValidar.avisos.push("No pude revisar la publicación en Zernio antes de enviarla (sin conexión o la revisión dio un error): se ha enviado igual.");
        sinValidar.avisos_en.push("I could not check the post in Zernio before sending it (no connection or the check returned an error): it was sent anyway.");
      }
      fase = "envio";
      const r = await zernio.crearPublicacion(pedido);
      if (r.estado === "fallida") return fallar("Zernio no pudo publicar.", r.errores.join("; "));
      if (r.duplicado) return await resolverDuplicado();
      const publicada = r.estado === "publicada";
      const cuando = publicada ? (r.publicadaEn ?? ahoraIso()) : p.pedido.programada_para;
      db.prepare("UPDATE publicacion SET estado = ?, zernio_post_id = ?, publicada_en = ?, url = COALESCE(?, url), error_id = NULL, actualizado_en = ? WHERE id = ?").run(r.estado, r.postId, cuando, r.url, ahoraIso(), id);
      if (r.estado === "pendiente" && r.postId && !p.pedido.programada_para) seguir(id);
      return { id, estado: r.estado, tipo: p.pedido.tipo, version_id: p.pedido.version_id, carrusel_id: p.pedido.carrusel_id, cuenta_social_id: p.pedido.cuenta_social_id, zernio_post_id: r.postId, url: r.url, publicada_en: cuando, ...sinValidar };
    } catch (e) {
      if (e instanceof ErrorApiLocal) throw e;
      if (e instanceof ErrorIntegracion) {
        const detalle = `${e.codigo}${e.status ? ` (${e.status})` : ""}: ${e.detalle ?? e.message}`;
        if (fase === "subida" && e.codigo === "sin_conexion") {
          // Regla 22 (N6): sin red antes de subir nada → 503 sin_conexion con el error en Logs. No queda una «fallida» nueva:
          // la fila recién creada se quita (no llegó nada a Zernio); un reintento sigue siendo la fallida que ya era.
          if (reintento) {
            anotarError(detalle);
            db.prepare("UPDATE publicacion SET estado = 'fallida', publicada_en = NULL, actualizado_en = ? WHERE id = ?").run(ahoraIso(), id);
            alQuedarFallida(db, id, antes);
          } else {
            registrarError(db, { ...ids, sitio: "publicar.zernio", texto: detalle });
            db.prepare("DELETE FROM publicacion WHERE id = ?").run(id);
          }
          throw new ErrorApiLocal("sin_conexion", e.message, 503);
        }
        if (fase === "envio" && (e.status === null || e.status >= 500)) {
          anotarError(detalle);
          throw new ErrorApiLocal(
            "publicacion_incierta",
            `${e.message} No sé si Zernio llegó a recibirla: míralo en Zernio. Si no está, reintenta desde aquí (la app lo comprobará antes para no duplicarla).`,
            502,
            { mensaje_en: "I don't know whether Zernio received it: check in Zernio. If it is not there, retry from here (the app will check first so it is not duplicated)." },
          );
        }
        const accion = accionDeCodigoZernio(e.codigo);
        return fallar(e.message, detalle, accion ? { accion, mensaje_en: e.mensaje_en } : undefined);
      }
      return fallar("No se pudo publicar.", (e as Error)?.message || String(e));
    }
  } finally {
    enVuelo.delete(id);
    if (conGps) fs.rmSync(carpetaTrabajo(id), { recursive: true, force: true }); // carpeta temporal de la copia (lleva el id de la publicación, no el de un trabajo)
  }
}

/** Q2-2: una dudosa no se mira hasta pasados estos minutos (puede estar enviándose aún). */
export const MINUTOS_ANTES_DE_RESOLVER = 10;
/** Q2-2: pasadas estas horas sin aparecer en Zernio, la dudosa pasa a «fallida». */
export const HORAS_PARA_DAR_POR_FALLIDA = 24;
/** Q2-2: el error que queda en una dudosa que no aparece en Zernio en 24 h. En inglés: errorEnDePublicacion. */
export const ERROR_DUDOSA_NO_APARECE = "Esta publicación no aparece en Zernio 24 horas después de enviarla. Mira en Instagram si está: si no está, vuelve a publicarla; si está, no la publiques otra vez.";

/**
 * Q2-2: las «pendiente» sin id de Zernio (un 409 sin post hallado, o un envío sin respuesta) no se quedan así para siempre.
 * Lo llama el lector horario. Con más de 10 min desde el último envío, se busca el post en Zernio con la misma búsqueda
 * que el reintento (buscarDuplicado: solo GET, el texto enviado —publicacion.texto— y la cuenta; desde que se creó). Si
 * aparece (y su id no es ya de otra publicación), se guarda y la lectura normal (actualizarPendientes) la marca
 * publicada o fallida. Si no aparece y han pasado más de 24 h desde el último envío, pasa a «fallida» con
 * ERROR_DUDOSA_NO_APARECE (reintentable a mano). Las de antes de la 0011 (sin texto guardado) se buscan con la
 * descripción, pero NUNCA pasan solas a «fallida»: el texto enviado pudo ser otro.
 * El último envío es `actualizado_en`: lo ponen el envío nuevo, el reintento (justo antes de reenviar) y la anotación de
 * su error; cualquier otro cambio solo puede retrasar los plazos, nunca adelantarlos.
 * Si Zernio no responde, no se cambia nada: el fallo queda en Errores (registrarError agrupa el mismo texto y cuenta veces).
 * Nunca envía nada a Zernio.
 */
export async function resolverDudosas(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  opciones: { fetch?: Fetch; simular?: boolean; ahora?: Date } = {},
): Promise<{ halladas: string[]; fallidas: string[] }> {
  const simular = opciones.simular ?? simulando();
  const ahora = (opciones.ahora ?? new Date()).getTime();
  const halladas: string[] = [];
  const fallidas: string[] = [];
  const dudosas = (
    db
      .prepare(
        `SELECT p.id, p.creado_en, p.actualizado_en, p.texto, p.publicada_en, c.zernio_cuenta_id, v.descripcion
         FROM publicacion p JOIN cuenta_social c ON c.id = p.cuenta_social_id LEFT JOIN version v ON v.id = p.version_id
         WHERE p.marca_id = ? AND p.estado = 'pendiente' AND p.zernio_post_id IS NULL AND p.eliminado_en IS NULL
         ORDER BY p.creado_en, p.id`,
      )
      .all(ids.marca_id) as { id: string; creado_en: string; actualizado_en: string; texto: string | null; publicada_en: string | null; zernio_cuenta_id: string | null; descripcion: string | null }[]
  ).filter((d) => d.zernio_cuenta_id && !enVuelo.has(d.id) && ahora - Date.parse(d.actualizado_en) > MINUTOS_ANTES_DE_RESOLVER * MIN);
  if (!dudosas.length) return { halladas, fallidas };
  exigirClaveZernio(db, ids.marca_id, simular);
  const zernio = crearClienteZernio({ clave: () => leerSecreto(db, ids.marca_id, "zernio"), simular, fetch: opciones.fetch });
  let fallo: string | null = null;
  for (const d of dudosas) {
    let hallada: Awaited<ReturnType<typeof zernio.buscarDuplicado>>;
    try {
      // El mismo texto que busca el reintento: el enviado; en las de antes de la 0011, la descripción.
      hallada = await zernio.buscarDuplicado({ cuentaId: d.zernio_cuenta_id!, texto: d.texto ?? d.descripcion ?? "", desde: d.creado_en, descartar: deOtraPublicacion(db, d.id) });
    } catch (e) {
      fallo ??= e instanceof Error ? e.message : String(e);
      continue;
    }
    // Mientras se miraba, un reintento a mano ha podido empezar o terminar: solo se toca si sigue igual.
    if (enVuelo.has(d.id)) continue;
    const sigue = "id = ? AND estado = 'pendiente' AND zernio_post_id IS NULL AND eliminado_en IS NULL";
    if (hallada) {
      const r = db.prepare(`UPDATE publicacion SET zernio_post_id = ?, error_id = NULL, actualizado_en = ? WHERE ${sigue}`).run(hallada._id, ahoraIso(), d.id);
      if (r.changes) {
        halladas.push(d.id);
        alQuedarProgramada(db, d.id); // T4: si es una programada, el central ya sabe su id de Zernio
      }
    } else if (d.texto !== null && ahora - Date.parse(d.actualizado_en) > HORAS_PARA_DAR_POR_FALLIDA * 60 * MIN) {
      const e = registrarError(db, { ...ids, sitio: "publicar.zernio", texto: ERROR_DUDOSA_NO_APARECE });
      const r = db.prepare(`UPDATE publicacion SET estado = 'fallida', error_id = ?, publicada_en = NULL, actualizado_en = ? WHERE ${sigue}`).run(e.id, ahoraIso(), d.id);
      if (r.changes) {
        fallidas.push(d.id);
        alQuedarFallida(db, d.id, { estado: "pendiente", publicada_en: d.publicada_en });
      }
    }
  }
  if (fallo) registrarError(db, { ...ids, sitio: "publicar.resolver_dudosas", texto: `No pude comprobar en Zernio si las publicaciones dudosas llegaron: ${fallo}` });
  return { halladas, fallidas };
}

/** FR-028b: cuándo se creó la publicación; un post de Zernio anterior a eso no puede ser ella (H2). */
function creadoEn(db: Database.Database, id: string): string {
  return (db.prepare("SELECT creado_en FROM publicacion WHERE id = ?").get(id) as { creado_en: string }).creado_en;
}

/**
 * FR-031 otra vez, justo antes de escribir la fila (sin ningún `await` entre medias): desde prepararPublicacion ha podido
 * haber una espera (la copia con ubicación, o buscar el duplicado en Zernio en un reintento) y otra subida a la misma
 * cuenta ha podido colarse. Lanza el mismo 409 que la vista previa.
 */
function volverAComprobarReglas(db: Database.Database, p: Preparada, externas: PublicacionDeCuenta[]): void {
  comprobarReglas(db, {
    cuenta: { id: p.pedido.cuenta_social_id, usuario: p.usuario },
    version: p.pedido.version_id ? { id: p.pedido.version_id, huella_dhash: p.huella } : null,
    tipo: p.pedido.tipo,
    momento: p.pedido.programada_para ? new Date(p.pedido.programada_para) : new Date(),
    excluir: p.pedido.reintentar_id,
    externas,
  });
}

/**
 * Regla 20: copia del vídeo de la versión con la ubicación escrita (motor «limpiar» con `opciones.ubicacion`).
 * El archivo de la versión no se toca. Si falla: 500 `ubicacion_fallida`, a Logs, y no se envía nada.
 */
async function copiaConUbicacion(db: Database.Database, ids: { marca_id: string; persona_id: string }, id: string, p: Preparada): Promise<string> {
  const u = p.ubicacion!;
  try {
    const r = await ejecutarMotor({
      motor: "limpiar",
      trabajo_id: id,
      subcarpeta: "ubicacion",
      marca_id: ids.marca_id,
      entradas: { video: p.ruta_absoluta },
      opciones: { ubicacion: { latitud: u.latitud, longitud: u.longitud } },
      tiempoMaximoMs: 5 * 60_000,
    });
    return r.archivos[0].ruta_absoluta;
  } catch (e) {
    const detalle = e instanceof Error ? `${e.message}${"detalle" in e && e.detalle ? ` · ${String(e.detalle)}` : ""}` : String(e);
    registrarError(db, { ...ids, sitio: "publicar.ubicacion", texto: detalle });
    throw new ErrorApiLocal("ubicacion_fallida", "No pude escribir la ubicación en el vídeo, así que no se ha enviado nada. Revisa Logs → Errores.", 500, {
      mensaje_en: "I could not write the location into the video, so nothing was sent. Check Logs → Errors.",
    });
  }
}

export interface PublicacionLista {
  id: string;
  estado: string;
  tipo: string;
  version_id: string | null;
  /** C7: el carrusel publicado; null en un Reel. */
  carrusel_id: string | null;
  cuenta_social_id: string;
  zernio_post_id: string | null;
  publicada_en: string | null;
  /** Mejoras 19-dic: enlace del post (platformPostUrl de Zernio) y vistas de la última métrica leída; null si no hay. */
  url: string | null;
  vistas: number | null;
  /** Front fácil P: el gancho (primera frase) de la versión publicada, para pintarlo sobre el color si falla la foto; null si no hay. */
  gancho: string | null;
  /** R3-11: cuándo detectó Zernio que el Reel ya no está en Instagram (borrado); null si sigue. */
  retirada_en: string | null;
  creado_en: string;
  error: string | null;
  /** Regla 41: el error en inglés si lo generó la app; null si viene de Zernio (se enseña el original) o no hay error. */
  error_en: string | null;
  reintentable: boolean;
}

/** T8-5: tope por defecto de la lista (las pantallas enseñan lo reciente) y máximo que se puede pedir. */
export const LIMITE_PUBLICACIONES = 500;
export const LIMITE_PUBLICACIONES_MAX = 1000;

function filasPublicacion(db: Database.Database, marca_id: string, o: { limite: number; antes?: string; id?: string }): PublicacionLista[] {
  const filtros = [o.antes !== undefined ? "AND p.id < ?" : "", o.id !== undefined ? "AND p.id = ?" : ""].join(" ");
  const valores = [marca_id, ...(o.antes !== undefined ? [o.antes] : []), ...(o.id !== undefined ? [o.id] : []), o.limite];
  const filas = db
    .prepare(
      `SELECT p.id, p.estado, p.tipo, p.version_id, p.carrusel_id, p.cuenta_social_id, p.zernio_post_id, p.publicada_en, p.url, p.retirada_en, p.creado_en, p.error_id, e.texto AS error,
              (SELECT m.vistas FROM metrica m WHERE m.publicacion_id = p.id AND m.eliminado_en IS NULL ORDER BY m.leida_en DESC LIMIT 1) AS vistas,
              (SELECT v.gancho FROM version v WHERE v.id = p.version_id) AS gancho
         FROM publicacion p LEFT JOIN error_app e ON e.id = p.error_id
        WHERE p.marca_id = ? AND p.eliminado_en IS NULL ${filtros} ORDER BY p.id DESC LIMIT ?`,
    )
    .all(...valores) as (Omit<PublicacionLista, "reintentable" | "error_en"> & { error_id: string | null })[];
  return filas.map(({ error_id, ...f }) => {
    const zernio = traducirErrorZernio(f.error); // R3-11: el motivo de Zernio, traducido si lo conocemos
    return {
    ...f,
    error: zernio?.es ?? f.error ?? null,
    error_en: zernio?.en ?? errorEnDePublicacion(f.error ?? null),
    reintentable: reintentable({ ...f, error_id }) && !enVuelo.has(f.id) && !zernio?.definitivo,
    };
  });
}

/** Las publicaciones de la marca, la más reciente primero: como mucho `limite` (500) y, con `antes`, las anteriores a ese id. */
export function listarPublicaciones(db: Database.Database, marca_id: string, o: { limite?: number; antes?: string } = {}): PublicacionLista[] {
  return filasPublicacion(db, marca_id, { limite: o.limite ?? LIMITE_PUBLICACIONES, antes: o.antes });
}

/** Mejoras 19-dic: el último tipo publicado en cada cuenta de la marca (solo las que tienen), para proponerlo en Publicar. */
export function ultimosTipos(db: Database.Database, marca_id: string): Record<string, "trial" | "normal"> {
  const filas = db.prepare("SELECT id, ultimo_tipo FROM cuenta_social WHERE marca_id = ? AND ultimo_tipo IS NOT NULL AND eliminado_en IS NULL").all(marca_id) as { id: string; ultimo_tipo: "trial" | "normal" }[];
  return Object.fromEntries(filas.map((f) => [f.id, f.ultimo_tipo]));
}

/**
 * Regla 41: el error de una publicación en inglés, sin tocar la base. Se deriva del texto guardado en `error_app`, que
 * la app escribe siempre igual; solo se traducen los que genera la app. Los que vienen de Zernio (su motivo, sus códigos)
 * devuelven null y la interfaz enseña el original.
 */
export function errorEnDePublicacion(error: string | null): string | null {
  if (!error) return null;
  if (error === ERROR_CIERRE_PUBLICANDO) return "The app closed while a post was being sent: I don't know whether Zernio received it.";
  if (error === ERROR_DUDOSA_NO_APARECE) return "This post does not appear in Zernio 24 hours after sending it. Check Instagram: if it is not there, publish it again; if it is, do not publish it twice.";
  const dup = /^duplicado \(409\): Zernio dice que ya tenía este contenido en @(\S+), pero no encontré su publicación(?: \(([\s\S]*)\))?\.$/.exec(error);
  if (dup) return `duplicate (409): Zernio says it already had this content on @${dup[1]}, but I could not find its post${dup[2] ? ` (${dup[2]})` : ""}.`;
  return null;
}

/**
 * R3-11, hallazgo 4: Zernio no deja despublicar en Instagram. Tras borrar el Reel a mano en Instagram, la persona lo
 * marca aquí: se pone `retirada_en` (como cuando lo detecta Zernio, que tarda horas) y la lectura deja de pedir sus
 * métricas. Si ya constaba como borrada, se deja la hora que había. Devuelve null si no existe en esta marca.
 */
export function marcarBorrada(db: Database.Database, marca_id: string, id: string): PublicacionLista | null {
  const p = db.prepare("SELECT estado FROM publicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as { estado: string } | undefined;
  if (!p) return null;
  if (p.estado !== "publicada") {
    throw new ErrorApiLocal("no_publicada", "Solo se pueden marcar como borradas las publicaciones publicadas.", 409, {
      mensaje_en: "Only published posts can be marked as deleted.",
    });
  }
  const t = ahoraIso();
  db.prepare("UPDATE publicacion SET retirada_en = ?, actualizado_en = ? WHERE id = ? AND retirada_en IS NULL").run(t, t, id);
  return filasPublicacion(db, marca_id, { limite: 1, id })[0] ?? null;
}
