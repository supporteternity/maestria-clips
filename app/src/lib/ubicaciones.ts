// Ubicaciones (regla 20, FR-010 y FR-023): la de la marca para todas las cuentas o una propia por cuenta.
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";

export interface Ubicacion {
  id: string;
  ciudad: string;
  estado: string | null;
  pais: string;
  codigo: string | null;
  /** Opcionales (diseño 2026-12-19): sin ellas, el vídeo se publica sin GPS en los metadatos. */
  latitud: number | null;
  longitud: number | null;
}

const COLUMNAS = "id, ciudad, estado, pais, codigo, latitud, longitud";

/** S1-4: solo las del cliente (marca): con varios clientes en el mismo equipo, uno no ve ni usa las de otro. */
export function listarUbicaciones(db: Database.Database, marca_id: string): Ubicacion[] {
  return db.prepare(`SELECT ${COLUMNAS} FROM ubicacion WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en, id`).all(marca_id) as Ubicacion[];
}

/** Saltos de línea y caracteres de control: estos textos acaban como argumentos de adaptar.sh (kit de carruseles). */
export const CONTROL = /[\u0000-\u001f\u007f]/;

function textoValido(v: unknown, max: number, obligatorio: boolean): string | null | undefined {
  if (v === undefined || v === null || (typeof v === "string" && !v.trim() && !obligatorio)) return obligatorio ? undefined : null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t && t.length <= max && !CONTROL.test(t) ? t : undefined;
}

const numero = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;

/** Crea una ubicación de la marca (`ubicacion.marca_id`, migración 0005) con la persona que la crea (`persona_id`, 0018, FR-040). */
export function crearUbicacion(db: Database.Database, ids: { marca_id: string; persona_id: string }, datos: Record<string, unknown>): Ubicacion {
  const ciudad = textoValido(datos.ciudad, 80, true);
  const pais = textoValido(datos.pais, 80, true);
  const estado = textoValido(datos.estado, 80, false);
  const codigo = textoValido(datos.codigo, 20, false);
  if (!ciudad || !pais || estado === undefined || codigo === undefined) {
    throw new ErrorApiLocal("datos_invalidos", "Escribe la ciudad y el país (hasta 80 caracteres); el estado hasta 80 y el código hasta 20.", 400, {
      mensaje_en: "Type the city and the country (up to 80 characters); the state up to 80 and the code up to 20.",
    });
  }
  const sinCoordenadas = (datos.latitud === undefined || datos.latitud === null) && (datos.longitud === undefined || datos.longitud === null);
  if (!sinCoordenadas && (!numero(datos.latitud, -90, 90) || !numero(datos.longitud, -180, 180))) {
    throw new ErrorApiLocal("datos_invalidos", "La latitud va de -90 a 90 y la longitud de -180 a 180 (o deja las dos vacías).", 400, {
      mensaje_en: "Latitude goes from -90 to 90 and longitude from -180 to 180 (or leave both empty).",
    });
  }
  const id = nuevoId();
  const ahora = ahoraIso();
  db.prepare(
    "INSERT INTO ubicacion (id, marca_id, persona_id, ciudad, estado, pais, codigo, latitud, longitud, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, ids.marca_id, ids.persona_id, ciudad, estado, pais, codigo, sinCoordenadas ? null : datos.latitud, sinCoordenadas ? null : datos.longitud, ahora, ahora);
  return db.prepare(`SELECT ${COLUMNAS} FROM ubicacion WHERE id = ?`).get(id) as Ubicacion;
}

/** ¿Existe y es de ese cliente? Sin `marca_id`, de cualquiera: solo para la ubicación global del superadmin (pagos.ts). */
export function existeUbicacion(db: Database.Database, id: unknown, marca_id?: string): id is string {
  if (typeof id !== "string") return false;
  return marca_id === undefined
    ? !!db.prepare("SELECT 1 FROM ubicacion WHERE id = ? AND eliminado_en IS NULL").get(id)
    : !!db.prepare("SELECT 1 FROM ubicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id);
}

/**
 * La ubicación que se escribe al publicar en una cuenta: la suya o, si no tiene, la de la marca. Solo se escriben las
 * coordenadas (GPS en los metadatos): una ubicación sin ellas cuenta como ninguna y el vídeo sale sin GPS, sin fallar.
 */
export function ubicacionParaCuenta(db: Database.Database, marca_id: string, cuenta_id: string): Ubicacion | null {
  const fila = db
    .prepare(
      `SELECT COALESCE(c.ubicacion_id, m.ubicacion_defecto_id) AS id
         FROM cuenta_social c JOIN marca m ON m.id = c.marca_id
        WHERE c.id = ? AND c.marca_id = ?`,
    )
    .get(cuenta_id, marca_id) as { id: string | null } | undefined;
  if (!fila?.id) return null;
  const u = db.prepare(`SELECT ${COLUMNAS} FROM ubicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL`).get(fila.id, marca_id) as Ubicacion | undefined;
  return u && u.latitud !== null && u.longitud !== null ? u : null;
}

/**
 * Prueba real 20-dic: quita una ubicación del cliente (borrado suave). Las cuentas que la usaban y la marca se quedan sin
 * ella: la cuenta pasa a la de la marca y, si tampoco hay, el vídeo sale sin GPS. 404 si no existe, ya se quitó o es de otro.
 */
export function borrarUbicacion(db: Database.Database, marca_id: string, id: string): Ubicacion {
  const u = db.prepare(`SELECT ${COLUMNAS} FROM ubicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL`).get(id, marca_id) as Ubicacion | undefined;
  if (!u) throw new ErrorApiLocal("no_encontrado", "No existe esa ubicación.", 404, { mensaje_en: "That location does not exist." });
  const ahora = ahoraIso();
  db.transaction(() => {
    db.prepare("UPDATE ubicacion SET eliminado_en = ?, actualizado_en = ? WHERE id = ?").run(ahora, ahora, id);
    db.prepare("UPDATE cuenta_social SET ubicacion_id = NULL, actualizado_en = ? WHERE ubicacion_id = ? AND marca_id = ?").run(ahora, id, marca_id);
    db.prepare("UPDATE marca SET ubicacion_defecto_id = NULL, actualizado_en = ? WHERE ubicacion_defecto_id = ? AND id = ?").run(ahora, id, marca_id);
  })();
  return u;
}
