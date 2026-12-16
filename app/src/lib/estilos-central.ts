// F7 (V2-FR-060): estilos compartidos por el central (forma A: supabase-js con el JWT de la persona; la RLS manda).
// publicarEstilo sube la carpeta validada (sin vídeos, tope 20 MB) al bucket «estilos» en <global|cliente>/<id>/v<n>/ y deja
// su ficha en estilo_publicado; volver a publicar el mismo nombre en la misma carpeta sube la versión.
// sincronizarEstilos baja a este equipo los estilos que le tocan (los globales y los del cliente): lo nuevo o con otra
// versión se baja a una carpeta temporal, se valida y solo entonces entra en el menú; lo que el central ya no da, se quita.
// Auditoría 16-dic §6: la validación es la de carpeta (sin render, que es caro). Si una versión nueva llega rota, el estilo
// bajado queda «roto» (fuera del menú) y el motivo va a error_app; si uno no se puede bajar, los demás siguen.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorApiLocal } from "./api";
import { obtenerBase, carpetaDatos } from "./base";
import { rutaEnDatos } from "./brutos";
import { ahoraIso } from "./fechas";
import { nuevoId } from "./ulid";
import { crearClienteCentral } from "./central/cliente";
import { personaDelToken } from "./central/clientes";
import { validarCarpetaEstilo } from "./estilos-validador";
import { carpetaDeCliente, normalizarCarpeta, CARPETA_POR_DEFECTO } from "./estilos-carpetas";
import { registrarError } from "./registro";

export const BUCKET_ESTILOS = "estilos";
const NOMBRE_SEGURO = /^[A-Za-z0-9._-]{1,120}$/;
const ID_CLIENTE = /^[A-Za-z0-9_-]{1,64}$/;

export type Ambito = "global" | "cliente";

interface FilaPublicada {
  id: string;
  cliente_id: string | null;
  ambito: Ambito;
  nombre: string;
  carpeta: string;
  ruta_storage: string;
  version: number;
  eliminado_en: string | null;
}

const sinConexion = (detalle?: string) =>
  new ErrorApiLocal("sin_conexion", `No puedo hablar con el servidor central${detalle ? ` (${detalle})` : ""}. Vuelve a intentarlo.`, 503, {
    mensaje_en: "I can't reach the central server. Try again.",
  });

const sinPermiso = () =>
  new ErrorApiLocal("sin_permiso", "Tu rol no puede publicar estilos aquí: los globales solo el superadmin; los de un cliente, superadmin, admin y director.", 403, {
    mensaje_en: "Your role can't publish styles here: global ones only the superadmin; a client's, superadmin, admin and director.",
  });

/** Error de PostgREST o de Storage → error de la app. La RLS dice que no con 42501 (tabla) o 403 / «row-level security» (Storage). */
function errorDelCentral(e: { message?: string; code?: string; statusCode?: string | number } | null): ErrorApiLocal {
  const texto = `${e?.message ?? ""}`;
  if (e?.code === "42501" || String(e?.statusCode) === "403" || /row-level security|unauthorized|not allowed/i.test(texto)) return sinPermiso();
  return sinConexion(texto || undefined);
}

function cliente(token: string): SupabaseClient {
  return crearClienteCentral(token);
}

/**
 * Publica en el central el estilo local `id` (validado y con la carpeta en regla). `ambito` global: carpeta del menú del
 * estilo; de cliente: «Clientes/<cliente>» del cliente activo (la marca local). Devuelve la ficha publicada.
 */
