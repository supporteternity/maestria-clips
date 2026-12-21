// Utilidades comunes de las rutas /api: respuestas, errores en español, contexto de sesión y registro en Logs.
import type Database from "better-sqlite3";
import type { Quien } from "@/contratos/tipos";
import { obtenerBase } from "./base";
import { leerSesion, tokenDe, huella } from "./sesion";
import { hayCentral } from "./central/config";
import type { Rol } from "./central/tipos";
import { registrarActividad, registrarError } from "./registro";
import { usarClaveCli } from "./claves-cli";
import { dentroDelLimite } from "./limite";

/** Regla 41: datos opcionales del error. `mensaje_en`, el mismo mensaje en inglés; `campo`, el campo que falla (datos_invalidos). */
export interface ExtraError {
  mensaje_en?: string;
  campo?: string;
  /** A2: qué puede hacer la persona ante un error de Zernio (lib/errores-zernio.ts, AccionZernio). */
  accion?: string;
}

/** Regla 41: un `datos_invalidos` sin mensaje en inglés propio lleva este. */
export const DATOS_INVALIDOS_EN = "Some of the data sent is not valid. Check it and try again.";

export class ErrorApiLocal extends Error {
  public mensaje_en?: string;
  public campo?: string;
  public accion?: string;
  constructor(
    public codigo: string,
    mensaje: string,
    public estado: number = 400,
    extra: ExtraError = {},
  ) {
    super(mensaje);
    if (extra.mensaje_en !== undefined) this.mensaje_en = extra.mensaje_en;
    if (extra.campo !== undefined) this.campo = extra.campo;
    if (extra.accion !== undefined) this.accion = extra.accion;
  }
}

export function ok(datos: unknown, estado = 200, cabeceras: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cabeceras },
  });
}

export function fallo(codigo: string, mensaje: string, estado = 400, cabeceras: Record<string, string> = {}, extra: ExtraError = {}): Response {
  const mensaje_en = extra.mensaje_en ?? (codigo === "datos_invalidos" ? DATOS_INVALIDOS_EN : undefined);
  return ok({ error: { codigo, mensaje, ...(mensaje_en !== undefined ? { mensaje_en } : {}), ...(extra.campo !== undefined ? { campo: extra.campo } : {}), ...(extra.accion !== undefined ? { accion: extra.accion } : {}) } }, estado, cabeceras);
}

