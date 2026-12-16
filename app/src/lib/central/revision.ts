// F4a · Revisión (V2-FR-030, V2-FR-031) y brutos compartidos (V2-FR-029) en el central. Con el JWT de la persona:
// la RLS y las funciones del central (envio_revision, pedir_cambios, aprobar_envio, dar_check) deciden de verdad.
// La app solo enseña u oculta con puede() y comprueba lo que es suyo (que las versiones están en este equipo).
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "../api";
import { urlHttpValida } from "../brutos";
import { nuevoId } from "../ulid";
import { puede } from "../permisos";
import { crearClienteCentral } from "./cliente";
import type { Rol } from "./tipos";

type ErrorCentral = { message?: string; code?: string } | null;

export interface CuentaVista {
  id: string;
  red: string;
  usuario: string;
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
    c.from("cuenta_social").select("id, red, usuario").eq("cliente_id", cliente_id).is("eliminado_en", null),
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
    cuentas: ((ctas.data ?? []) as CuentaVista[]).map((x) => ({ id: x.id, red: x.red, usuario: x.usuario })),
    cola: (await verEnvios(token, cliente_id, (cola.data ?? []) as FilaEnvio[])).reverse(), // la cola, del más antiguo al más nuevo
    mios: await verEnvios(token, cliente_id, (mios.data ?? []) as FilaEnvio[]),
  };
}

function invalido(campo: string, mensaje: string, mensaje_en: string, codigo = "datos_invalidos"): ErrorApiLocal {
  return new ErrorApiLocal(codigo, mensaje, 400, { mensaje_en, campo });
}

/** «Enviar a revisión»: las versiones tienen que estar en este equipo; el enlace de Drive, el del envío o el del perfil. */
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
  const id = nuevoId();
  const r = await c.from("envio_revision").insert({ id, cliente_id: ctx.cliente_id, clipper_id: ctx.persona_id, cuenta_social_id: cuenta, version_ids: ids, enlace_drive: enlace, tipo, estado: "pendiente", creado_en: new Date().toISOString() });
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
    const r = await c.rpc("aprobar_envio", { envio });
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
