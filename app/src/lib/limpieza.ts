// H42 · limpieza a petición de archivos que nada borra (ediciones huérfanas, trabajos fallidos o sin fila, versiones borradas, papelera de carruseles).
// Nunca automática: GET /api/sistema/limpieza simula y POST con confirmar:true borra. Solo entra lo que es seguro sin duda:
//   1. ediciones/<id>/ que no nombra NINGUNA fila (trabajo en cualquier estado, clip, versión…) y con más de 24 h.
//   2. trabajos/<id>/ de trabajos `fallido` con más de 7 días, o de ids sin fila (con más de 24 h), si nada más los nombra.
//   3. Archivos de versiones borradas (eliminado_en) que no usan ninguna publicación no borrada, ninguna versión viva,
//      ningún clip vivo ni ningún trabajo en cola o en curso. Solo dentro de trabajos/ o versiones/.
//   4. Lo de la papelera del kit de carruseles (carruseles/_papelera/<carrusel>_<fecha>/, carrusel.sh al cerrar) con más de
//      30 días: el kit lo aparta en vez de borrarlo y nada lo vuelve a leer.
// «Nombrar» = el id aparece como palabra (separada por lo que no es letra o número) en cualquier valor de texto de la base,
// salvo los registros (actividad, error_app), las sesiones, las migraciones, metrica, credito_gasto y bandeja_central. Si no se puede demostrar que no se usa, no entra.
// Nada fuera de carpetaDatos(), nunca brutos/, estilos/, modelos/ ni la base, y no se siguen enlaces simbólicos.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { carpetaDatos } from "./base";
import { tamanoCarpeta } from "./sistema";

export const HUERFANA_MIN_MS = 24 * 60 * 60_000; // decisión mía: lo recién creado puede estar naciendo
export const FALLIDO_MIN_MS = 7 * 24 * 60 * 60_000;
export const PAPELERA_MIN_MS = 30 * 24 * 60 * 60_000;

const ID = /^[0-9A-Za-z]+$/;
// L9: tampoco las que solo guardan cifras, ids de fila y copias para el central (metrica crece sin tope y congelaba la app).
const TABLAS_QUE_NO_CUENTAN = new Set(["actividad", "error_app", "sesion", "migracion", "metrica", "credito_gasto", "bandeja_central", "sesion_central"]);
const RAICES_DE_VERSIONES = new Set(["trabajos", "versiones"]);
const NUNCA = new Set(["brutos", "estilos", "modelos"]);

export type TipoLimpieza = "ediciones" | "trabajos" | "versiones" | "carruseles";

export interface ElementoLimpieza {
  ruta: string; // relativa a la carpeta de datos, con «/»
  bytes: number;
  motivo: "edicion_huerfana" | "trabajo_fallido" | "trabajo_sin_fila" | "version_borrada" | "papelera_carrusel";
}

export interface GrupoLimpieza {
  elementos: ElementoLimpieza[];
  bytes: number;
}

export interface PlanLimpieza {
  simulacion: boolean;
  por_tipo: Record<TipoLimpieza, GrupoLimpieza>;
  total_elementos: number;
  total_bytes: number;
}

export interface ResultadoLimpieza extends PlanLimpieza {
  borrados: ElementoLimpieza[];
  liberados_bytes: number;
  fallos: { ruta: string; error: string }[];
}

/** Raíz real (sin enlaces) de la carpeta de datos; null si no existe. */
function raizReal(): string | null {
  try {
    return fs.realpathSync(path.resolve(carpetaDatos()));
  } catch {
    return null;
  }
}

/**
 * ¿Se puede borrar `abs` sin salir de datos? Tiene que estar dentro de la raíz real, no ser un enlace, que toda la cadena
 * de carpetas hasta él sea real (realpath igual a la ruta) y no caer en brutos/, estilos/, modelos/ ni en la base.
 */
export function borrableEnDatos(raiz: string, abs: string): boolean {
  const resuelta = path.resolve(abs);
  if (!resuelta.startsWith(raiz + path.sep)) return false;
  const partes = path.relative(raiz, resuelta).split(path.sep);
  if (partes.length < 2 || partes.some((p) => p === ".." || p === "") || NUNCA.has(partes[0]) || partes[0].startsWith("maestria.db")) return false;
  try {
    if (fs.lstatSync(resuelta).isSymbolicLink()) return false;
    return fs.realpathSync(resuelta) === resuelta;
  } catch {
    return false;
  }
}

