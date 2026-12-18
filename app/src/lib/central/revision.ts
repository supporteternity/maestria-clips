// F4a · Revisión (V2-FR-030, V2-FR-031) y brutos compartidos (V2-FR-029) en el central. Con el JWT de la persona:
// la RLS y las funciones del central (envio_revision, pedir_cambios, aprobar_envio, dar_check) deciden de verdad.
// La app solo enseña u oculta con puede() y comprueba lo que es suyo (que las versiones están en este equipo).
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "../api";
import { esCarpetaDeDrive, urlHttpValida } from "../brutos";
import { esArchivoDeDrive } from "../drive";
import { nuevoId } from "../ulid";
import { puede } from "../permisos";
import { crearClienteCentral } from "./cliente";
import { sha256DeDrive } from "./encargos";
import type { Rol } from "./tipos";

type ErrorCentral = { message?: string; code?: string } | null;

export interface CuentaVista {
  id: string;
  red: string;
  usuario: string;
  /** Compartida y de otro clipper: la publica la app de su dueño, que baja cada versión de su enlace de archivo. */
  compartida_de_otro?: boolean;
}

type FilaCuenta = { id: string; red: string; usuario: string; clipper_id?: string | null; compartida?: boolean | null };

/** Compartida y con dueño distinto de quien envía: como en aprobar_envio (20261221000100). */
function esCompartidaDeOtro(c: FilaCuenta, persona_id: string): boolean {
  return c.compartida === true && !!c.clipper_id && c.clipper_id !== persona_id;
}

export interface EnvioVisto {
  id: string;
  cliente_id: string;
  clipper: { id: string; nombre: string; en_prueba: boolean | null };
  cuenta: CuentaVista | null;
  version_ids: string[];
  enlace_drive: string;
  /** V2-FR-030: la carpeta de Drive del perfil del clipper, si la tiene y se puede leer (además del enlace del envío). */
  carpeta_perfil?: string | null;
  tipo: "trial" | "feed";
  estado: "pendiente" | "cambios" | "aprobado";
  comentario: string | null;
  creado_en: string;
}

export interface EstadoRevision {
  rol: Rol | null;
  en_prueba: boolean | null;
  puede_revisar: boolean;
  puede_publicar: boolean;
  /** Puede mandar a revisión (edita pero no publica directo). */
  puede_enviar: boolean;
  carpeta_drive: string | null;
  cuentas: CuentaVista[];
  cola: EnvioVisto[];
  mios: EnvioVisto[];
}

export interface BrutoCompartido {
  id: string;
  url: string;
  titulo: string | null;
  de: string;
  creado_en: string;
}

const MAX_VERSIONES = 20;
const MAX_COMENTARIO = 2000;
const MAX_TITULO = 200;

/** Traduce el error del central al de la app: permisos (42501), ya revisado (22023), no existe (P0002), o sin conexión. */
export function errorDeCentral(error: ErrorCentral): ErrorApiLocal {
  if (error?.code === "42501") return new ErrorApiLocal("sin_permiso", "No tienes permiso para hacer esto en este cliente.", 403, { mensaje_en: "You don't have permission to do this for this client." });
  if (error?.code === "22023") return new ErrorApiLocal("ya_revisado", "Este envío ya está revisado.", 409, { mensaje_en: "This submission has already been reviewed." });
  if (error?.code === "P0002") return new ErrorApiLocal("no_encontrado", "No existe ese envío o esa persona en este cliente.", 404, { mensaje_en: "That submission or person doesn't exist for this client." });
  return new ErrorApiLocal("sin_conexion", `No puedo hablar con el servidor central${error?.message ? ` (${error.message})` : ""}.`, 503, { mensaje_en: "I can't reach the central server." });
}

/** Revisión y brutos compartidos trabajan sobre el cliente elegido: sin él, 409 como conSesion. */
export function exigirCliente(cliente_activo: string | null): string {
  if (!cliente_activo) throw new ErrorApiLocal("sin_cliente", "Elige primero un cliente.", 409, { mensaje_en: "Choose a client first." });
  return cliente_activo;
}