export async function leerJson(req: Request): Promise<Record<string, unknown>> {
  const texto = await req.text();
  if (!texto) return {};
  try {
    const v = JSON.parse(texto);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch {
    /* se responde abajo */
  }
  throw new ErrorApiLocal("datos_invalidos", "El cuerpo de la petición no es un JSON válido.", 400, { mensaje_en: "The request body is not valid JSON." });
}

const HOSTS_LOCALES = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Nombre del host sin puerto, de «127.0.0.1:4317», «[::1]:4317» o una URL de Origin; null si no se entiende. */
function nombreDeHost(valor: string, esUrl: boolean): string | null {
  try {
    return new URL(esUrl ? valor : `http://${valor}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Host con puerto, normalizado (sin el :80 de http): «127.0.0.1:4317»; null si no se entiende. */
function hostConPuerto(valor: string, esUrl: boolean): string | null {
  try {
    return new URL(esUrl ? valor : `http://${valor}`).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * A8 · la petición viene de este equipo: Host local (contra el DNS rebinding: un dominio de fuera que apunta a 127.0.0.1)
 * y, si el navegador manda Origin, también local (contra un formulario o fetch de otra web). Si no, 403 `origen_no_local`.
 * Lo pasan TODAS las rutas de /api: `conSesion` lo llama antes de mirar la sesión, y las rutas sin sesión
 * (sesión, recuperar, marca pública y su logo) lo llaman a mano. pruebas/api/host-local-todas-a8 recorre todas.
 */
export function exigirPeticionLocal(req: Request): Response | null {
  // Sin cabecera Host (solo en pruebas: HTTP/1.1 la exige), el host de la URL, que Next arma con esa misma cabecera.
  const host = req.headers.get("host") ?? new URL(req.url).host;
  const origen = req.headers.get("origin");
  const hostOk = HOSTS_LOCALES.has(nombreDeHost(host, false) ?? "");
  // El Origin, además de local, tiene que ser esta misma app (con el puerto): otro servidor de este equipo
  // (http://127.0.0.1:8080) es el mismo sitio para el navegador y le mandaría la cookie de sesión.
  const origenOk = origen === null || (HOSTS_LOCALES.has(nombreDeHost(origen, true) ?? "") && hostConPuerto(origen, true) === hostConPuerto(host, false));
  if (hostOk && origenOk) return null;
  return fallo("origen_no_local", "Esta petición no viene de la app de este equipo. Abre la app en http://127.0.0.1.", 403, {}, {
    mensaje_en: "This request does not come from the app on this computer. Open the app at http://127.0.0.1.",
  });
}

export interface Contexto {
  db: Database.Database;
  persona_id: string;
  marca_id: string;
  quien: Quien;
  /** Rol de la clave de CLI/MCP (en la v1 siempre super_admin); null si entra la persona con su sesión. */
  rol: string | null;
  /** v2 (B3): rol de la persona en el cliente activo, en modo central; null en modo local y con claves de CLI/MCP. */
  rol_central: Rol | null;
}

export const SIN_CLIENTE = "Aún no tienes clientes asignados.";

/** Marca única de la v1: la primera no borrada. En modo central la marca de cada ruta es el cliente activo (contextoDe). */
export function marcaActual(db: Database.Database): string | null {
  const f = db.prepare("SELECT id FROM marca WHERE eliminado_en IS NULL ORDER BY id LIMIT 1").get() as { id: string } | undefined;
  return f?.id ?? null;
}

const QUIENES_CLAVE: Quien[] = ["claude_cli", "claude_mcp"];
export const MAXIMO_POR_MINUTO = 60;

/** Contexto desde la cookie (persona) o desde `Authorization: Bearer` + `X-Mclips-Quien` (CLI/MCP). */
function contextoDe(req: Request): { ctx: Contexto } | { respuesta: Response } {
  const db = obtenerBase();
  const autorizacion = req.headers.get("authorization");
  if (autorizacion) {
    const m = /^Bearer\s+(\S+)$/i.exec(autorizacion.trim());
    // S1-3: en modo central la app no crea, lista ni anula claves mclips_ (las del MCP son mc_live_ del central): las que
    // queden son de la v1 y nadie podría anularlas. No valen.
    if (hayCentral()) {
      return {
        respuesta: fallo("clave_invalida", "Esta app está conectada al servidor central: las claves mclips_ de este equipo ya no valen. Entra con una clave mc_live_: «mclips login --central <url>» te la pide sin que se vea.", 401, {}, {
          mensaje_en: "This app is connected to the central server: this computer's mclips_ keys no longer work. Sign in with an mc_live_ key: «mclips login --central <url>» asks for it without showing it.",
        }),
      };
    }
    const clave = m ? usarClaveCli(db, m[1]) : null;
    if (!clave) return { respuesta: fallo("clave_invalida", "La clave de mclips no es válida o está anulada. Crea otra en la app.", 401) };
    const quien = (req.headers.get("x-mclips-quien") ?? "").trim() as Quien;
    if (!QUIENES_CLAVE.includes(quien)) {
      return { respuesta: fallo("datos_invalidos", "Falta la cabecera X-Mclips-Quien (claude_cli o claude_mcp).", 400, {}, { mensaje_en: "The X-Mclips-Quien header is missing (claude_cli or claude_mcp).", campo: "X-Mclips-Quien" }) };
    }
    const limite = dentroDelLimite(`clave_cli:${clave.id}`, MAXIMO_POR_MINUTO, 60_000);
    if (!limite.ok) {
      return {
        respuesta: fallo("demasiadas_peticiones", `Demasiadas peticiones con esta clave (máximo ${MAXIMO_POR_MINUTO} por minuto). Espera ${limite.esperarS} s.`, 429, {
          "retry-after": String(limite.esperarS),
        }),
      };
    }
    return { ctx: { db, persona_id: clave.persona_id, marca_id: clave.marca_id, quien, rol: clave.rol, rol_central: null } };
  }
  if (hayCentral()) {
    // Modo central (B3): la marca es el cliente activo de la sesión (selector), no la única de la v1.
    const token = tokenDe(req);
    const s = token
      ? (db.prepare("SELECT persona_id, cliente_activo, rol_activo FROM sesion_central WHERE token_local_hash = ?").get(huella(token)) as
          | { persona_id: string; cliente_activo: string | null; rol_activo: Rol | null }
          | undefined)
      : undefined;
    if (!s) return { respuesta: fallo("sin_sesion", "Entra con tu email y contraseña para continuar.", 401) };
    if (!s.cliente_activo) {
      return { respuesta: fallo("sin_cliente", SIN_CLIENTE, 409, {}, { mensaje_en: "You have not been assigned any clients yet." }) };
    }
    return { ctx: { db, persona_id: s.persona_id, marca_id: s.cliente_activo, quien: "persona", rol: null, rol_central: s.rol_activo } };
  }
  const persona_id = leerSesion(tokenDe(req));
  const marca_id = persona_id ? marcaActual(db) : null;
  if (!persona_id || !marca_id) return { respuesta: fallo("sin_sesion", "Entra con tu email y contraseña para continuar.", 401) };
  return { ctx: { db, persona_id, marca_id, quien: "persona", rol: null, rol_central: null } };
}

const METODOS_QUE_CAMBIAN = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Envuelve una ruta con sesión: 403 si la petición no es local (A8, antes de todo); 401 si no hay sesión; registra en Logs toda llamada que cambia algo (regla 3 de api-local.md);
 * cualquier excepción inesperada va a Errores y responde un mensaje en español sin detalles internos.
 */
export function conSesion<P = Record<string, never>>(
  tipo: string,
  manejador: (req: Request, ctx: Contexto, params: P) => Promise<Response>,
  opciones: { soloPersona?: boolean } = {},
) {
  return async (req: Request, extra?: { params: Promise<P> }): Promise<Response> => {
    const noLocal = exigirPeticionLocal(req);
    if (noLocal) return noLocal;
    const resuelto = contextoDe(req);
    if ("respuesta" in resuelto) return resuelto.respuesta;
    const ctx = resuelto.ctx;
    if (opciones.soloPersona && ctx.quien !== "persona") {
      return fallo("solo_persona", "Esto solo se puede hacer desde la app, con tu sesión.", 403);
    }
    const params = (extra ? await extra.params : {}) as P;
    const donde = `${req.method} ${new URL(req.url).pathname}`;
    const registrar = METODOS_QUE_CAMBIAN.has(req.method);
    try {
      const respuesta = await manejador(req, ctx, params);
      if (registrar) {
        registrarActividad(ctx.db, {
          marca_id: ctx.marca_id,
          persona_id: ctx.persona_id,
          quien: ctx.quien,
          tipo,
          donde,
          resultado: respuesta.ok ? "ok" : `error ${respuesta.status}`,
        });
      }
      return respuesta;
    } catch (e) {
      if (e instanceof ErrorApiLocal) {
        if (registrar) {
          registrarActividad(ctx.db, {
            marca_id: ctx.marca_id,
            persona_id: ctx.persona_id,
            quien: ctx.quien,
            tipo,
            donde,
            resultado: `error ${e.estado}`,
          });
        }
        return fallo(e.codigo, e.message, e.estado, {}, { mensaje_en: e.mensaje_en, campo: e.campo, accion: e.accion });
      }
      registrarError(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id, sitio: donde, texto: (e as Error)?.message || String(e) });
      registrarActividad(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id, quien: ctx.quien, tipo, donde, resultado: "error 500" });
      return fallo("error_interno", "Algo salió mal. Lo hemos anotado en Logs → Errores.", 500);
    }
  };
}