/** Palabras (letras y números seguidos) de cada valor de texto de la base; las de cada trabajo, aparte con su id. */
function referencias(db: Database.Database): { usado: (id: string, propio: string | null) => boolean } {
  const global = new Set<string>();
  const deTrabajos = new Map<string, Set<string>>();
  const palabras = (v: unknown): string[] => (typeof v === "string" ? v.split(/[^0-9A-Za-z]+/).filter(Boolean) : []);
  const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  for (const { name } of tablas) {
    if (TABLAS_QUE_NO_CUENTAN.has(name)) continue;
    const filas = db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}"`).all() as Record<string, unknown>[];
    for (const fila of filas) {
      if (name === "trabajo") {
        const propio = String(fila.id);
        for (const valor of Object.values(fila)) {
          for (const p of palabras(valor)) {
            let s = deTrabajos.get(p);
            if (!s) deTrabajos.set(p, (s = new Set()));
            s.add(propio);
          }
        }
      } else {
        for (const valor of Object.values(fila)) for (const p of palabras(valor)) global.add(p);
      }
    }
  }
  return {
    usado: (id, propio) => {
      if (global.has(id)) return true;
      const s = deTrabajos.get(id);
      return !!s && [...s].some((t) => t !== propio);
    },
  };
}

/** Carpetas hijas reales (no enlaces) con nombre de id de datos/<nombre>; vacío si datos/<nombre> no es una carpeta real. */
function carpetasConId(raiz: string, nombre: string): { id: string; abs: string; mtimeMs: number }[] {
  const dir = path.join(raiz, nombre);
  try {
    const st = fs.lstatSync(dir);
    if (!st.isDirectory() || fs.realpathSync(dir) !== dir) return [];
  } catch {
    return [];
  }
  const fuera: { id: string; abs: string; mtimeMs: number }[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.isSymbolicLink() || !ID.test(e.name)) continue;
    const abs = path.join(dir, e.name);
    try {
      fuera.push({ id: e.name, abs, mtimeMs: fs.lstatSync(abs).mtimeMs });
    } catch {
      /* desapareció */
    }
  }
  return fuera.sort((a, b) => a.id.localeCompare(b.id));
}

const relativa = (raiz: string, abs: string) => path.relative(raiz, abs).split(path.sep).join("/");

function grupo(elementos: ElementoLimpieza[]): GrupoLimpieza {
  return { elementos, bytes: elementos.reduce((s, e) => s + e.bytes, 0) };
}

