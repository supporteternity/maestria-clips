// Modo central (v2): la app habla con Supabase si están MCLIPS_CENTRAL_URL y MCLIPS_CENTRAL_ANON.
// Sin ellas, la URL y la `anon` guardadas desde Ajustes → Servidor central (F1b, V2-FR-093) en
// <datos>/servidor-central.json. Las variables de entorno mandan siempre (así siguen las pruebas).
// Sin nada de eso, modo local: la app hace exactamente lo de la v1.
import fs from "node:fs";
import path from "node:path";
import { ErrorApiLocal } from "../api";

type Entorno = NodeJS.ProcessEnv | Record<string, string | undefined>;

export const ARCHIVO_SERVIDOR = "servidor-central.json";

/** Lo que guarda Ajustes → Servidor central. El token va SOLO cifrado (v1:…, clave maestra del llavero). */
export interface ServidorGuardado {
  ref: string | null;
  url: string | null;
  anon: string | null;
  token_cifrado: string | null;
  /** La app usa este servidor (tras preparar y crear la primera cuenta). */
  activo: boolean;
  primera_cuenta_pendiente: boolean;
  actualizado_en: string;
}

/** Misma carpeta de datos que lib/base.ts (sin importarla: este archivo lo usan casi todas las rutas). */
export function rutaServidorGuardado(entorno: Entorno = process.env): string {
  return path.join(entorno.MCLIPS_DATOS || path.resolve(process.cwd(), "..", "datos"), ARCHIVO_SERVIDOR);
}

/**
 * Lo guardado desde Ajustes, o null. En simulación (MCLIPS_SIMULAR=1) solo con una carpeta de datos explícita
 * (MCLIPS_DATOS): así las pruebas nunca leen el servidor de verdad del dueño.
 */
export function leerServidorGuardado(entorno: Entorno = process.env): ServidorGuardado | null {
  if (entorno.MCLIPS_SIMULAR === "1" && !entorno.MCLIPS_DATOS) return null;
  let texto: string;
  try {
    texto = fs.readFileSync(rutaServidorGuardado(entorno), "utf8");
  } catch {
    return null;
  }
  try {
    const g = JSON.parse(texto) as ServidorGuardado;
    return g && typeof g === "object" ? g : null;
  } catch {
    return null;
  }
}

export interface ConfigCentral {
  url: string;
  anon: string;
}

export function modoCentral(entorno: Entorno = process.env): ConfigCentral | null {
  let url = entorno.MCLIPS_CENTRAL_URL?.trim();
  let anon = entorno.MCLIPS_CENTRAL_ANON?.trim();
  if (!url || !anon) {
    const g = leerServidorGuardado(entorno);
    if (!g?.activo || !g.url || !g.anon) return null;
    url = g.url.trim();
    anon = g.anon.trim();
  }
  let protocolo: string;
  try {
    protocolo = new URL(url).protocol;
  } catch {
    protocolo = "";
  }
  if (protocolo !== "http:" && protocolo !== "https:") {
    throw new ErrorApiLocal("config_central", "La dirección del central (MCLIPS_CENTRAL_URL) debe empezar por http:// o https://.", 500, {
      mensaje_en: "The central server address (MCLIPS_CENTRAL_URL) must start with http:// or https://.",
    });
  }
  return { url, anon };
}

/** Como modoCentral, pero sin lanzar: una configuración rota cuenta como modo local (para trabajos de fondo). */
export function hayCentral(): boolean {
  try {
    return modoCentral() !== null;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// R3 · «Unirme a un servidor» (V2-FR-012, V2-FR-094). El email de invitación (Edge Function `invitar`) vuelve a
// <app>/bienvenida?unirme=<código>; el código es base64url de {"url","anon"}. Solo la URL y la clave pública (anon):
// una clave de servicio nunca se acepta aquí.

export interface ServidorUnirme {
  url: string;
  anon: string;
  /** El ref si es un proyecto de Supabase (https://<ref>.supabase.co); null en local o con dominio propio. */
  ref: string | null;
}

/** ¿Es una clave de servicio? sb_secret_… o un JWT con role service_role. */
function esClaveDeServicio(clave: string): boolean {
  if (clave.startsWith("sb_secret_")) return true;
  try {
    const carga = JSON.parse(Buffer.from(clave.split(".")[1] ?? "", "base64url").toString("utf8")) as { role?: unknown };
    return carga.role === "service_role";
  } catch {
    return false;
  }
}

/** Comprueba la URL y la anon de un servidor al que unirse. 400 datos_invalidos o clave_de_servicio. */
export function validarServidorUnirme(url: unknown, anon: unknown): ServidorUnirme {
  const u = typeof url === "string" ? url.trim().replace(/\/+$/, "") : "";
  let protocolo = "";
  let host = "";
  try {
    const x = new URL(u);
    protocolo = x.protocol;
    host = x.hostname;
  } catch {
    protocolo = "";
  }
  // S1-7: la contraseña y los tokens viajan por aquí: solo https, salvo un servidor de este mismo equipo (como cli/src/central.ts).
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(host);
  if (protocolo !== "https:" && !(protocolo === "http:" && local)) {
    throw new ErrorApiLocal("datos_invalidos", "La dirección del servidor debe empezar por https:// (http:// solo para un servidor de este equipo).", 400, {
      mensaje_en: "The server address must start with https:// (http:// only for a server on this computer).",
      campo: "url",
    });
  }
  const a = typeof anon === "string" ? anon.trim() : "";
  if (!a || /\s/.test(a)) {
    throw new ErrorApiLocal("datos_invalidos", "Pega la clave pública (anon) del servidor.", 400, { mensaje_en: "Paste the server's public (anon) key.", campo: "anon" });
  }
  if (esClaveDeServicio(a)) {
    throw new ErrorApiLocal("clave_de_servicio", "Esa es la clave de servicio: nunca la pegues en la app. Usa la clave pública (anon).", 400, {
      mensaje_en: "That is the service key: never paste it in the app. Use the public (anon) key.",
      campo: "anon",
    });
  }
  const ref = /^([a-z0-9]{20})\.supabase\.co$/.exec(host)?.[1] ?? null;
  return { url: u, anon: a, ref };
}

function delCodigo(codigo: string): ServidorUnirme | null {
  try {
    const d = JSON.parse(Buffer.from(codigo, "base64url").toString("utf8")) as { url?: unknown; anon?: unknown };
    return validarServidorUnirme(d.url, d.anon);
  } catch {
    return null;
  }
}

/**
 * Lee lo que se pega en «Unirme a un servidor»: el enlace del email (el de Auth, con redirect_to), el enlace al que
 * vuelve (…/bienvenida?unirme=…) o el código solo. null si no es un enlace de invitación válido.
 */
export function leerEnlaceUnirme(texto: unknown, profundidad = 0): ServidorUnirme | null {
  const t = typeof texto === "string" ? texto.trim() : "";
  if (!t || profundidad > 2) return null;
  let u: URL | null = null;
  try {
    u = new URL(t);
  } catch {
    u = null;
  }
  if (!u) return /^[A-Za-z0-9_-]+$/.test(t) ? delCodigo(t) : null;
  const codigo = u.searchParams.get("unirme");
  if (codigo) return delCodigo(codigo);
  const vuelta = u.searchParams.get("redirect_to");
  return vuelta ? leerEnlaceUnirme(vuelta, profundidad + 1) : null;
}