function sinPermiso(): ErrorApiLocal {
  return errorDeCentral({ code: "42501" });
}

type FilaEnvio = Omit<EnvioVisto, "clipper" | "cuenta" | "carpeta_perfil"> & { clipper_id: string; cuenta_social_id: string };

async function verEnvios(token: string, cliente_id: string, filas: FilaEnvio[]): Promise<EnvioVisto[]> {
  if (!filas.length) return [];
  const c = crearClienteCentral(token);
  const personas = [...new Set(filas.map((f) => f.clipper_id))];
  const cuentas = [...new Set(filas.map((f) => f.cuenta_social_id))];
  const [p, m, k] = await Promise.all([
    c.from("persona").select("id, nombre, email, carpeta_drive").in("id", personas),
    c.from("membresia").select("persona_id, cliente_id, en_prueba").in("persona_id", personas).eq("cliente_id", cliente_id),
    c.from("cuenta_social").select("id, red, usuario").in("id", cuentas),
  ]);
  for (const r of [p, m, k]) if (r.error) throw errorDeCentral(r.error);
  const filasPersona = (p.data ?? []) as { id: string; nombre: string | null; email: string | null; carpeta_drive?: string | null }[];
  const nombres = new Map(filasPersona.map((x) => [x.id, x.nombre?.trim() || x.email || x.id]));
  const carpetas = new Map(filasPersona.map((x) => [x.id, urlHttpValida(x.carpeta_drive)]));
  const pruebas = new Map(((m.data ?? []) as { persona_id: string; en_prueba: boolean }[]).map((x) => [x.persona_id, x.en_prueba]));
  const ctas = new Map(((k.data ?? []) as CuentaVista[]).map((x) => [x.id, { id: x.id, red: x.red, usuario: x.usuario }]));
  return filas
    .map((f) => ({
      id: f.id,
      cliente_id: f.cliente_id,
      clipper: { id: f.clipper_id, nombre: nombres.get(f.clipper_id) ?? f.clipper_id, en_prueba: pruebas.get(f.clipper_id) ?? null },
      cuenta: ctas.get(f.cuenta_social_id) ?? null,
      version_ids: f.version_ids,
      enlace_drive: f.enlace_drive,
      carpeta_perfil: carpetas.get(f.clipper_id) ?? null,
      tipo: f.tipo,
      estado: f.estado,
      comentario: f.comentario ?? null,
      creado_en: f.creado_en,
    }))
    .sort((a, b) => b.creado_en.localeCompare(a.creado_en) || b.id.localeCompare(a.id));
}

/** Lo que pinta la pantalla Revisión (y el botón «Enviar a revisión»): permisos, cola del director y mis envíos. */
export async function estadoRevision(token: string, persona_id: string, cliente_id: string, rol: Rol | null): Promise<EstadoRevision> {
  const c = crearClienteCentral(token);
  const [yo, mem, ctas] = await Promise.all([
    c.from("persona").select("carpeta_drive").eq("id", persona_id).maybeSingle(),
    c.from("membresia").select("en_prueba").eq("persona_id", persona_id).eq("cliente_id", cliente_id).is("eliminado_en", null).maybeSingle(),
    c.from("cuenta_social").select("id, red, usuario, clipper_id, compartida").eq("cliente_id", cliente_id).is("eliminado_en", null),
  ]);
  for (const r of [yo, mem, ctas]) if (r.error) throw errorDeCentral(r.error);
  const en_prueba = (mem.data as { en_prueba?: boolean } | null)?.en_prueba ?? null;
  const puede_revisar = puede(rol, "revisar");
  const puede_publicar = puede(rol, "publicar", { enPrueba: en_prueba ?? undefined });
  const columnas = "id, cliente_id, clipper_id, cuenta_social_id, version_ids, enlace_drive, tipo, estado, comentario, creado_en";
  const [cola, mios] = await Promise.all([
    puede_revisar ? c.from("envio_revision").select(columnas).eq("cliente_id", cliente_id).eq("estado", "pendiente").is("eliminado_en", null) : Promise.resolve({ data: [], error: null }),
    c.from("envio_revision").select(columnas).eq("cliente_id", cliente_id).eq("clipper_id", persona_id).is("eliminado_en", null),
  ]);
  for (const r of [cola, mios]) if (r.error) throw errorDeCentral(r.error);
  return {
    rol,
    en_prueba,
    puede_revisar,
    puede_publicar,
    puede_enviar: puede(rol, "editar") && !puede_publicar,
    carpeta_drive: (yo.data as { carpeta_drive?: string | null } | null)?.carpeta_drive ?? null,
    cuentas: ((ctas.data ?? []) as FilaCuenta[]).map((x) => ({ id: x.id, red: x.red, usuario: x.usuario, compartida_de_otro: esCompartidaDeOtro(x, persona_id) })),
    cola: (await verEnvios(token, cliente_id, (cola.data ?? []) as FilaEnvio[])).reverse(), // la cola, del más antiguo al más nuevo
    mios: await verEnvios(token, cliente_id, (mios.data ?? []) as FilaEnvio[]),
  };
}

