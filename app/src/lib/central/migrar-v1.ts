// Paso de una instalación v1 al central (B6, V2-FR-005). La marca sube como cliente con el mismo id (marca_id de la
// v1 = cliente.id), y con ella sus cuentas, publicaciones y métricas, por la bandeja de B4 (upsert por id: repetirla no
// duplica). Solo el superadmin. La persona v1 no existe en el central: las publicaciones quedan a nombre de quien migra
// (la RLS de `publicacion` exige persona_id = auth.uid()). «Su persona como superadmin» = quien migra, que ya lo es; en
// local, sus publicaciones de la v1 también pasan a esa persona (diseño 2026-12-16-entrar-sin-red §2), para que si
// vuelven a la bandeja no lleven el ULID de la persona v1. Las personas del central llevan hash «central» o, con el
// verificador para entrar sin red, «central:scrypt:…».
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "../api";
import { crearClienteCentral } from "./cliente";
import { personaDelToken } from "./clientes";
import { encolarCentral, filaPublicacion, vaciarBandeja } from "./bandeja";

export interface Migrado {
  cliente_id: string;
  cuentas: number;
  publicaciones: number;
  metricas: number;
}

async function exigirSuperadmin(token: string): Promise<string> {
  const uid = personaDelToken(token);
  let r: { data: unknown; error: { message?: string } | null };
  try {
    r = await crearClienteCentral(token).from("persona").select("es_superadmin").eq("id", uid).maybeSingle();
  } catch (e) {
    r = { data: null, error: { message: (e as Error)?.message } };
  }
  if (r.error) {
    throw new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
      mensaje_en: "I can't reach the central server. Check the connection and try again.",
    });
  }
  if (!(r.data as { es_superadmin?: boolean } | null)?.es_superadmin) {
    throw new ErrorApiLocal("sin_permiso", "Solo el superadmin puede pasar una instalación v1 al servidor central.", 403, {
      mensaje_en: "Only the superadmin can move a v1 installation to the central server.",
    });
  }
  return uid;
}

/**
 * La marca de la v1: la indicada o, si no, la primera en la que alguien entró con la cuenta local de la v1 (tabla
 * `sesion`, que solo usa el modo local); si no hay ninguna, la primera creada. Las marcas locales de los clientes del
 * central (B3) nunca tienen filas en `sesion`.
 */
function marcaV1(db: Database.Database, marca_id?: string): { id: string; nombre: string; datos: Record<string, unknown> } {
  const f = (
    marca_id
      ? db.prepare("SELECT * FROM marca WHERE id = ? AND eliminado_en IS NULL").get(marca_id)
      : (db.prepare("SELECT * FROM marca WHERE eliminado_en IS NULL AND id IN (SELECT marca_id FROM sesion) ORDER BY creado_en, id LIMIT 1").get() ??
        db.prepare("SELECT * FROM marca WHERE eliminado_en IS NULL ORDER BY creado_en, id LIMIT 1").get())
  ) as Record<string, unknown> | undefined;
  if (!f) throw new ErrorApiLocal("no_encontrado", "No existe esa marca en este equipo.", 404, { mensaje_en: "That brand does not exist on this computer." });
  const datos: Record<string, unknown> = {};
  for (const k of ["tono", "cliente_ideal", "oferta", "competencia", "idioma_textos"]) if (f[k] !== null && f[k] !== undefined) datos[k] = f[k];
  return { id: f.id as string, nombre: f.nombre as string, datos };
}

// Solo las publicaciones de cuentas vivas: el central exige su cuenta, y las cuentas borradas no se suben (hallazgo 18).
const CUENTA_VIVA = "cuenta_social_id IN (SELECT id FROM cuenta_social WHERE marca_id = publicacion.marca_id AND eliminado_en IS NULL)";

export interface PreviaMigrado {
  /** ¿Hay en este equipo una cuenta local de la v1? (las del central llevan hash «central»). Si no, nada que pasar. */
  de_v1: boolean;
  marca: { id: string; nombre: string } | null;
  cuentas: number;
  publicaciones: number;
  metricas: number;
  /** Publicaciones vivas que no se suben porque su cuenta está borrada. */
  sin_cuenta: number;
}

