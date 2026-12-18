// Requisitos del equipo (regla 35, caso límite «falta ffmpeg, Python u otro programa»): mira si están los programas que
// usan los motores y dice qué falta y cómo arreglarlo. Solo lectura: cada comprobación tarda como mucho 10 s y nunca
// instala ni descarga nada. La sesión de Claude no se mira aquí (eso es POST /api/conexiones/claude/probar, regla 34).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ejecutorReal, type Ejecutor, type ResultadoEjecucion } from "@/integraciones/comun/ejecutor";
import { carpetaDatos } from "./base";
import { buscarNavegador } from "./navegador";
import { esWindows, programaPython } from "@/integraciones/comun/plataforma";

export type IdRequisito = "ffmpeg" | "ffprobe" | "python" | "whisper" | "yt_dlp" | "claude" | "navegador" | "hyperframes";

export interface Requisito {
  id: IdRequisito;
  ok: boolean;
  /** La versión, o qué falta. */
  detalle: string;
  /** Regla 41: `detalle` en inglés. */
  detalle_en: string;
  /** Frase en español con la orden o el instalador; null si está bien. */
  como_arreglar: string | null;
}

export interface OpcionesRequisitos {
  ejecutor?: Ejecutor;
  /** ¿Existe este archivo? (para el modelo de Whisper). */
  existe?: (ruta: string) => boolean;
  /** Bytes de un archivo, o null si no se puede leer (para ver si el modelo de Whisper está entero). */
  tamano?: (ruta: string) => number | null;
  entorno?: Record<string, string | undefined>;
  /** Versiones de HyperFrames que hay en la caché de npx (por defecto se leen sus package.json). */
  versionesHyperframes?: () => string[];
  /** Sistema (por defecto, el de este equipo): en Windows el Python es «python». */
  plataforma?: NodeJS.Platform;
}

export const TIEMPO_MAXIMO_MS = 10_000;
const INSTALADOR = "Instalar Maestria Clips.command";
/** F10 · Windows: el instalador de windows/ y cómo instalar cada programa allí (los mismos textos que windows/comun.ps1). */
const INSTALADOR_WINDOWS = "Instalar Maestria Clips.cmd";
const ARREGLO_WINDOWS: Record<string, string> = {
  ffmpeg: "En PowerShell: winget install Gyan.FFmpeg (o descarga «release essentials» de https://www.gyan.dev/ffmpeg/builds/ y añade su carpeta bin al PATH)",
  "whisper-cpp": `Descarga whisper-bin-x64.zip de https://github.com/ggml-org/whisper.cpp/releases, descomprímelo y añade la carpeta al PATH; el modelo lo descarga «${INSTALADOR_WINDOWS}»`,
  "yt-dlp": "En PowerShell: winget install yt-dlp.yt-dlp (o descarga yt-dlp.exe de https://github.com/yt-dlp/yt-dlp/releases y ponlo en el PATH)",
};
const MODELO_WHISPER = "ggml-small.bin";
/** C7-2: lo que pesa ggml-small.bin entero (Hugging Face, x-linked-size; el mismo SHA-256 fija mac/instalar.sh). */
const BYTES_MODELO_WHISPER = 487_601_967;
/** La versión que lanzan los motores (motores/comun/titulo.py y el kit de reelkit), siempre sin red. */
export const VERSION_HYPERFRAMES = "0.10.10";
/** Los paquetes de Python que importan los motores (motores/requirements.txt). */
const PAQUETES_PYTHON = ["jsonschema", "numpy", "cv2"];

let ejecutorInyectado: Ejecutor | null = null;

/** Solo para pruebas: cambia el ejecutor que usa GET /api/sistema/requisitos. `null` lo devuelve al real. */
export function fijarEjecutorRequisitos(e: Ejecutor | null): void {
  ejecutorInyectado = e;
}

const existeArchivo = (ruta: string) => {
  try {
    return fs.statSync(ruta).isFile();
  } catch {
    return false;
  }
};

const tamanoArchivo = (ruta: string) => {
  try {
    return fs.statSync(ruta).size;
  } catch {
    return null;
  }
};