function invalido(campo: string, mensaje: string, mensaje_en: string, codigo = "datos_invalidos"): ErrorApiLocal {
  return new ErrorApiLocal(codigo, mensaje, 400, { mensaje_en, campo });
}

/**
 * Enlaces de archivo por versión (`enlaces_version`, { version_id: url }) para una cuenta compartida de otro clipper:
 * uno por cada versión del envío, http(s), que no sea una carpeta de Drive y sin repetir (cada versión, su archivo).
 */
function enlacesPorVersion(valor: unknown, ids: string[]): Record<string, string> {
  const campo = "enlaces_version";
  if (valor !== undefined && valor !== null && (typeof valor !== "object" || Array.isArray(valor))) {
    throw invalido(campo, "Los enlaces por versión no son válidos.", "The per-version links aren't valid.");
  }
  const dados = (valor ?? {}) as Record<string, unknown>;
  if (Object.keys(dados).some((k) => !ids.includes(k))) {
    throw invalido(campo, "Hay un enlace de una versión que no va en este envío.", "There's a link for a version that isn't in this submission.");
  }
  const enlaces: Record<string, string> = {};
  for (const id of ids) {
    const bruto = dados[id];
    if (bruto === undefined || bruto === null || (typeof bruto === "string" && !bruto.trim())) {
      throw invalido(campo, "Esta cuenta es de otro clipper: pon el enlace del archivo de Drive de cada versión (Compartir → Copiar enlace del vídeo).", "This account belongs to another clipper: add the Drive file link of each version (Share → Copy link of the video).", "falta_enlace_version");
    }
    const url = urlHttpValida(bruto);
    if (!url) throw invalido(campo, "Algún enlace de versión no es válido: tiene que empezar por https://.", "A version link isn't valid: it must start with https://.");
    if (esCarpetaDeDrive(url)) throw invalido(campo, "Ese enlace es de una carpeta de Drive: hace falta el enlace del archivo de cada versión.", "That's a Drive folder link: each version needs its own file link.");
    // S1-1: la app del dueño de la cuenta solo baja de un archivo de Drive (nunca otra web ni yt-dlp).
    if (!esArchivoDeDrive(url)) {
      throw invalido(campo, "Cada enlace tiene que ser el de un archivo de Google Drive (https://drive.google.com/file/d/…): Compartir → Copiar enlace del vídeo.", "Each link must be a Google Drive file link (https://drive.google.com/file/d/…): Share → Copy link of the video.", "drive_no_archivo");
    }
    enlaces[id] = url;
  }
  if (new Set(Object.values(enlaces)).size !== ids.length) {
    throw invalido(campo, "Dos versiones llevan el mismo enlace: cada versión necesita el de su propio archivo.", "Two versions have the same link: each version needs its own file link.");
  }
  return enlaces;
}

/**
 * «Enviar a revisión»: las versiones tienen que estar en este equipo; el enlace de Drive, el del envío o el del perfil.
 * Con una cuenta compartida de otro clipper, además el enlace del archivo de cada versión (`enlaces_version`); con
 * cualquier otra cuenta no se piden ni se guardan.
 */
