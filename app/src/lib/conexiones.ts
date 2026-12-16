// Conexiones con servicios externos. La clave se guarda cifrada y nunca sale: solo configurada y últimos 4 (regla 4).
import type Database from "better-sqlite3";
import type { ConexionPublica, Servicio } from "@/contratos/tipos";
import { cifrar, descifrar, claveMaestra } from "./cifrado";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";
import { ErrorApiLocal } from "./api";
import { registrarError } from "./registro";
import { comprobarClaude } from "@/integraciones/claude/cliente";
import { comprobarCodex } from "@/integraciones/codex/cliente";
import { crearClienteZernio } from "@/integraciones/zernio/cliente";
import { crearClienteElevenLabs } from "@/integraciones/elevenlabs/cliente";
import { crearClientePexels } from "@/integraciones/pexels/cliente";
import { crearClientePixabay } from "@/integraciones/pixabay/cliente";
import { asegurarServidorMcp, hayBlender, rutaBlender } from "./blender";
import { ErrorIntegracion, type Fetch } from "@/integraciones/comun/http";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";

export const SERVICIOS: Servicio[] = ["claude", "codex", "zernio", "scrapecreators", "elevenlabs", "heygen", "voicestudio", "pexels", "blender", "pixabay"];
/** Claude y Codex usan la sesión del propio usuario (`claude auth status`, `codex login status`), no una clave. */
export const SERVICIOS_SIN_CLAVE: Servicio[] = ["claude", "codex", "blender"];

export function esServicio(s: string): s is Servicio {
  return (SERVICIOS as string[]).includes(s);
}

interface FilaConexion {
  servicio: Servicio;
  estado: ConexionPublica["estado"];
  secreto_cifrado: string | null;
  comprobada_en: string | null;
}

function aPublica(servicio: Servicio, f: FilaConexion | undefined): ConexionPublica {
  if (!f) return { servicio, estado: "sin_configurar", configurada: false, ultimos4: null, comprobada_en: null };
  let ultimos4: string | null = null;
  if (f.secreto_cifrado) {
    try {
      ultimos4 = descifrar(f.secreto_cifrado, claveMaestra()).slice(-4);
    } catch {
      ultimos4 = null; // no se puede leer: no se inventa
    }
  }
  const configurada = SERVICIOS_SIN_CLAVE.includes(servicio) ? f.estado === "probada" : !!f.secreto_cifrado;
  return { servicio, estado: f.estado, configurada, ultimos4, comprobada_en: f.comprobada_en };
}

function fila(db: Database.Database, marca_id: string, servicio: Servicio): FilaConexion | undefined {
  return db
    .prepare("SELECT servicio, estado, secreto_cifrado, comprobada_en FROM conexion WHERE marca_id = ? AND servicio = ? AND eliminado_en IS NULL")
    .get(marca_id, servicio) as FilaConexion | undefined;
}

/** La clave descifrada, solo para usarla al llamar al servicio. Nunca sale en una respuesta ni en un log. */
export function leerSecreto(db: Database.Database, marca_id: string, servicio: Servicio): string | undefined {
  const f = fila(db, marca_id, servicio);
  if (!f?.secreto_cifrado) return undefined;
  try {
    return descifrar(f.secreto_cifrado, claveMaestra());
  } catch {
    return undefined;
  }
}

export function listarConexiones(db: Database.Database, marca_id: string): ConexionPublica[] {
  return SERVICIOS.map((s) => aPublica(s, fila(db, marca_id, s)));
}

export function obtenerConexion(db: Database.Database, marca_id: string, servicio: Servicio): ConexionPublica {
  return aPublica(servicio, fila(db, marca_id, servicio));
}

/** Guarda (o sustituye) la clave cifrada. Vuelve a «configurada» hasta que se pruebe. */
export function guardarClave(db: Database.Database, ids: { marca_id: string; persona_id: string }, servicio: Servicio, secreto: string): ConexionPublica {
  const cifrado = cifrar(secreto, claveMaestra());
  const ahora = ahoraIso();
  const existe = fila(db, ids.marca_id, servicio);
  if (existe) {
    db.prepare(
      "UPDATE conexion SET secreto_cifrado = ?, estado = 'configurada', comprobada_en = NULL, actualizado_en = ? WHERE marca_id = ? AND servicio = ? AND eliminado_en IS NULL",
    ).run(cifrado, ahora, ids.marca_id, servicio);
  } else {
    db.prepare(
      `INSERT INTO conexion (id, marca_id, persona_id, servicio, estado, secreto_cifrado, creado_en, actualizado_en)
       VALUES (?, ?, ?, ?, 'configurada', ?, ?, ?)`,
    ).run(nuevoId(), ids.marca_id, ids.persona_id, servicio, cifrado, ahora, ahora);
  }
  return obtenerConexion(db, ids.marca_id, servicio);
}