export async function publicarEstilo(
  id: string,
  opciones: { token: string; ambito: Ambito; db?: Database.Database },
): Promise<{ id: string; version: number; archivos: number; omitidos: string[]; carpeta: string }> {
  const db = opciones.db ?? obtenerBase();
  const e = db
    .prepare("SELECT e.id, e.marca_id, e.nombre, e.motor, e.estado, e.carpeta, e.carpeta_menu, e.origen, e.publicado_id, m.nombre AS marca_nombre FROM estilo e JOIN marca m ON m.id = e.marca_id WHERE e.id = ? AND e.eliminado_en IS NULL")
    .get(id) as
    | { id: string; marca_id: string; nombre: string; motor: string; estado: string; carpeta: string; carpeta_menu: string; origen: string; publicado_id: string | null; marca_nombre: string }
    | undefined;
  if (!e) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404);
  if (e.origen !== "local") throw new ErrorApiLocal("estilo_del_central", "Este estilo viene del central: se publica desde el equipo que lo creó.", 409);
  if (e.estado !== "validado") throw new ErrorApiLocal("estilo_sin_validar", "Valida el estilo antes de publicarlo.", 409, { mensaje_en: "Validate the style before publishing it." });
  const dir = rutaEnDatos(e.carpeta);
  const v = validarCarpetaEstilo(dir, { motor: e.motor });
  if (!v.ok || !dir) {
    throw new ErrorApiLocal("estilo_roto", `El estilo no pasa el validador: ${v.motivos.join(" ")}`, 409, { mensaje_en: "The style does not pass the validator." });
  }

  const sb = cliente(opciones.token);
  const persona = personaDelToken(opciones.token);
  const clienteId = opciones.ambito === "cliente" ? e.marca_id : null;
  const carpeta = opciones.ambito === "cliente" ? carpetaDeCliente(e.marca_nombre) : (normalizarCarpeta(e.carpeta_menu) ?? CARPETA_POR_DEFECTO);

  // ¿Ya está publicado? Por su id o por el mismo nombre en la misma carpeta y ámbito (sin distinguir mayúsculas).
  let q = sb.from("estilo_publicado").select("id, cliente_id, ambito, nombre, carpeta, ruta_storage, version, eliminado_en").is("eliminado_en", null);
  q = clienteId ? q.eq("cliente_id", clienteId) : q.is("cliente_id", null);
  const { data: existentes, error: errLeer } = await q;
  if (errLeer) throw errorDelCentral(errLeer);
  const previa = ((existentes ?? []) as FilaPublicada[]).find(
    (f) => f.id === e.publicado_id || (f.carpeta.toLocaleLowerCase("es") === carpeta.toLocaleLowerCase("es") && f.nombre.toLocaleLowerCase("es") === e.nombre.toLocaleLowerCase("es")),
  );
  const pubId = previa?.id ?? nuevoId();
  const version = (previa?.version ?? 0) + 1;
  const base = `${clienteId ?? "global"}/${pubId}/v${version}`;

  const subidos: string[] = [];
  const almacen = sb.storage.from(BUCKET_ESTILOS);
  try {
    for (const a of v.archivos) {
      const destino = `${base}/${a.relativa}`;
      const { error } = await almacen.upload(destino, fs.readFileSync(path.join(dir, a.relativa)), { contentType: a.tipo, upsert: true });
      if (error) throw errorDelCentral(error as { message?: string; statusCode?: string });
      subidos.push(destino);
    }
    const ficha = { nombre: e.nombre, carpeta, ruta_storage: base, version, publicado_por: persona };
    const r = previa
      ? await sb.from("estilo_publicado").update(ficha).eq("id", pubId).select("id")
      : await sb.from("estilo_publicado").insert({ id: pubId, cliente_id: clienteId, ambito: opciones.ambito, ...ficha }).select("id");
    if (r.error) throw errorDelCentral(r.error);
    if (!r.data?.length) throw sinPermiso();
  } catch (err) {
    if (subidos.length) await almacen.remove(subidos).catch(() => undefined);
    if (err instanceof ErrorApiLocal) throw err;
    throw sinConexion((err as Error)?.message);
  }

  db.prepare("UPDATE estilo SET publicado_id = ?, publicado_version = ?, actualizado_en = ? WHERE id = ?").run(pubId, version, ahoraIso(), e.id);
  return { id: pubId, version, archivos: v.archivos.length, omitidos: v.omitidos, carpeta };
}

/** Archivos de una carpeta del Storage (y su subcarpeta capturas/), con la ruta relativa a la carpeta. */
async function listar(sb: SupabaseClient, base: string): Promise<string[]> {
  const almacen = sb.storage.from(BUCKET_ESTILOS);
  const { data, error } = await almacen.list(base, { limit: 200 });
  if (error) throw errorDelCentral(error as { message?: string });
  const salida: string[] = [];
  for (const x of data ?? []) {
    if (!NOMBRE_SEGURO.test(x.name) || x.name === "." || x.name === "..") continue;
    if (x.id) salida.push(x.name);
    else if (x.name === "capturas") {
      const { data: sub, error: e2 } = await almacen.list(`${base}/capturas`, { limit: 200 });
      if (e2) throw errorDelCentral(e2 as { message?: string });
      for (const y of sub ?? []) if (y.id && NOMBRE_SEGURO.test(y.name) && y.name !== "." && y.name !== "..") salida.push(`capturas/${y.name}`);
    }
  }
  return salida;
}

export interface ResultadoSincronizar {
  /** Nombres de los estilos bajados (nuevos o con otra versión). */
  bajados: string[];
  al_dia: number;
  /** Los que llegan rotos: no se bajan ni salen en el menú. */
  rotos: { nombre: string; motivos: string[] }[];
  /** Los que no se pudieron bajar (red, permisos…): se reintentan en la próxima bajada. */
  fallidos: { nombre: string; motivo: string }[];
  /** Estilos del central que este equipo tenía y el central ya no da (de baja o sin acceso). */
  quitados: number;
}

/**
 * Baja a este equipo los estilos publicados que tocan al cliente `clienteId` (los suyos y los globales), según la RLS de
 * la persona del token. La marca local es el cliente (modo central).
 */
