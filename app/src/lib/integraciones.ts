// Puente entre los errores de los clientes externos y la API local: mensaje en español, error en Logs y sin claves.
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { registrarError } from "./registro";
import { ErrorIntegracion } from "@/integraciones/comun/http";
import { nuevoId } from "./ulid";
import { ahoraIso, mesLocal } from "./fechas";

/** Apunta en credito_gasto un gasto de ScrapeCreators ANTES de pedir. Devuelve cómo quitarlo si al final no se cobró. */
export function apuntarGastoScrapeCreators(db: Database.Database, ids: { marca_id: string; persona_id: string }, creditos: number, referencia: string, mes = mesLocal(new Date())): () => void {
  const id = nuevoId();
  const t = ahoraIso();
  db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, referencia, creado_en, actualizado_en) VALUES (?, ?, ?, 'scrapecreators', ?, ?, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, creditos, mes, referencia, t, t,
  );
  return () => void db.prepare("DELETE FROM credito_gasto WHERE id = ?").run(id);
}

export async function conIntegracion<T>(db: Database.Database, ids: { marca_id: string; persona_id: string }, sitio: string, tarea: () => Promise<T>): Promise<T> {
  try {
    return await tarea();
  } catch (e) {
    if (e instanceof ErrorIntegracion) {
      registrarError(db, { ...ids, sitio, texto: `${e.codigo}${e.status ? ` (${e.status})` : ""}: ${e.detalle ?? e.message}` });
      throw new ErrorApiLocal(e.codigo, e.message, e.codigo === "sin_clave" ? 400 : e.codigo === "sin_conexion" ? 503 : 502, e.mensaje_en ? { mensaje_en: e.mensaje_en } : {}); // regla 22: sin red → 503
    }
    throw e;
  }
}
