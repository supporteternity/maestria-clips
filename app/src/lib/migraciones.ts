// Ejecutor de migraciones: aplica migraciones/NNNN_nombre.sql en orden y anota cada una en la tabla `migracion`.
// La migración no se anota a sí misma (data-model.md, cambios F0): lo hace este ejecutor.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { nuevoId } from "./ulid";
import { ahoraIso } from "./fechas";

const PATRON = /^\d{4}_[a-z0-9_]+\.sql$/i;
// Una migración que reconstruye una tabla referenciada por otras (SQLite no cambia un CHECK en su sitio) lo pide con esta línea
// de comentario: se desactivan las claves foráneas FUERA de la transacción (dentro no se puede), y antes de confirmar se comprueban todas.
const SIN_CLAVES_FORANEAS = /^--\s*mclips:\s*sin-claves-foraneas\s*$/m;

function aplicadas(db: Database.Database): Set<string> {
  const existe = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='migracion'").get();
  if (!existe) return new Set();
  const filas = db.prepare("SELECT nombre FROM migracion WHERE eliminado_en IS NULL").all() as { nombre: string }[];
  return new Set(filas.map((f) => f.nombre));
}

function archivosDeMigracion(carpeta: string): string[] {
  return fs
    .readdirSync(carpeta)
    .filter((f) => PATRON.test(f))
    .sort();
}

/** B5: las migraciones que faltan por aplicar, sin aplicar nada (medir con la app cerrada no migra). */
export function migracionesPendientes(db: Database.Database, carpeta: string): string[] {
  const hechas = aplicadas(db);
  return archivosDeMigracion(carpeta).filter((f) => !hechas.has(f));
}

/** Aplica las migraciones pendientes. Cada una va en su propia transacción: si falla, se deshace y se detiene. */
export function aplicarMigraciones(db: Database.Database, carpeta: string): string[] {
  const archivos = archivosDeMigracion(carpeta);
  const hechas = aplicadas(db);
  const nuevas: string[] = [];
  for (const archivo of archivos) {
    if (hechas.has(archivo)) continue;
    const sql = fs.readFileSync(path.join(carpeta, archivo), "utf8");
    const sinClaves = SIN_CLAVES_FORANEAS.test(sql);
    const aplicar = db.transaction(() => {
      db.exec(sql);
      if (sinClaves) {
        const rotas = db.pragma("foreign_key_check") as { table: string }[];
        if (rotas.length) throw new Error(`quedan claves foráneas rotas tras la migración (tabla ${rotas[0].table}); se ha deshecho entera`);
      }
      const ahora = ahoraIso();
      db.prepare("INSERT INTO migracion (id, nombre, creado_en, actualizado_en) VALUES (?, ?, ?, ?)").run(
        nuevoId(),
        archivo,
        ahora,
        ahora,
      );
    });
    if (sinClaves) db.pragma("foreign_keys = OFF");
    try {
      aplicar();
    } catch (e) {
      throw new Error(`No se pudo aplicar la migración ${archivo}: ${(e as Error).message}`);
    } finally {
      if (sinClaves) db.pragma("foreign_keys = ON");
    }
    nuevas.push(archivo);
  }
  return nuevas;
}