/** Lo que se borraría ahora. No borra nada. */
export function planDeLimpieza(db: Database.Database, ahora: number = Date.now()): PlanLimpieza {
  const vacio = (): PlanLimpieza => ({ simulacion: true, por_tipo: { ediciones: grupo([]), trabajos: grupo([]), versiones: grupo([]), carruseles: grupo([]) }, total_elementos: 0, total_bytes: 0 });
  const raiz = raizReal();
  if (!raiz) return vacio();
  const refs = referencias(db);

  // 1. Ediciones que nada nombra.
  const ediciones: ElementoLimpieza[] = [];
  for (const c of carpetasConId(raiz, "ediciones")) {
    if (ahora - c.mtimeMs < HUERFANA_MIN_MS || refs.usado(c.id, null) || !borrableEnDatos(raiz, c.abs)) continue;
    ediciones.push({ ruta: relativa(raiz, c.abs), bytes: tamanoCarpeta(c.abs), motivo: "edicion_huerfana" });
  }

  // 2. Carpetas de trabajos fallidos antiguos o sin fila.
  const trabajos: ElementoLimpieza[] = [];
  const leerTrabajo = db.prepare("SELECT estado, actualizado_en FROM trabajo WHERE id = ?");
  for (const c of carpetasConId(raiz, "trabajos")) {
    const t = leerTrabajo.get(c.id) as { estado: string; actualizado_en: string } | undefined;
    let motivo: ElementoLimpieza["motivo"];
    if (t) {
      const cuando = Date.parse(t.actualizado_en);
      if (t.estado !== "fallido" || !Number.isFinite(cuando) || ahora - cuando < FALLIDO_MIN_MS) continue;
      motivo = "trabajo_fallido";
    } else {
      if (ahora - c.mtimeMs < HUERFANA_MIN_MS) continue;
      motivo = "trabajo_sin_fila";
    }
    if (refs.usado(c.id, t ? c.id : null) || !borrableEnDatos(raiz, c.abs)) continue;
    trabajos.push({ ruta: relativa(raiz, c.abs), bytes: tamanoCarpeta(c.abs), motivo });
  }

  // 3. Archivos de versiones borradas que nada vivo usa.
  const versiones: ElementoLimpieza[] = [];
  const filas = db
    .prepare(
      `SELECT DISTINCT v.ruta FROM version v
        WHERE v.eliminado_en IS NOT NULL AND v.ruta IS NOT NULL AND v.ruta <> ''
          AND NOT EXISTS (SELECT 1 FROM version v2 WHERE v2.ruta = v.ruta AND v2.eliminado_en IS NULL)
          AND NOT EXISTS (SELECT 1 FROM version v3 JOIN publicacion p ON p.version_id = v3.id WHERE v3.ruta = v.ruta AND p.eliminado_en IS NULL)
          AND NOT EXISTS (SELECT 1 FROM clip c WHERE c.ruta = v.ruta AND c.eliminado_en IS NULL)
        ORDER BY v.ruta`,
    )
    .all() as { ruta: string }[];
  const activos = (db.prepare("SELECT entrada_json FROM trabajo WHERE estado IN ('en_cola','en_curso')").all() as { entrada_json: string }[]).map((t) => t.entrada_json);
  const datos = path.resolve(carpetaDatos());
  for (const { ruta } of filas) {
    const abs = path.resolve(datos, ruta);
    if (!abs.startsWith(datos + path.sep)) continue;
    const absReal = path.join(raiz, path.relative(datos, abs));
    const rel = relativa(raiz, absReal);
    if (!RAICES_DE_VERSIONES.has(rel.split("/")[0]) || !borrableEnDatos(raiz, absReal)) continue;
    if (activos.some((e) => e.includes(rel) || e.includes(abs) || e.includes(absReal))) continue;
    let st: fs.Stats;
    try {
      st = fs.lstatSync(absReal);
    } catch {
      continue; // ya no está: nada que borrar
    }
    if (!st.isFile()) continue;
    versiones.push({ ruta: rel, bytes: st.size, motivo: "version_borrada" });
  }

  // 4. Papelera del kit de carruseles con más de 30 días.
  const carruseles: ElementoLimpieza[] = [];
  const papelera = path.join(raiz, "carruseles", "_papelera");
  let apartados: fs.Dirent[] = [];
  try {
    if (fs.realpathSync(papelera) === papelera) apartados = fs.readdirSync(papelera, { withFileTypes: true });
  } catch {
    /* sin papelera */
  }
  for (const e of apartados.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || e.isSymbolicLink()) continue;
    const abs = path.join(papelera, e.name);
    try {
      if (ahora - fs.lstatSync(abs).mtimeMs < PAPELERA_MIN_MS || !borrableEnDatos(raiz, abs)) continue;
    } catch {
      continue;
    }
    carruseles.push({ ruta: relativa(raiz, abs), bytes: tamanoCarpeta(abs), motivo: "papelera_carrusel" });
  }

  const por_tipo = { ediciones: grupo(ediciones), trabajos: grupo(trabajos), versiones: grupo(versiones), carruseles: grupo(carruseles) };
  const todos = [...ediciones, ...trabajos, ...versiones, ...carruseles];
  return { simulacion: true, por_tipo, total_elementos: todos.length, total_bytes: todos.reduce((s, e) => s + e.bytes, 0) };
}

/** Resumen de los fallos de una limpieza para Errores (un solo error): cuántos y el primero, con ruta y motivo. */
export function textoDeFallos(fallos: { ruta: string; error: string }[]): string {
  const [primero] = fallos;
  const cuantos = fallos.length === 1 ? "1 elemento" : `${fallos.length} elementos`;
  return `La limpieza no pudo borrar ${cuantos}. El primero: ${primero.ruta} (${primero.error}).`;
}

/** Recalcula el plan y borra lo que lista, comprobando cada ruta otra vez justo antes. */
export function ejecutarLimpieza(db: Database.Database, ahora: number = Date.now()): ResultadoLimpieza {
  const plan = planDeLimpieza(db, ahora);
  const raiz = raizReal();
  const borrados: ElementoLimpieza[] = [];
  const fallos: { ruta: string; error: string }[] = [];
  for (const tipo of ["ediciones", "trabajos", "versiones", "carruseles"] as const) {
    for (const e of plan.por_tipo[tipo].elementos) {
      const abs = raiz ? path.join(raiz, ...e.ruta.split("/")) : null;
      if (!raiz || !abs || !borrableEnDatos(raiz, abs)) {
        fallos.push({ ruta: e.ruta, error: "La ruta ya no es segura de borrar; no se toca." });
        continue;
      }
      try {
        if (tipo === "versiones") fs.unlinkSync(abs);
        else fs.rmSync(abs, { recursive: true }); // rmSync no sigue los enlaces de dentro: los quita como enlaces
        borrados.push(e);
      } catch (err) {
        fallos.push({ ruta: e.ruta, error: (err as Error)?.message || String(err) });
      }
    }
  }
  return { ...plan, simulacion: false, borrados, liberados_bytes: borrados.reduce((s, e) => s + e.bytes, 0), fallos };
}