const bien = (id: IdRequisito, detalle: string, detalle_en: string): Requisito => ({ id, ok: true, detalle, detalle_en, como_arreglar: null });
const mal = (id: IdRequisito, detalle: string, detalle_en: string, como_arreglar: string): Requisito => ({ id, ok: false, detalle, detalle_en, como_arreglar });

/** Si el programa no está o no respondió, el requisito que toca; si no, null. */
function noResponde(id: IdRequisito, nombre: string, r: ResultadoEjecucion, arreglo: string): Requisito | null {
  if (r.fallo === "no_instalado") return mal(id, `${nombre} no está instalado (no se encuentra en este equipo).`, `${nombre} is not installed (it cannot be found on this computer).`, arreglo);
  if (r.fallo === "tiempo") return mal(id, `${nombre} no respondió en ${TIEMPO_MAXIMO_MS / 1000} s.`, `${nombre} did not respond in ${TIEMPO_MAXIMO_MS / 1000} s.`, `Vuelve a comprobarlo. Si sigue igual, ${arreglo.charAt(0).toLowerCase()}${arreglo.slice(1)}`);
  return null;
}

const primeraLinea = (s: string) => (s.split("\n").map((l) => l.trim()).find(Boolean) ?? "").slice(0, 120);

/** Dónde busca el motor de transcripción el modelo (motores/transcribir/ejecutar.py, buscar_modelo). */
function candidatosModelo(entorno: Record<string, string | undefined>): string[] {
  if (entorno.MCLIPS_WHISPER_MODELO) return [entorno.MCLIPS_WHISPER_MODELO];
  const lista: string[] = [];
  if (entorno.MCLIPS_WHISPER_MODELOS) lista.push(path.join(entorno.MCLIPS_WHISPER_MODELOS, MODELO_WHISPER));
  lista.push(path.join(entorno.MCLIPS_DATOS || carpetaDatos(), "modelos", MODELO_WHISPER));
  lista.push(path.join(os.homedir(), ".cache", "hyperframes", "whisper", "models", MODELO_WHISPER));
  return lista;
}

/** La caché de npm: npm_config_cache; si no, ~/.npm y, en Windows, %LOCALAPPDATA%\npm-cache (donde la deja npm allí). */
export function cacheNpm(entorno: Record<string, string | undefined>, plataforma: NodeJS.Platform = process.platform, home: string = os.homedir()): string {
  if (entorno.npm_config_cache) return entorno.npm_config_cache;
  if (esWindows(plataforma)) return path.win32.join(entorno.LOCALAPPDATA || path.win32.join(home, "AppData", "Local"), "npm-cache");
  return path.join(home, ".npm");
}

/** Versiones de HyperFrames en la caché de npx (<caché de npm>/_npx/<carpeta>/node_modules/hyperframes). Solo lee. */
function versionesEnCacheNpx(entorno: Record<string, string | undefined>, plataforma?: NodeJS.Platform): string[] {
  const npx = path.join(cacheNpm(entorno, plataforma), "_npx");
  let dirs: string[];
  try {
    dirs = fs.readdirSync(npx);
  } catch {
    return [];
  }
  const versiones: string[] = [];
  for (const d of dirs) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(npx, d, "node_modules", "hyperframes", "package.json"), "utf8")) as { version?: unknown };
      if (typeof pkg.version === "string") versiones.push(pkg.version);
    } catch {
      // esa carpeta de npx no tiene HyperFrames
    }
  }
  return versiones;
}

