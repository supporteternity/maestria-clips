// FR-043 (regla 46): navegador sin ventana para capturar las páginas oficiales y leer su texto. Sin dependencias:
// Google Chrome si está instalado y, si no, el Chromium (chrome-headless-shell) que ya descarga HyperFrames para los reels.
import dns from "node:dns";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { ejecutorReal, type Ejecutor } from "@/integraciones/comun/ejecutor";

export const CHROME_MAC = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TIEMPO_MAXIMO_MS = 45_000;
/** Lo que se le pasa a Claude de cada página: suficiente para comparar, sin llenar el prompt. */
export const TOPE_TEXTO_PAGINA = 6000;

const esArchivo = (r: string) => {
  try {
    return fs.statSync(r).isFile();
  } catch {
    return false;
  }
};
const listarCarpeta = (d: string) => {
  try {
    return fs.readdirSync(d);
  } catch {
    return [];
  }
};

export interface OpcionesBuscar {
  existe?: (ruta: string) => boolean;
  listar?: (carpeta: string) => string[];
  home?: string;
  entorno?: Record<string, string | undefined>;
  /** Sistema (por defecto, el de este equipo). */
  plataforma?: NodeJS.Platform;
}

/** F10 · Windows: Google Chrome en Archivos de programa (64 y 32 bits) o instalado solo para la persona (LOCALAPPDATA). */
function chromesDeWindows(entorno: Record<string, string | undefined>): string[] {
  const relativa = path.win32.join("Google", "Chrome", "Application", "chrome.exe");
  return [entorno.ProgramFiles, entorno["ProgramFiles(x86)"], entorno.LOCALAPPDATA].filter((c): c is string => !!c).map((c) => path.win32.join(c, relativa));
}

/** Carpeta y ejecutable del Chromium sin ventana de HyperFrames dentro de cada versión, según el sistema. */
function headlessShell(plataforma: NodeJS.Platform): { carpeta: string; programa: string } {
  if (plataforma === "win32") return { carpeta: "chrome-headless-shell-win64", programa: "chrome-headless-shell.exe" };
  if (plataforma === "linux") return { carpeta: "chrome-headless-shell-linux64", programa: "chrome-headless-shell" };
  return { carpeta: "chrome-headless-shell-mac-arm64", programa: "chrome-headless-shell" };
}