export async function enviarARevision(
  db: Database.Database,
  token: string,
  ctx: { persona_id: string; cliente_id: string; rol: Rol | null },
  cuerpo: Record<string, unknown>,
): Promise<{ id: string }> {
  if (!puede(ctx.rol, "editar")) throw sinPermiso();
  const cuenta = typeof cuerpo.cuenta_social_id === "string" ? cuerpo.cuenta_social_id.trim() : "";
  if (!cuenta) throw invalido("cuenta_social_id", "Elige la cuenta donde se publicará.", "Choose the account to publish to.");
  const ids = Array.isArray(cuerpo.version_ids) ? [...new Set(cuerpo.version_ids.filter((v): v is string => typeof v === "string" && v.trim() !== ""))] : [];
  if (!ids.length || ids.length > MAX_VERSIONES) throw invalido("version_ids", `Elige de 1 a ${MAX_VERSIONES} versiones.`, `Choose 1 to ${MAX_VERSIONES} versions.`);
  const esta = db.prepare("SELECT 1 FROM version WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL");
  const faltan = ids.filter((v) => !esta.get(v, ctx.cliente_id));
  if (faltan.length) throw invalido("version_ids", "Alguna versión no está en este equipo.", "Some versions aren't on this computer.");
  const tipo = cuerpo.tipo === undefined ? "trial" : cuerpo.tipo;
  if (tipo !== "trial" && tipo !== "feed") throw invalido("tipo", "El modo debe ser Trial Reel o Reel normal.", "The mode must be Trial Reel or normal Reel.");
  const c = crearClienteCentral(token);
  const k = await c.from("cuenta_social").select("id, red, usuario, clipper_id, compartida").eq("id", cuenta).maybeSingle();
  if (k.error) throw errorDeCentral(k.error);
  const fila = k.data as FilaCuenta | null;
  const enlaces_version = fila && esCompartidaDeOtro(fila, ctx.persona_id) ? enlacesPorVersion(cuerpo.enlaces_version, ids) : null;
  let enlace: string | null;
  if (cuerpo.enlace_drive !== undefined && cuerpo.enlace_drive !== null && cuerpo.enlace_drive !== "") {
    enlace = urlHttpValida(cuerpo.enlace_drive);
    if (!enlace) throw invalido("enlace_drive", "El enlace de Drive no es válido: tiene que empezar por https://.", "The Drive link isn't valid: it must start with https://.");
  } else {
    const yo = await c.from("persona").select("carpeta_drive").eq("id", ctx.persona_id).maybeSingle();
    if (yo.error) throw errorDeCentral(yo.error);
    enlace = urlHttpValida((yo.data as { carpeta_drive?: unknown } | null)?.carpeta_drive);
    if (!enlace) {
      throw invalido("enlace_drive", "Pon el enlace de tu carpeta de Drive (en Ajustes → Mi perfil o en este envío) para que el director vea los vídeos.", "Add your Drive folder link (Settings → My profile, or in this submission) so the director can watch the videos.", "falta_drive");
    }
  }
  // S1-1: con cuenta compartida, la huella de cada versión: la app del dueño compara con ella lo que baja de Drive.
  // Auditoría 18-dic: obligatoria (el central también lo exige). Sin huella (menos de 8 s), a la cuenta propia.
  let huellas_version: Record<string, string> | null = null;
  if (enlaces_version) {
    const h = db.prepare("SELECT huella_dhash FROM version WHERE id = ? AND marca_id = ?");
    huellas_version = {};
    for (const v of ids) {
      const huella = (h.get(v, ctx.cliente_id) as { huella_dhash: string | null } | undefined)?.huella_dhash;
      if (!huella) {
        throw invalido("version_ids", "Una versión no tiene huella (dura menos de 8 s): no puede ir a la cuenta compartida de otro clipper. Publícala en tu cuenta.", "A version has no fingerprint (it's under 8 s): it can't go to another clipper's shared account. Publish it on your own account.", "sin_huella");
      }
      huellas_version[v] = huella;
    }
  }
  const id = nuevoId();
  const envio = { id, cliente_id: ctx.cliente_id, clipper_id: ctx.persona_id, cuenta_social_id: cuenta, version_ids: ids, enlace_drive: enlace, ...(enlaces_version ? { enlaces_version } : {}), tipo, estado: "pendiente", creado_en: new Date().toISOString() };
  const r = await c.from("envio_revision").insert((huellas_version ? { ...envio, huellas_version } : envio) as typeof envio); // huellas_version: columna nueva del central (carril A), aún fuera de tipos-db
  if (r.error) throw errorDeCentral(r.error);
  return { id };
}