export async function sincronizarEstilos(
  token: string,
  clienteId: string,
  opciones: { db?: Database.Database; persona_id?: string } = {},
): Promise<ResultadoSincronizar> {
  if (!ID_CLIENTE.test(clienteId)) throw new ErrorApiLocal("datos_invalidos", "El cliente no es válido.", 400, { mensaje_en: "The client is not valid." });
  const db = opciones.db ?? obtenerBase();
  const persona = opciones.persona_id ?? personaDelToken(token);
  const sb = cliente(token);
  const { data, error } = await sb
    .from("estilo_publicado")
    .select("id, cliente_id, ambito, nombre, carpeta, ruta_storage, version, eliminado_en")
    .is("eliminado_en", null)
    .or(`cliente_id.eq.${clienteId},cliente_id.is.null`);
  if (error) throw errorDelCentral(error);
  const filas = (data ?? []) as FilaPublicada[];
  const resultado: ResultadoSincronizar = { bajados: [], al_dia: 0, rotos: [], fallidos: [], quitados: 0 };
  const apuntar = (texto: string, codigo?: string) => registrarError(db, { marca_id: clienteId, persona_id: persona, sitio: "estilos.sincronizar", texto, codigo });

  for (const f of filas) {
    // Publicado desde este equipo: el original es el local.
    if (db.prepare("SELECT 1 FROM estilo WHERE marca_id = ? AND publicado_id = ? AND origen = 'local' AND eliminado_en IS NULL").get(clienteId, f.id)) {
      resultado.al_dia++;
      continue;
    }
    const local = db.prepare("SELECT id, carpeta, publicado_version FROM estilo WHERE marca_id = ? AND publicado_id = ? AND origen = 'central' AND eliminado_en IS NULL").get(clienteId, f.id) as
      | { id: string; carpeta: string; publicado_version: number | null }
      | undefined;
    if (local && local.publicado_version === f.version && fs.existsSync(rutaEnDatos(local.carpeta) ?? "")) {
      resultado.al_dia++;
      continue;
    }

    // Se baja a una carpeta temporal y se valida; solo si pasa, sustituye a la anterior.
    const temporal = path.join(carpetaDatos(), "estilos", `.bajando-${nuevoId()}`);
    try {
      fs.mkdirSync(path.join(temporal, "capturas"), { recursive: true });
      for (const rel of await listar(sb, f.ruta_storage)) {
        const { data: blob, error: e } = await sb.storage.from(BUCKET_ESTILOS).download(`${f.ruta_storage}/${rel}`);
        if (e || !blob) throw errorDelCentral(e as { message?: string });
        fs.writeFileSync(path.join(temporal, rel), Buffer.from(await blob.arrayBuffer()));
      }
      if (!fs.readdirSync(path.join(temporal, "capturas")).length) fs.rmdirSync(path.join(temporal, "capturas"));
      const v = validarCarpetaEstilo(temporal, { motor: "reelkit" });
      if (!v.ok) {
        resultado.rotos.push({ nombre: f.nombre, motivos: v.motivos });
        apuntar(`El estilo «${f.nombre}» del central (versión ${f.version}) no pasa el validador: ${v.motivos.join(" ")}`, "estilo_roto");
        // La versión que había deja de valer: sale del menú hasta que llegue una buena (publicado_version no cambia: se reintenta).
        if (local) db.prepare("UPDATE estilo SET estado = 'roto', actualizado_en = ? WHERE id = ?").run(ahoraIso(), local.id);
        continue;
      }
      const estiloId = local?.id ?? nuevoId();
      const relativa = `estilos/${estiloId}`;
      const destino = path.join(carpetaDatos(), relativa);
      fs.rmSync(destino, { recursive: true, force: true });
      fs.renameSync(temporal, destino);
      const ahora = ahoraIso();
      const carpetaMenu = normalizarCarpeta(f.carpeta) ?? CARPETA_POR_DEFECTO;
      if (local) {
        db.prepare("UPDATE estilo SET nombre = ?, carpeta = ?, carpeta_menu = ?, publicado_version = ?, estado = 'validado', validado_en = ?, actualizado_en = ? WHERE id = ?").run(
          f.nombre, relativa, carpetaMenu, f.version, ahora, ahora, local.id,
        );
      } else {
        db.prepare(
          "INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, creado_en, actualizado_en, carpeta_menu, origen, publicado_id, publicado_version) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?, ?, 'central', ?, ?)",
        ).run(estiloId, clienteId, persona, f.nombre, relativa, ahora, ahora, ahora, carpetaMenu, f.id, f.version);
      }
      resultado.bajados.push(f.nombre);
    } catch (err) {
      const motivo = (err as Error)?.message || String(err);
      resultado.fallidos.push({ nombre: f.nombre, motivo });
      apuntar(`No se pudo bajar el estilo «${f.nombre}» del central: ${motivo}`, err instanceof ErrorApiLocal ? err.codigo : undefined);
    } finally {
      fs.rmSync(temporal, { recursive: true, force: true });
    }
  }

  // Lo que el central ya no da a este equipo sale del menú (borrado lógico; la carpeta se queda, como en la regla 29).
  const vivos = new Set(filas.map((f) => f.id));
  const ahora = ahoraIso();
  for (const l of db.prepare("SELECT id, publicado_id FROM estilo WHERE marca_id = ? AND origen = 'central' AND eliminado_en IS NULL").all(clienteId) as { id: string; publicado_id: string }[]) {
    if (vivos.has(l.publicado_id)) continue;
    db.prepare("UPDATE estilo SET eliminado_en = ?, actualizado_en = ? WHERE id = ?").run(ahora, ahora, l.id);
    resultado.quitados++;
  }
  return resultado;
}