export async function comprobarRequisitos(o: OpcionesRequisitos = {}): Promise<Requisito[]> {
  const ejecutor = o.ejecutor ?? ejecutorInyectado ?? ejecutorReal;
  const existe = o.existe ?? existeArchivo;
  const tamano = o.tamano ?? tamanoArchivo;
  const entorno = o.entorno ?? process.env;
  const correr = (programa: string, args: string[]) => ejecutor(programa, args, { timeoutMs: TIEMPO_MAXIMO_MS });
  const windows = esWindows(o.plataforma);
  const instalador = windows ? INSTALADOR_WINDOWS : INSTALADOR;
  const conBrew = (paquete: string) => (windows ? `${ARREGLO_WINDOWS[paquete]}.` : `Ejecuta «${INSTALADOR}» o, en Terminal: brew install ${paquete}`);

  async function ffmpeg(id: "ffmpeg" | "ffprobe"): Promise<Requisito> {
    const r = await correr(id, ["-version"]);
    const falla = noResponde(id, id, r, conBrew("ffmpeg"));
    if (falla) return falla;
    if (r.codigo !== 0) {
      return mal(id, `${id} no funciona: ${primeraLinea(r.salida) || `salió con ${r.codigo}`}`, `${id} does not work: ${primeraLinea(r.salida) || `exited with ${r.codigo}`}`, conBrew("ffmpeg"));
    }
    const version = `${id} ${/version (\S+)/.exec(r.salida)?.[1] ?? primeraLinea(r.salida)}`;
    return bien(id, version, version);
  }

  async function python(): Promise<Requisito> {
    const programa = programaPython({ entorno, plataforma: o.plataforma });
    const arreglo = windows
      ? `Instala Python 3 de https://www.python.org/downloads/windows/ (marca «Add python.exe to PATH») y ejecuta «${INSTALADOR_WINDOWS}»: prepara Python y los paquetes de los motores (en .venv\\).`
      : `Ejecuta «${INSTALADOR}»: prepara Python y los paquetes de los motores (en .venv/).`;
    const v = await correr(programa, ["--version"]);
    const falla = noResponde("python", `Python (${programa})`, v, arreglo);
    if (falla) return falla;
    if (v.codigo !== 0) return mal("python", `Python (${programa}) no funciona: ${primeraLinea(v.salida)}`, `Python (${programa}) does not work: ${primeraLinea(v.salida)}`, arreglo);
    const version = /Python (\S+)/.exec(v.salida)?.[1] ?? primeraLinea(v.salida);
    const script = [
      "faltan = []",
      `for m in ${JSON.stringify(PAQUETES_PYTHON)}:`,
      "    try:",
      "        __import__(m)",
      "    except Exception:",
      "        faltan.append(m)",
      "print('faltan:' + ','.join(faltan))",
    ].join("\n");
    const p = await correr(programa, ["-c", script]);
    const fallaP = noResponde("python", `Python (${programa})`, p, arreglo);
    if (fallaP) return fallaP;
    const m = /faltan:([^\n]*)/.exec(p.salida);
    if (p.codigo !== 0 || !m) return mal("python", `Python ${version}: no se pudieron comprobar sus paquetes.`, `Python ${version}: its packages could not be checked.`, arreglo);
    const faltan = m[1].split(",").map((x) => x.trim()).filter(Boolean);
    if (faltan.length) return mal("python", `Python ${version} sin estos paquetes: ${faltan.join(", ")}.`, `Python ${version} is missing these packages: ${faltan.join(", ")}.`, arreglo);
    return bien("python", `Python ${version} (${programa}) con ${PAQUETES_PYTHON.join(", ")}`, `Python ${version} (${programa}) with ${PAQUETES_PYTHON.join(", ")}`);
  }

  async function whisper(): Promise<Requisito> {
    const r = await correr("whisper-cli", ["--help"]);
    const falla = noResponde("whisper", "whisper-cli", r, conBrew("whisper-cpp"));
    if (falla) return falla;
    const modelo = candidatosModelo(entorno).find((c) => existe(c));
    if (!modelo) return mal("whisper", `Falta el modelo de transcripción ${MODELO_WHISPER}.`, `The transcription model ${MODELO_WHISPER} is missing.`, `Ejecuta «${instalador}»: descarga el modelo en la carpeta de datos (modelos/).`);
    // C7-2: una descarga cortada dejaba el modelo a medias y todas las transcripciones fallaban sin decir por qué.
    const bytes = path.basename(modelo) === MODELO_WHISPER ? tamano(modelo) : null;
    if (bytes !== null && bytes !== BYTES_MODELO_WHISPER) return mal("whisper", `El modelo de transcripción ${modelo} está incompleto (descarga cortada).`, `The transcription model ${modelo} is incomplete (interrupted download).`, `Ejecuta «${instalador}»: vuelve a descargar el modelo.`);
    return bien("whisper", `whisper-cli con el modelo ${modelo}`, `whisper-cli with the model ${modelo}`);
  }

  async function ytDlp(): Promise<Requisito> {
    const r = await correr("yt-dlp", ["--version"]);
    const falla = noResponde("yt_dlp", "yt-dlp", r, conBrew("yt-dlp"));
    if (falla) return falla;
    if (r.codigo !== 0) return mal("yt_dlp", `yt-dlp no funciona: ${primeraLinea(r.salida)}`, `yt-dlp does not work: ${primeraLinea(r.salida)}`, conBrew("yt-dlp"));
    return bien("yt_dlp", `yt-dlp ${primeraLinea(r.salida)}`, `yt-dlp ${primeraLinea(r.salida)}`);
  }

  async function claude(): Promise<Requisito> {
    const arreglo = windows
      ? "Instala Claude Code (en PowerShell: irm https://claude.ai/install.ps1 | iex) y después escribe: claude auth login"
      : "Instala Claude Code (en Terminal: curl -fsSL https://claude.ai/install.sh | bash) y después escribe: claude auth login";
    const r = await correr("claude", ["--version"]);
    const falla = noResponde("claude", "Claude Code (claude)", r, arreglo);
    if (falla) return falla;
    if (r.codigo !== 0) return mal("claude", `Claude Code no funciona: ${primeraLinea(r.salida)}`, `Claude Code does not work: ${primeraLinea(r.salida)}`, arreglo);
    const version = `Claude Code ${/(\d+\.\d+\.\d+)/.exec(r.salida)?.[1] ?? primeraLinea(r.salida)}`;
    return bien("claude", version, version);
  }

  // FR-043: las capturas de las páginas oficiales las hace Chrome o el Chromium de HyperFrames, sin ventana.
  async function navegador(): Promise<Requisito> {
    const ruta = buscarNavegador({ existe, entorno });
    if (ruta) return bien("navegador", `Navegador para capturas: ${ruta}`, `Browser for screenshots: ${ruta}`);
    return mal(
      "navegador",
      "No hay navegador para las capturas de las páginas oficiales (ni Google Chrome ni el Chromium de HyperFrames).",
      "There is no browser for the official page screenshots (neither Google Chrome nor the HyperFrames Chromium).",
      "Instala Google Chrome (google.com/chrome) o, en Terminal: npx hyperframes browser ensure",
    );
  }

  // F10: los motores lanzan HyperFrames sin red (npm_config_offline). Si no está en la caché de npx, los títulos fallan.
  async function hyperframes(): Promise<Requisito> {
    const versiones = o.versionesHyperframes ? o.versionesHyperframes() : versionesEnCacheNpx(entorno, o.plataforma);
    if (versiones.includes(VERSION_HYPERFRAMES)) {
      return bien("hyperframes", `HyperFrames ${VERSION_HYPERFRAMES} (caché de npx)`, `HyperFrames ${VERSION_HYPERFRAMES} (npx cache)`);
    }
    return mal(
      "hyperframes",
      `Falta HyperFrames ${VERSION_HYPERFRAMES} (títulos y edición de los vídeos). La app lo usa sin red, así que hay que bajarlo antes.`,
      `HyperFrames ${VERSION_HYPERFRAMES} is missing (video titles and editing). The app runs it offline, so it has to be downloaded first.`,
      `Ejecuta «${instalador}» y acepta la descarga o, en ${windows ? "PowerShell" : "Terminal"}: npx --yes hyperframes@${VERSION_HYPERFRAMES} --version`,
    );
  }

  return Promise.all([ffmpeg("ffmpeg"), ffmpeg("ffprobe"), python(), whisper(), ytDlp(), claude(), navegador(), hyperframes()]);
}
