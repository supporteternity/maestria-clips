// B5 · Medir con la app cerrada: un LaunchAgent de macOS (com.maestriaclips.medir) lanza mac/medir.sh cada hora y este
// hace una pasada del lector (leerUnaPasada) con app/scripts/medir-una-vez.mjs. Patrón de openoutlier
// `mcp/launchd/install.sh` (MIT, solo la idea; ver LICENCIA-medir-cerrada.md). Diseño: 2026-12-21-b5-cadencia-metricas-design.md §6.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type Database from "better-sqlite3";
import { abrirBase, carpetaDatos, carpetaMigraciones } from "./base";
import { migracionesPendientes } from "./migraciones";
import { decidirArranque } from "./datos-de-prueba";
import { registrarError } from "./registro";

export const ETIQUETA = "com.maestriaclips.medir";
export const INTERVALO_S = 3600;

export type Ejecutar = (programa: string, args: string[]) => { codigo: number; salida: string };

export interface OpcionesPlist {
  raiz: string;
  datos: string;
  node: string;
  log: string;
  puerto?: string;
}

export interface EstadoMedicion {
  disponible: boolean;
  activo: boolean;
  plist: string;
  log: string;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const cadena = (s: string) => `<string>${xml(s)}</string>`;

/** El plist del LaunchAgent. Pura: todo entra por parámetro. */
export function generarPlist(o: OpcionesPlist): string {
  const entorno: [string, string][] = [
    ["MCLIPS_DATOS", o.datos],
    ["MCLIPS_NODE", o.node],
    ...(o.puerto ? ([["MCLIPS_PUERTO", o.puerto]] as [string, string][]) : []),
    ["PATH", `${path.dirname(o.node)}:/usr/bin:/bin:/usr/sbin:/sbin`],
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${cadena(ETIQUETA)}
  <key>ProgramArguments</key>
  <array>${cadena("/bin/zsh")}${cadena(path.join(o.raiz, "mac", "medir.sh"))}</array>
  <key>EnvironmentVariables</key>
  <dict>
${entorno.map(([k, v]) => `    <key>${k}</key>${cadena(v)}`).join("\n")}
  </dict>
  <key>StartInterval</key><integer>${INTERVALO_S}</integer>
  <key>RunAtLoad</key><false/>
  <key>ProcessType</key>${cadena("Background")}
  <key>StandardOutPath</key>${cadena(o.log)}
  <key>StandardErrorPath</key>${cadena(o.log)}
</dict>
</plist>
`;
}

export interface Entorno {
  home: string;
  ejecutar: Ejecutar;
  plataforma: NodeJS.Platform;
  uid: number;
}

const ejecutarReal: Ejecutar = (programa, args) => {
  const r = spawnSync(programa, args, { encoding: "utf8" });
  return { codigo: r.status ?? 1, salida: `${r.stdout ?? ""}${r.stderr ?? ""}` };
};

let inyectado: Partial<Entorno> | null = null;

/** Solo para pruebas: cambia home, launchctl, plataforma o uid. `null` vuelve a los reales. */
export function fijarEntornoMedicion(e: Partial<Entorno> | null): void {
  inyectado = e;
}

export function entornoMedicion(): Entorno {
  return {
    home: os.homedir(),
    ejecutar: ejecutarReal,
    plataforma: process.platform,
    uid: process.getuid?.() ?? 0,
    ...inyectado,
  };
}

const rutas = (home: string) => ({
  plist: path.join(home, "Library", "LaunchAgents", `${ETIQUETA}.plist`),
  log: path.join(home, "Library", "Logs", "MaestriaClips", "medir.log"),
});

export function estadoMedicion(e: Entorno = entornoMedicion()): EstadoMedicion {
  const r = rutas(e.home);
  const disponible = e.plataforma === "darwin";
  const activo = disponible && fs.existsSync(r.plist) && e.ejecutar("launchctl", ["print", `gui/${e.uid}/${ETIQUETA}`]).codigo === 0;
  return { disponible, activo, ...r };
}

/** Sube desde `desde` buscando la raíz que tiene mac/medir.sh (como buscarMigraciones). */
export function buscarRaiz(desde: string): string | null {
  let dir = path.resolve(desde);
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "mac", "medir.sh"))) return dir;
    const arriba = path.dirname(dir);
    if (arriba === dir) break;
    dir = arriba;
  }
  return null;
}

/** Escribe el plist y lo carga. Lanza si launchctl no lo acepta. */
export function instalarMedicion(o: { raiz: string; datos: string; node: string; puerto?: string }, e: Entorno = entornoMedicion()): EstadoMedicion {
  const r = rutas(e.home);
  fs.mkdirSync(path.dirname(r.log), { recursive: true });
  fs.mkdirSync(path.dirname(r.plist), { recursive: true });
  fs.writeFileSync(r.plist, generarPlist({ ...o, log: r.log }), { mode: 0o644 });
  fs.chmodSync(r.plist, 0o644);
  e.ejecutar("launchctl", ["bootout", `gui/${e.uid}/${ETIQUETA}`]); // si no estaba cargado falla: da igual
  const b = e.ejecutar("launchctl", ["bootstrap", `gui/${e.uid}`, r.plist]);
  if (b.codigo !== 0) throw new Error(`launchctl bootstrap salió con ${b.codigo}: ${b.salida.trim()}`);
  return estadoMedicion(e);
}

export function quitarMedicion(e: Entorno = entornoMedicion()): EstadoMedicion {
  const r = rutas(e.home);
  e.ejecutar("launchctl", ["bootout", `gui/${e.uid}/${ETIQUETA}`]); // si no estaba cargado falla: da igual
  fs.rmSync(r.plist, { force: true });
  return estadoMedicion(e);
}

/** La firma que exporta A desde lector-horario.ts (la inyecta el script, así este archivo no depende de A). */
export type LeerUnaPasada = (o: { db: () => Database.Database; donde: string; candado?: string }) => Promise<void>;

/** Una pasada con la app cerrada. Devuelve el código de salida del script (0 también cuando no toca medir). */
export async function medirUnaVez(o: {
  leer: LeerUnaPasada;
  entorno?: Record<string, string | undefined>;
  migraciones?: string;
  log?: (linea: string) => void;
}): Promise<number> {
  const log = o.log ?? ((l: string) => console.log(`${new Date().toISOString()} ${l}`));
  if (!decidirArranque(o.entorno ?? process.env).lector) {
    log("Datos de prueba: no se mide.");
    return 0;
  }
  const datos = carpetaDatos();
  const ruta = path.join(datos, "maestria.db");
  // Sin base no se crea una vacía: o la app nunca se abrió o la carpeta no está.
  if (!fs.existsSync(ruta)) {
    log(`No hay base en ${datos}: no se mide.`);
    return 0;
  }
  let db: Database.Database | null = null;
  try {
    db = abrirBase(ruta);
    if (migracionesPendientes(db, o.migraciones ?? carpetaMigraciones()).length) {
      log("Abre la app una vez para ponerla al día: hay migraciones pendientes. No se mide.");
      return 0;
    }
    const abierta = db;
    await o.leer({ db: () => abierta, donde: "app cerrada", candado: path.join(datos, "metricas.candado") });
    log("Pasada hecha.");
    return 0;
  } catch (e) {
    const texto = `No se pudieron leer las métricas con la app cerrada: ${(e as Error).message}`;
    log(texto);
    try {
      const ids = db?.prepare(
        "SELECT m.id AS marca_id, (SELECT id FROM persona WHERE eliminado_en IS NULL ORDER BY id LIMIT 1) AS persona_id FROM marca m WHERE m.eliminado_en IS NULL ORDER BY m.id LIMIT 1",
      ).get() as { marca_id: string; persona_id: string | null } | undefined;
      if (db && ids?.persona_id) registrarError(db, { marca_id: ids.marca_id, persona_id: ids.persona_id, sitio: "metricas.medir_cerrada", texto });
    } catch {
      /* ya está en el log */
    }
    return 1;
  } finally {
    db?.close();
  }
}
