// T2 (V2-FR-080; auditoría v2, hallazgo 9): Logs y Errores desde el central en modo central. Lee `actividad` y `error_app`
// con el token de la persona: la RLS deja al superadmin todo y al admin sus clientes. Añade a cada fila el nombre de la
// persona y del cliente, y el rol con el que actuó. Búsqueda y filtro por acción como `V.logs` de docs/maqueta-v2.html.
// La barrera del permiso `ver_logs` va en las rutas (/api/actividad y /api/errores). En modo local no se usa.
import type { Actividad, ErrorRegistrado, Quien } from "@/contratos/tipos";
import { ErrorApiLocal, type Contexto } from "../api";
import { puede } from "../permisos";
import { crearClienteCentral } from "./cliente";
import { hayCentral } from "./config";
import { rolEnCentral } from "./rol-edicion";

/** 403 sin_permiso si, en modo central, el rol no tiene `ver_logs` (plan §5: solo superadmin y admin). Modo local: nada. */
export function exigirVerLogs(ctx: Contexto): void {
  if (!hayCentral()) return;
  if (puede(rolEnCentral(ctx), "ver_logs")) return;
  throw new ErrorApiLocal("sin_permiso", "Tu rol en este cliente no puede ver los logs.", 403, { mensaje_en: "Your role in this client cannot see the logs." });
}

/** Filtro «Acción» de la maqueta: Publicar, Editar, Aprobar, Conectar cuenta, Clave CLI / MCP y Login. */
export const ACCIONES_LOGS = ["publicar", "editar", "aprobar", "cuentas", "claves", "login"] as const;
export type AccionLog = (typeof ACCIONES_LOGS)[number];

/** Una fila de actividad del central, con quién (persona y clave), su rol y el cliente. */
export interface ActividadCentralVista extends Actividad {
  persona_id: string | null;
  persona_nombre: string | null;
  rol: string | null;
  clave_nombre: string | null;
  cliente_nombre: string | null;
}

/**
 * Un error del central, con la forma de Errores (el central no cuenta repeticiones: cada fila, 1 vez). C6: con quién
 * (persona, canal y clave) y su rol, como Logs; rol, quien y clave_nombre los fija el servidor (migración 20261220000400).
 */
export interface ErrorCentralVista extends ErrorRegistrado {
  persona_id: string | null;
  persona_nombre: string | null;
  rol: string | null;
  quien: Quien;
  clave_nombre: string | null;
  cliente_nombre: string | null;
}

const CANALES: readonly Quien[] = ["persona", "claude_mcp", "claude_cli", "sistema"];

/** Cuántas filas se leen del central como mucho (la búsqueda va sobre ellas). */
export const TOPE_LECTURA = 1000;

const PATRONES: Record<AccionLog, (a: { tipo: string; quien: string }) => boolean> = {
  publicar: (a) => /publica/.test(a.tipo),
  editar: (a) => /^(clip\.(editar|versiones|descripciones|paginas)|edicion|version|encargo\.crear_versiones)/.test(a.tipo) || /crear_versiones/.test(a.tipo),
  aprobar: (a) => /^revision|aprob/.test(a.tipo),
  cuentas: (a) => /^(cuenta|conexion)\./.test(a.tipo),
  claves: (a) => a.quien === "claude_cli" || a.quien === "claude_mcp" || /^(clave|mcp)/.test(a.tipo),
  login: (a) => /^sesion\.|^mcp\.entrar/.test(a.tipo),
};

/** ¿Es esta fila de esa acción del filtro? */
export function esDeAccion(a: { tipo: string; quien: string }, accion: AccionLog): boolean {
  return PATRONES[accion](a);
}

const sinConexion = () =>
  new ErrorApiLocal("sin_conexion", "No puedo leer los logs del servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
    mensaje_en: "I can't read the logs from the central server. Check the connection and try again.",
  });

type Respuesta = { data: unknown; error: { message?: string } | null };

async function consultar(p: PromiseLike<Respuesta>): Promise<Record<string, unknown>[]> {
  let r: Respuesta;
  try {
    r = await p;
  } catch {
    throw sinConexion();
  }
  if (r.error) throw sinConexion();
  return (r.data ?? []) as Record<string, unknown>[];
}

/** Nombres por id de una tabla (persona o cliente); lo que la RLS no deja ver se queda sin nombre. */
async function nombres(token: string, tabla: "persona" | "cliente", ids: (string | null)[]): Promise<Map<string, string>> {
  const unicos = [...new Set(ids.filter((x): x is string => !!x))];
  if (unicos.length === 0) return new Map();
  const filas = await consultar(crearClienteCentral(token).from(tabla).select("id, nombre").in("id", unicos) as unknown as PromiseLike<Respuesta>);
  return new Map(filas.map((f) => [f.id as string, f.nombre as string]));
}

const masNuevoPrimero = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  String(b.creado_en).localeCompare(String(a.creado_en)) || String(b.id).localeCompare(String(a.id));

