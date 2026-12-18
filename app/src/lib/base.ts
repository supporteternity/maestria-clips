// Conexión única a SQLite (datos/maestria.db). Cada conexión activa las claves foráneas.
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { aplicarMigraciones } from "./migraciones";
import { recuperarTrasCierre } from "./cola";
import { carpetaDatosPorDefecto } from "@/integraciones/comun/plataforma";

// D3-1: instrumentation.ts se empaqueta aparte de las rutas y carga su propia copia de este módulo. La base vive en
// globalThis (como el lector horario) para que haya una sola por proceso y recuperarTrasCierre corra una sola vez.
const CLAVE_BASE = Symbol.for("mclips.base");
type GlobalBase = typeof globalThis & { [CLAVE_BASE]?: Database.Database | null };
const g = globalThis as GlobalBase;

/**
 * Carpeta de datos de la persona. Nunca se sube a git. MCLIPS_DATOS permite moverla a otro disco (FR-039). Sin ella:
 * <cwd>/../datos y, en Windows, %LOCALAPPDATA%\MaestriaClips (F10).
 */
export function carpetaDatos(): string {
  return process.env.MCLIPS_DATOS || carpetaDatosPorDefecto();
}

/**
 * Sin MCLIPS_MIGRACIONES: sube desde `desde` (hasta 8 niveles) buscando <repo>/migraciones con algún .sql.
 * Así arranca también compilada (next start/standalone) dentro del repo. Si no la encuentra, <desde>/../migraciones.
 */
export function buscarMigraciones(desde: string): string {
  let dir = path.resolve(desde);
  for (let i = 0; i < 8; i++) {
    const candidata = path.join(dir, "migraciones");
    try {
      if (fs.readdirSync(candidata).some((f) => f.endsWith(".sql"))) return candidata;
    } catch {
      /* no existe: seguir subiendo */
    }
    const arriba = path.dirname(dir);
    if (arriba === dir) break;
    dir = arriba;
  }
  return path.resolve(desde, "..", "migraciones");
}

export function carpetaMigraciones(): string {
  return process.env.MCLIPS_MIGRACIONES || buscarMigraciones(process.cwd());
}

export function abrirBase(ruta: string): Database.Database {
  const db = new Database(ruta);
  db.pragma("foreign_keys = ON");
  if (ruta !== ":memory:") db.pragma("journal_mode = WAL");
  return db;
}

/** Devuelve la base de la app. La primera vez la crea, aplica migraciones, cierra los trabajos que quedaron a medias y arranca los que quedaron en cola. */
export function obtenerBase(): Database.Database {
  const ya = g[CLAVE_BASE];
  if (ya) return ya;
  const carpeta = carpetaDatos();
  fs.mkdirSync(carpeta, { recursive: true });
  const db = abrirBase(path.join(carpeta, "maestria.db"));
  aplicarMigraciones(db, carpetaMigraciones());
  recuperarTrasCierre(db);
  g[CLAVE_BASE] = db;
  // FR-041 (H4): lo que quedó «en_cola» al cerrar arranca ya, sin esperar a que se encole otro trabajo.
  // Import dinámico: lib/trabajos.ts importa (por los motores) este archivo.
  void import("./trabajos")
    .then(({ colaDeLaApp }) => {
      if (g[CLAVE_BASE] === db) colaDeLaApp(db).despachar();
    })
    .catch((e) => console.error("No pude arrancar la cola al abrir:", e));
  return db;
}

/** Solo para pruebas: sustituye la base de la app. */
export function fijarBase(db: Database.Database | null): void {
  g[CLAVE_BASE] = db;
}