/** V2-FR-005: lo que `migrarV1` subiría, sin encolar ni enviar nada. Solo el superadmin. */
export async function previaMigrarV1(db: Database.Database, token: string, opciones: { marca_id?: string } = {}): Promise<PreviaMigrado> {
  await exigirSuperadmin(token);
  const hayV1 = !!db.prepare("SELECT 1 FROM persona WHERE hash_contrasena NOT LIKE 'central%' LIMIT 1").get();
  let marca: { id: string; nombre: string };
  try {
    marca = marcaV1(db, opciones.marca_id);
  } catch (e) {
    if (e instanceof ErrorApiLocal && e.estado === 404 && !opciones.marca_id) return { de_v1: false, marca: null, cuentas: 0, publicaciones: 0, metricas: 0, sin_cuenta: 0 };
    throw e;
  }
  const n = (sql: string) => (db.prepare(sql).get(marca.id) as { n: number }).n;
  return {
    de_v1: hayV1,
    marca: { id: marca.id, nombre: marca.nombre },
    cuentas: n("SELECT COUNT(*) AS n FROM cuenta_social WHERE marca_id = ? AND eliminado_en IS NULL"),
    publicaciones: n(`SELECT COUNT(*) AS n FROM publicacion WHERE marca_id = ? AND eliminado_en IS NULL AND ${CUENTA_VIVA}`),
    metricas: n(
      `SELECT COUNT(*) AS n FROM metrica m JOIN publicacion ON publicacion.id = m.publicacion_id WHERE m.marca_id = ? AND m.eliminado_en IS NULL AND publicacion.eliminado_en IS NULL AND ${CUENTA_VIVA}`,
    ),
    sin_cuenta: n(`SELECT COUNT(*) AS n FROM publicacion WHERE marca_id = ? AND eliminado_en IS NULL AND NOT ${CUENTA_VIVA}`),
  };
}

export async function migrarV1(db: Database.Database, token: string, opciones: { marca_id?: string } = {}): Promise<Migrado> {
  const uid = await exigirSuperadmin(token);
  const marca = marcaV1(db, opciones.marca_id);
  // En orden: cliente → cuentas → publicaciones → métricas (la bandeja envía por orden de llegada).
  encolarCentral(db, "cliente", { id: marca.id, nombre: marca.nombre, logo_url: null, datos_marca: marca.datos });
  const cuentas = db
    .prepare("SELECT id, red, usuario, zernio_cuenta_id FROM cuenta_social WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY id")
    .all(marca.id) as { id: string; red: string; usuario: string; zernio_cuenta_id: string | null }[];
  for (const c of cuentas) {
    encolarCentral(db, "cuenta_social", { id: c.id, cliente_id: marca.id, red: c.red, usuario: c.usuario, clipper_id: null, compartida: false, ubicacion: null, zernio_cuenta_id: c.zernio_cuenta_id });
  }
  // La persona v1 es quien migra: en local, sus publicaciones de esta marca pasan a la persona del central (mismo uid).
  if (db.prepare("SELECT 1 FROM persona WHERE id = ?").get(uid)) {
    db.prepare(
      "UPDATE publicacion SET persona_id = ? WHERE marca_id = ? AND persona_id IN (SELECT id FROM persona WHERE hash_contrasena NOT LIKE 'central%')",
    ).run(uid, marca.id);
  }
  const pubs = db.prepare(`SELECT id FROM publicacion WHERE marca_id = ? AND eliminado_en IS NULL AND ${CUENTA_VIVA} ORDER BY id`).all(marca.id) as { id: string }[];
  for (const p of pubs) encolarCentral(db, "publicacion", { ...filaPublicacion(db, p.id)!, persona_id: uid });
  const metricas = db
    .prepare(
      `SELECT m.id, m.publicacion_id, m.leida_en, m.vistas, m.likes, m.comentarios, m.compartidos, m.guardados, m.retencion
         FROM metrica m JOIN publicacion ON publicacion.id = m.publicacion_id
        WHERE m.marca_id = ? AND m.eliminado_en IS NULL AND publicacion.eliminado_en IS NULL AND ${CUENTA_VIVA} ORDER BY m.id`,
    )
    .all(marca.id) as Record<string, number | string | null>[];
  for (const m of metricas) {
    encolarCentral(db, "metrica", {
      id: m.id,
      publicacion_id: m.publicacion_id,
      leida_en: m.leida_en,
      vistas: m.vistas ?? 0,
      likes: m.likes ?? 0,
      comentarios: m.comentarios ?? 0,
      compartidos: m.compartidos ?? 0,
      guardados: m.guardados,
      retencion: m.retencion,
    });
  }
  // Lo que no se envíe ahora (sin red, rechazo) se queda en la bandeja y lo reintenta la pasada de fondo.
  await vaciarBandeja(db, token);
  return { cliente_id: marca.id, cuentas: cuentas.length, publicaciones: pubs.length, metricas: metricas.length };
}