/** Compara «mac_arm-158.0.8127.88» por sus números. */
function porVersion(a: string, b: string): number {
  const n = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
  const x = n(a), y = n(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** El navegador para las capturas: MCLIPS_NAVEGADOR, Google Chrome o el Chromium más nuevo de HyperFrames; null si no hay. */
export function buscarNavegador(o: OpcionesBuscar = {}): string | null {
  const existe = o.existe ?? esArchivo;
  const listar = o.listar ?? listarCarpeta;
  const entorno = o.entorno ?? process.env;
  const home = o.home ?? os.homedir();
  const plataforma = o.plataforma ?? process.platform;
  const rutas = plataforma === "win32" ? path.win32 : path;
  if (entorno.MCLIPS_NAVEGADOR && existe(entorno.MCLIPS_NAVEGADOR)) return entorno.MCLIPS_NAVEGADOR;
  for (const chrome of plataforma === "win32" ? chromesDeWindows(entorno) : [CHROME_MAC]) if (existe(chrome)) return chrome;
  const base = rutas.join(home, ".cache", "hyperframes", "chrome", "chrome-headless-shell");
  const shell = headlessShell(plataforma);
  for (const v of [...listar(base)].sort(porVersion).reverse()) {
    const ruta = rutas.join(base, v, shell.carpeta, shell.programa);
    if (existe(ruta)) return ruta;
  }
  return null;
}

/**
 * Seguridad A8 (SSRF local): una página oficial tiene un dominio con punto. Nunca este equipo (localhost, *.localhost),
 * la red de casa (*.local, nombres sin punto como «router») ni una IP suelta: el analizador de URL ya convierte
 * 2130706433 o 0x7f000001 en 127.0.0.1 y las IPv6 llegan entre corchetes. Solo mira el nombre: el DNS lo mira hostPublico (S1-5).
 */
function esDominioPublico(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[")) return false; // IPv6 literal
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return false; // IPv4 literal (ya normalizada)
  if (!h.includes(".")) return false; // localhost, router, nombres de la red local
  if (h.endsWith(".localhost") || h.endsWith(".local")) return false;
  return true;
}

/** La URL limpia si es http(s) con dominio público y sin espacios; si no, null (nunca file:, javascript:, una opción ni este equipo). */
export function urlCapturable(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const v = valor.trim();
  if (!/^https?:\/\/\S+$/i.test(v)) return null;
  try {
    const u = new URL(v);
    if ((u.protocol !== "http:" && u.protocol !== "https:") || !u.hostname) return null;
    if (!esDominioPublico(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Las direcciones IP de un nombre (todas). */
export type Resolver = (host: string) => Promise<string[]>;
const resolverReal: Resolver = async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** S1-5: bucle, red local, link-local, CGNAT, sin especificar, multicast y reservadas; en IPv6, también las mapeadas. */
const PRIVADAS = new net.BlockList();
for (const [red, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4]] as const)
  PRIVADAS.addSubnet(red, bits, "ipv4");
for (const [red, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVADAS.addSubnet(red, bits, "ipv6");

/** true si la IP no es de internet (o no es una IP): no se captura. */
export function ipPrivada(ip: string): boolean {
  const tipo = net.isIP(ip);
  if (!tipo) return true;
  // Las IPv4 mapeadas (::ffff:…) no salen del DNS de una web pública. (La BlockList mira las IPv4 también como mapeadas.)
  if (tipo === 6 && /^::ffff:/i.test(ip)) return true;
  return PRIVADAS.check(ip, tipo === 4 ? "ipv4" : "ipv6");
}

/** S1-5: el nombre de la URL resuelve solo a IP públicas (todas). Si el DNS falla o no da ninguna, false. */
export async function hostPublico(url: string, resolver: Resolver = resolverReal): Promise<boolean> {
  try {
    const ips = await resolver(new URL(url).hostname);
    return ips.length > 0 && !ips.some(ipPrivada);
  } catch {
    return false;
  }
}

/**
 * S1-5: Chrome no resuelve localhost ni los literales de esos rangos, así que una redirección a ellos no carga.
 * shortcut: una redirección a otro nombre que resuelva a una IP privada no se para (Chrome no filtra por rango tras
 * resolver); si hiciera falta, un proxy local que compruebe cada conexión.
 */
const REGLAS_RESOLVER = [
  "localhost", "*.localhost", "0.*", "10.*", "127.*", "169.254.*", "192.168.*",
  ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*`),
  ...Array.from({ length: 64 }, (_, i) => `100.${64 + i}.*`),
  "::", "::1", "::ffff:*", "fc*", "fd*", "fe80:*",
].map((h) => `MAP ${h} ~NOTFOUND`).join(", ");

export interface OpcionesNavegador {
  navegador: string;
  ejecutor?: Ejecutor;
  /** DNS (por defecto, el del sistema). */
  resolver?: Resolver;
}

/** La URL limpia si se puede capturar: urlCapturable y, además, su nombre resuelve solo a IP públicas (S1-5). */
async function urlSegura(url: string, o: OpcionesNavegador): Promise<string | null> {
  const u = urlCapturable(url);
  return u && (await hostPublico(u, o.resolver)) ? u : null;
}

/** Banderas comunes: sin ventana, perfil propio y de usar y tirar (no toca el Chrome de la persona). */
function banderas(perfil: string): string[] {
  return ["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", `--user-data-dir=${perfil}`, `--host-resolver-rules=${REGLAS_RESOLVER}`];
}

async function conPerfil<T>(fn: (perfil: string) => Promise<T>): Promise<T> {
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-navegador-"));
  try {
    return await fn(perfil);
  } finally {
    fs.rmSync(perfil, { recursive: true, force: true });
  }
}

/** Captura la página en un JPG de 1920×1080 (lo que espera la capa `window` de reelkit). true si quedó la imagen. */
export async function capturarPagina(url: string, destino: string, o: OpcionesNavegador): Promise<boolean> {
  const limpia = await urlSegura(url, o);
  if (!limpia) return false;
  const ejecutor = o.ejecutor ?? ejecutorReal;
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  await conPerfil((perfil) =>
    ejecutor(o.navegador, [...banderas(perfil), "--hide-scrollbars", "--window-size=1920,1080", "--virtual-time-budget=8000", `--screenshot=${destino}`, limpia], { timeoutMs: TIEMPO_MAXIMO_MS }),
  );
  return esArchivo(destino);
}

const ENTIDADES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", euro: "€", laquo: "«", raquo: "»" };

/** Texto visible de un HTML: fuera scripts, estilos y etiquetas; entidades resueltas y espacios juntos. */
export function textoDeHtml(html: string): string {
  return html
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return ENTIDADES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** Texto de la página ya cargada (DOM tras ejecutar su JavaScript), recortado; null si no se pudo. */
export async function textoDePagina(url: string, o: OpcionesNavegador): Promise<string | null> {
  const limpia = await urlSegura(url, o);
  if (!limpia) return null;
  const ejecutor = o.ejecutor ?? ejecutorReal;
  const r = await conPerfil((perfil) => ejecutor(o.navegador, [...banderas(perfil), "--virtual-time-budget=8000", "--dump-dom", limpia], { timeoutMs: TIEMPO_MAXIMO_MS, maxBuffer: 20 * 1024 * 1024 }));
  if (r.fallo || r.codigo !== 0) return null;
  const texto = textoDeHtml(r.stdout ?? r.salida).slice(0, TOPE_TEXTO_PAGINA).trim();
  return texto || null;
}