export function anotarPrueba(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  servicio: Servicio,
  estado: "probada" | "error",
): ConexionPublica {
  const ahora = ahoraIso();
  if (fila(db, ids.marca_id, servicio)) {
    db.prepare("UPDATE conexion SET estado = ?, comprobada_en = ?, actualizado_en = ? WHERE marca_id = ? AND servicio = ? AND eliminado_en IS NULL").run(
      estado,
      ahora,
      ahora,
      ids.marca_id,
      servicio,
    );
  } else {
    db.prepare(
      `INSERT INTO conexion (id, marca_id, persona_id, servicio, estado, comprobada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(nuevoId(), ids.marca_id, ids.persona_id, servicio, estado, ahora, ahora, ahora);
  }
  return obtenerConexion(db, ids.marca_id, servicio);
}

export function simulando(): boolean {
  return process.env.MCLIPS_SIMULAR === "1";
}

// ── Probar una conexión de verdad (regla 34) ──
// Solo comprobaciones que no gastan: `--version` y el estado de la sesión de Claude/Codex (nunca `claude -p`),
// una lectura de GET /v1/posts en Zernio y la suscripción de ElevenLabs. ScrapeCreators y HeyGen no tienen una
// llamada gratuita verificada: siguen sin prueba real.

let dependenciasPrueba: { ejecutor?: Ejecutor; fetch?: Fetch } = {};

/** Solo para pruebas: ejecutor de `claude`/`codex` y `fetch` falsos. `null` vuelve a los reales. */
export function fijarDependenciasPrueba(d: { ejecutor?: Ejecutor; fetch?: Fetch } | null): void {
  dependenciasPrueba = d ?? {};
}

const NOMBRE_CON_CLAVE: Partial<Record<Servicio, string>> = { zernio: "Zernio", elevenlabs: "ElevenLabs", pexels: "Pexels", pixabay: "Pixabay" };

/**
 * Prueba la conexión y anota el resultado. Conectado → «probada». Si falla, lanza ErrorApiLocal (y lo deja en
 * Logs → Errores con el sitio `conexion.probar.<servicio>`): 409 sin sesión o clave mala, 503 sin red o sin prueba real.
 */
export async function probarConexion(db: Database.Database, ids: { marca_id: string; persona_id: string }, servicio: Servicio): Promise<ConexionPublica> {
  if (simulando()) return anotarPrueba(db, ids, servicio, "probada");
  const sitio = `conexion.probar.${servicio}`;
  const fallar = (codigo: string, mensaje: string, estado: number, detalle: string, marcarError: boolean): never => {
    if (marcarError) anotarPrueba(db, ids, servicio, "error");
    registrarError(db, { ...ids, sitio, texto: `${codigo}: ${detalle}`.slice(0, 2000) });
    throw new ErrorApiLocal(codigo, mensaje, estado);
  };

  if (servicio === "claude" || servicio === "codex") {
    const opciones = { ejecutor: dependenciasPrueba.ejecutor, simular: false };
    const e = servicio === "claude" ? await comprobarClaude(opciones) : await comprobarCodex(opciones);
    if (e.conectado) return anotarPrueba(db, ids, servicio, "probada");
    const base = e.mensaje.replace(/ Conéctalo con: .*$/, "");
    const mensaje = e.instalado ? `${base} Abre Terminal y escribe: ${e.como_conectar}` : `${base} Después, abre Terminal y escribe: ${e.como_conectar}`;
    return fallar(`${servicio}_no_conectado`, mensaje, 409, mensaje, true);
  }

  if (servicio === "blender") {
    // Diseño 2026-12-14 fase 4: local, sin internet ni clave. Instalado → el complemento MCP contesta al ping.
    if (!hayBlender()) return fallar("blender_no_instalado", "No encuentro Blender en este equipo. Instálalo desde blender.org y vuelve a pulsar «Probar».", 409, rutaBlender(), true);
    // No hace falta tener Blender abierto: si su servidor MCP no contesta, la app lo arranca sin ventana.
    if (!(await asegurarServidorMcp())) {
      const m = "Blender está instalado, pero no se pudo arrancar su conexión MCP en segundo plano. Comprueba que tenga el complemento «MCP for Blender» (Blender → Preferencias → Complementos) y vuelve a pulsar «Probar».";
      return fallar("blender_no_conectado", m, 409, "sin respuesta al ping tras arrancar Blender sin ventana", true);
    }
    return anotarPrueba(db, ids, servicio, "probada");
  }

  const nombre = NOMBRE_CON_CLAVE[servicio];
  if (!nombre) {
    const mensaje = `La prueba real de ${servicio} aún no está disponible: probarla gastaría créditos. No hace falta para empezar.`;
    return fallar("integracion_no_disponible", mensaje, 503, mensaje, false);
  }
  const clave = () => leerSecreto(db, ids.marca_id, servicio);
  try {
    if (servicio === "zernio") await crearClienteZernio({ clave, fetch: dependenciasPrueba.fetch, simular: false }).listarPublicaciones({ pagina: 1 });
    else if (servicio === "pexels") await crearClientePexels({ clave, fetch: dependenciasPrueba.fetch, simular: false }).comprobar();
    else if (servicio === "pixabay") await crearClientePixabay({ clave, fetch: dependenciasPrueba.fetch, simular: false }).comprobar();
    else await crearClienteElevenLabs({ clave, fetch: dependenciasPrueba.fetch, simular: false }).comprobar();
  } catch (e) {
    if (!(e instanceof ErrorIntegracion)) throw e;
    const detalle = `${e.status ?? ""} ${e.detalle ?? e.message}`.trim();
    if (e.status === 401 || e.status === 403 || e.codigo === "clave_invalida") return fallar("clave_invalida", `${nombre} no acepta esa clave. Revísala y guárdala otra vez.`, 409, detalle, true);
    if (e.codigo === "sin_conexion") return fallar("sin_conexion", e.message, 503, detalle, false);
    if (e.codigo === "sin_clave") return fallar("sin_clave", e.message, 400, detalle, false);
    return fallar(e.codigo || "sin_respuesta", e.message, 502, detalle, true);
  }
  return anotarPrueba(db, ids, servicio, "probada");
}
