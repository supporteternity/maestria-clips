// F10 · Windows: lo que cambia según el sistema, en funciones puras (plataforma y entorno inyectables) para probarlo en
// este Mac. En macOS y Linux todo queda como estaba; solo en Windows (process.platform === "win32") cambia algo.
// [sin probar en un PC real]
import path from "node:path";

export type Entorno = Record<string, string | undefined>;

export interface OpcionesPlataforma {
  plataforma?: NodeJS.Platform;
  entorno?: Entorno;
}

export const esWindows = (plataforma: NodeJS.Platform = process.platform) => plataforma === "win32";

/** El Python de los motores: MCLIPS_PYTHON; si no, «python» en Windows (allí no hay python3) y «python3» en los demás. */
export function programaPython(o: OpcionesPlataforma = {}): string {
  const entorno = o.entorno ?? process.env;
  return entorno.MCLIPS_PYTHON || (esWindows(o.plataforma) ? "python" : "python3");
}

/** La carpeta personal: HOME o, en Windows, USERPROFILE (allí HOME no suele estar). Vacía si no hay ninguna. */
export function carpetaPersonal(o: OpcionesPlataforma = {}): string {
  const entorno = o.entorno ?? process.env;
  const home = entorno.HOME?.trim();
  if (home) return home;
  return esWindows(o.plataforma) ? (entorno.USERPROFILE?.trim() ?? "") : "";
}

/**
 * Carpeta de datos cuando no hay MCLIPS_DATOS: en Windows %LOCALAPPDATA%\MaestriaClips (como los scripts de windows/);
 * en los demás, <cwd>/../datos (como siempre).
 */
export function carpetaDatosPorDefecto(o: OpcionesPlataforma & { cwd?: string } = {}): string {
  const entorno = o.entorno ?? process.env;
  const cwd = o.cwd ?? process.cwd();
  if (esWindows(o.plataforma) && entorno.LOCALAPPDATA) return path.win32.join(entorno.LOCALAPPDATA, "MaestriaClips");
  return (esWindows(o.plataforma) ? path.win32 : path).resolve(cwd, "..", "datos");
}

/** Variable de entorno sin mirar mayúsculas (en Windows es «Path», «PATH» o «path» según quién la puso). */
function variable(entorno: Entorno, nombre: string): string | undefined {
  const clave = Object.keys(entorno).find((k) => k.toUpperCase() === nombre);
  return clave ? entorno[clave] : undefined;
}

/**
 * Windows: la ruta completa de un programa del PATH probando las extensiones de PATHEXT (claude → claude.exe o
 * claude.cmd). Si ya trae carpeta o extensión, tal cual. null si no está.
 */
export function buscarEnPathWindows(programa: string, entorno: Entorno, existe: (ruta: string) => boolean): string | null {
  const extensiones = path.win32.extname(programa)
    ? [""]
    : (variable(entorno, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean).map((e) => e.toLowerCase());
  const carpetas = /[\\/]/.test(programa) ? [""] : (variable(entorno, "PATH") ?? "").split(";").map((c) => c.trim().replace(/^"(.*)"$/, "$1")).filter(Boolean);
  for (const carpeta of carpetas) {
    const base = carpeta ? path.win32.join(carpeta, programa) : programa;
    for (const ext of extensiones) if (existe(base + ext)) return base + ext;
  }
  return null;
}

// cmd.exe: los mismos escapes que cross-spawn (lo que usa npm) para pasar argumentos a un .cmd sin que cmd los interprete.
const META_CMD = /([()\][%!^"`<>&|;, *?])/g;
const escaparOrdenCmd = (s: string) => s.replace(META_CMD, "^$1");
function escaparArgumentoCmd(arg: string): string {
  let a = arg.replace(/(?=(\\+?)?)\1"/g, '$1$1\\"');
  a = a.replace(/(?=(\\+?)?)\1$/, "$1$1");
  a = `"${a}"`;
  // Dos veces: el .cmd de npm vuelve a pasar los argumentos por cmd al llamar a node.
  return a.replace(META_CMD, "^$1").replace(META_CMD, "^$1");
}

export interface Lanzamiento {
  archivo: string;
  args: string[];
  /** Solo en Windows con un .cmd/.bat: los argumentos ya van escapados para cmd.exe. */
  windowsVerbatimArguments?: boolean;
}

/**
 * Cómo lanzar un programa sin shell. En macOS/Linux, tal cual. En Windows, los programas de npm (claude.cmd,
 * codex.cmd, npx.cmd) no se pueden lanzar sin shell: se lanzan con «cmd.exe /d /s /c» y los argumentos escapados.
 * Un argumento con saltos de línea no pasa por cmd.exe: [sin probar en un PC real] con un .cmd y un prompt largo.
 */
export function comoLanzar(programa: string, args: string[], o: OpcionesPlataforma & { existe?: (ruta: string) => boolean } = {}): Lanzamiento {
  if (!esWindows(o.plataforma)) return { archivo: programa, args };
  const entorno = o.entorno ?? process.env;
  const existe = o.existe ?? (() => false);
  const ruta = buscarEnPathWindows(programa, entorno, existe) ?? programa;
  if (!/\.(cmd|bat)$/i.test(ruta)) return { archivo: ruta, args };
  const linea = [escaparOrdenCmd(path.win32.normalize(ruta)), ...args.map(escaparArgumentoCmd)].join(" ");
  return { archivo: variable(entorno, "COMSPEC") || "cmd.exe", args: ["/d", "/s", "/c", `"${linea}"`], windowsVerbatimArguments: true };
}

/** Windows no tiene grupos de procesos: el árbol entero se para con «taskkill /T /F». null en los demás (process.kill(-pid)). */
export function ordenParaPararArbol(pid: number, plataforma: NodeJS.Platform = process.platform): { archivo: string; args: string[] } | null {
  if (!esWindows(plataforma)) return null;
  return { archivo: "taskkill", args: ["/pid", String(pid), "/T", "/F"] };
}