export type AccionRevision = "cambios" | "aprobar" | "check";

/** Pedir cambios, aprobar y publicar (encargos al clipper) o dar el check al clipper del envío. */
export async function revisarEnvio(token: string, envio: string, accion: unknown, comentario: unknown): Promise<{ encargos?: number }> {
  const c = crearClienteCentral(token);
  if (accion === "cambios") {
    const texto = typeof comentario === "string" ? comentario.trim().slice(0, MAX_COMENTARIO) : "";
    const r = await c.rpc("pedir_cambios", { envio, comentario: texto || null });
    if (r.error) throw errorDeCentral(r.error);
    return {};
  }
  if (accion === "aprobar") {
    const huellas = await huellasAlAprobar(c, envio);
    const r = await c.rpc("aprobar_envio", huellas ? { envio, huellas } : { envio });
    // 23514: la cuenta pasó a compartida de otro clipper entre la lectura y la RPC (faltan las huellas).
    if (r.error?.code === "23514") throw new ErrorApiLocal("aprobar_de_nuevo", "La cuenta de este envío ha cambiado mientras lo aprobabas. No se ha aprobado nada: vuelve a intentarlo.", 409, { mensaje_en: "This submission's account changed while you were approving it. Nothing was approved: try again." });
    if (r.error) throw errorDeCentral(r.error);
    return { encargos: Array.isArray(r.data) ? r.data.length : 0 };
  }
  if (accion === "check") {
    const e = await c.from("envio_revision").select("clipper_id, cliente_id").eq("id", envio).maybeSingle();
    if (e.error) throw errorDeCentral(e.error);
    const fila = e.data as { clipper_id: string; cliente_id: string } | null;
    if (!fila) throw errorDeCentral({ code: "P0002" });
    const r = await c.rpc("dar_check", { persona: fila.clipper_id, cliente: fila.cliente_id });
    if (r.error) throw errorDeCentral(r.error);
    return {};
  }
  throw invalido("accion", "La acción debe ser «cambios», «aprobar» o «check».", "The action must be «cambios», «aprobar» or «check».");
}

/**
 * S1-1 (arreglos tanda 1): si el envío va a la cuenta compartida de otro clipper, quien aprueba fija lo aprobado: baja
 * cada versión de su enlace de Drive (como hará la app del dueño de la cuenta) y saca el SHA-256 de los bytes. null si
 * no hace falta (cuenta propia) o si este JWT no ve el envío (el central decide: 42501 o P0002). Si una bajada falla, 502
 * y no se aprueba nada.
 */