/** Actividad del central que la RLS deja ver, la más nueva primero, con búsqueda (persona, acción, dónde, cliente, clave). */
export async function leerActividadCentral(
  token: string,
  opciones: { limite?: number; quien?: Quien; buscar?: string; accion?: AccionLog } = {},
): Promise<ActividadCentralVista[]> {
  const limite = Math.min(Math.max(opciones.limite ?? 200, 1), TOPE_LECTURA);
  let q = crearClienteCentral(token)
    .from("actividad")
    .select("id, cliente_id, persona_id, rol, quien, clave_nombre, tipo, donde, resultado, creado_en")
    .is("eliminado_en", null);
  if (opciones.quien) q = q.eq("quien", opciones.quien);
  const filas = (await consultar(q.order("creado_en", { ascending: false }).order("id", { ascending: false }).limit(TOPE_LECTURA) as unknown as PromiseLike<Respuesta>)).sort(masNuevoPrimero);
  const [personas, clientes] = await Promise.all([
    nombres(token, "persona", filas.map((f) => f.persona_id as string | null)),
    nombres(token, "cliente", filas.map((f) => f.cliente_id as string | null)),
  ]);
  const vistas: ActividadCentralVista[] = filas.map((f) => ({
    id: f.id as string,
    marca_id: (f.cliente_id as string | null) ?? "",
    quien: f.quien as Quien,
    tipo: f.tipo as string,
    donde: (f.donde as string | null) ?? null,
    resultado: (f.resultado as string | null) ?? null,
    nota: null,
    creado_en: f.creado_en as string,
    actualizado_en: f.creado_en as string,
    eliminado_en: null,
    persona_id: (f.persona_id as string | null) ?? null,
    persona_nombre: personas.get(f.persona_id as string) ?? null,
    rol: (f.rol as string | null) ?? null,
    clave_nombre: (f.clave_nombre as string | null) ?? null,
    cliente_nombre: clientes.get(f.cliente_id as string) ?? null,
  }));
  const buscar = (opciones.buscar ?? "").trim().toLocaleLowerCase("es");
  return vistas
    .filter((a) => !opciones.accion || esDeAccion(a, opciones.accion))
    .filter((a) => !buscar || [a.persona_nombre, a.clave_nombre, a.tipo, a.donde, a.cliente_nombre, a.resultado].some((t) => t?.toLocaleLowerCase("es").includes(buscar)))
    .slice(0, limite);
}

/** Errores del central que la RLS deja ver, el más nuevo primero. */
export async function leerErroresCentral(token: string, opciones: { soloPendientes?: boolean } = {}): Promise<ErrorCentralVista[]> {
  let q = crearClienteCentral(token).from("error_app").select("id, cliente_id, persona_id, rol, quien, clave_nombre, sitio, texto, codigo, arreglado_en, creado_en").is("eliminado_en", null);
  if (opciones.soloPendientes) q = q.is("arreglado_en", null);
  const filas = (await consultar(q.order("creado_en", { ascending: false }).limit(500) as unknown as PromiseLike<Respuesta>)).sort(masNuevoPrimero);
  const [personas, clientes] = await Promise.all([
    nombres(token, "persona", filas.map((f) => f.persona_id as string | null)),
    nombres(token, "cliente", filas.map((f) => f.cliente_id as string | null)),
  ]);
  return filas.map((f) => ({
    id: f.id as string,
    marca_id: (f.cliente_id as string | null) ?? "",
    sitio: f.sitio as string,
    texto: f.texto as string,
    codigo: (f.codigo as string | null) ?? null,
    veces: 1,
    primero_en: f.creado_en as string,
    ultimo_en: f.creado_en as string,
    arreglado_en: (f.arreglado_en as string | null) ?? null,
    arreglado_por: null,
    creado_en: f.creado_en as string,
    actualizado_en: f.creado_en as string,
    eliminado_en: null,
    persona_id: (f.persona_id as string | null) ?? null,
    persona_nombre: personas.get(f.persona_id as string) ?? null,
    rol: (f.rol as string | null) ?? null,
    // Una fila de antes de la migración (o del doble) sin canal: «persona», como pone el servidor por defecto.
    quien: CANALES.includes(f.quien as Quien) ? (f.quien as Quien) : "persona",
    clave_nombre: (f.clave_nombre as string | null) ?? null,
    cliente_nombre: clientes.get(f.cliente_id as string) ?? null,
  }));
}

/**
 * Marca un error como arreglado en el central (la RLS solo deja al superadmin y al admin de su cliente).
 * «no_encontrado» si no lo ve; «sin_permiso» si lo ve pero el update no cambió ninguna fila (hallazgo 12).
 */
export async function arreglarErrorCentral(token: string, id: string): Promise<"arreglado" | "no_encontrado" | "sin_permiso"> {
  const c = crearClienteCentral(token);
  const visto = await consultar(c.from("error_app").select("id").eq("id", id).is("eliminado_en", null) as unknown as PromiseLike<Respuesta>);
  if (visto.length === 0) return "no_encontrado";
  const cambiadas = await consultar(c.from("error_app").update({ arreglado_en: new Date().toISOString() }).eq("id", id).select("id") as unknown as PromiseLike<Respuesta>);
  return cambiadas.length > 0 ? "arreglado" : "sin_permiso";
}