async function huellasAlAprobar(c: ReturnType<typeof crearClienteCentral>, envio: string): Promise<Record<string, string> | null> {
  const e = await c.from("envio_revision").select("cliente_id, clipper_id, cuenta_social_id, version_ids, enlace_drive, enlaces_version").eq("id", envio).maybeSingle();
  if (e.error) throw errorDeCentral(e.error);
  const fila = e.data as { cliente_id: string; clipper_id: string; cuenta_social_id: string; version_ids: string[]; enlace_drive: string; enlaces_version: Record<string, unknown> | null } | null;
  if (!fila) return null;
  const k = await c.from("cuenta_social").select("id, red, usuario, clipper_id, compartida").eq("id", fila.cuenta_social_id).maybeSingle();
  if (k.error) throw errorDeCentral(k.error);
  if (!k.data || !esCompartidaDeOtro(k.data as FilaCuenta, fila.clipper_id)) return null;
  // Antes de bajar vídeos (hasta 5 GB cada uno): quien no revisa (el propio clipper lee su envío) se queda en el 403.
  const p = await c.rpc("puede_revisar", { cliente: fila.cliente_id });
  if (p.error) throw errorDeCentral(p.error);
  if (p.data !== true) throw sinPermiso();
  const huellas: Record<string, string> = {};
  for (const v of fila.version_ids) {
    const enlace = typeof fila.enlaces_version?.[v] === "string" ? (fila.enlaces_version[v] as string) : fila.enlace_drive;
    try {
      if (!esArchivoDeDrive(enlace)) throw new Error("no es el enlace de un archivo de Drive");
      huellas[v] = await sha256DeDrive(enlace, fila.cliente_id);
    } catch (err) {
      const motivo = (err as Error)?.message || String(err);
      throw new ErrorApiLocal("drive_bajada_fallida", `No pude bajar de Drive la versión ${v} para fijar lo que se aprueba (${motivo}). No se ha aprobado nada: comprueba que el enlace es de un archivo público y vuelve a intentarlo.`, 502, {
        mensaje_en: `I couldn't download version ${v} from Drive to fix what is being approved (${motivo}). Nothing was approved: check that the link is to a public file and try again.`,
      });
    }
  }
  return huellas;
}

/** «Quitar el check» (auditoría 18-dic): el clipper vuelve a «en prueba» en ese cliente. Decide el central. */
export async function quitarCheck(token: string, persona: string, cliente: string): Promise<void> {
  const r = await crearClienteCentral(token).rpc("quitar_check", { persona, cliente });
  if (r.error) throw errorDeCentral(r.error);
}

/** Brutos que el equipo del cliente ha compartido por enlace (Drive o YouTube), del más nuevo al más antiguo. */
export async function brutosDelCliente(token: string, cliente_id: string): Promise<BrutoCompartido[]> {
  const c = crearClienteCentral(token);
  const r = await c.from("bruto_enlace").select("id, persona_id, url, titulo, creado_en").eq("cliente_id", cliente_id).is("eliminado_en", null);
  if (r.error) throw errorDeCentral(r.error);
  const filas = (r.data ?? []) as { id: string; persona_id: string; url: string; titulo: string | null; creado_en: string }[];
  const personas = [...new Set(filas.map((f) => f.persona_id))];
  const nombres = new Map<string, string>();
  if (personas.length) {
    const p = await c.from("persona").select("id, nombre, email").in("id", personas);
    if (p.error) throw errorDeCentral(p.error);
    for (const x of (p.data ?? []) as { id: string; nombre: string | null; email: string | null }[]) nombres.set(x.id, x.nombre?.trim() || x.email || "");
  }
  return filas
    .map((f) => ({ id: f.id, url: f.url, titulo: f.titulo, de: nombres.get(f.persona_id) ?? "", creado_en: f.creado_en }))
    .sort((a, b) => b.creado_en.localeCompare(a.creado_en) || b.id.localeCompare(a.id));
}

/** Pega un enlace de Drive o YouTube como bruto del cliente (cualquiera con acceso, también el usuario). */
export async function compartirBruto(token: string, ctx: { persona_id: string; cliente_id: string }, cuerpo: Record<string, unknown>): Promise<{ id: string }> {
  const url = urlHttpValida(cuerpo.url);
  if (!url) throw invalido("url", "El enlace no es válido: tiene que empezar por http:// o https:// y llevar la dirección completa.", "The link isn't valid: it must start with http:// or https:// and be complete.");
  const titulo = typeof cuerpo.titulo === "string" && cuerpo.titulo.trim() ? cuerpo.titulo.trim().slice(0, MAX_TITULO) : null;
  const id = nuevoId();
  const r = await crearClienteCentral(token).from("bruto_enlace").insert({ id, cliente_id: ctx.cliente_id, persona_id: ctx.persona_id, url, titulo, creado_en: new Date().toISOString() });
  if (r.error) throw errorDeCentral(r.error);
  return { id };
}
