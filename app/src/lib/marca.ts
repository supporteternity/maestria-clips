// Perfil de «Mi marca».
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import type { IdiomaTextos, Marca } from "@/contratos/tipos";
import { ahoraIso } from "./fechas";
import { ErrorApiLocal, marcaActual } from "./api";
import { rutaEnDatos } from "./brutos";
import { carpetaDatos } from "./base";
import { limpiarLogo } from "./logo-limpio";
import { nuevoId } from "./ulid";

export const IDIOMAS_TEXTOS: IdiomaTextos[] = ["neutro", "latino", "es-ES", "en"];
const TEXTOS = ["tono", "cliente_ideal", "oferta", "competencia"] as const;
const EDITABLES = new Set<string>([
  "nombre", "logo_ruta", ...TEXTOS, "idioma_textos", "ubicacion_defecto_id", "tope_creditos_mes", "umbral_pegando",
  "ganchos_ia", "claude_tope_dia", "gancho_aspecto",
]);
/** FR-030 (regla 31): más de este número de vistas en sus primeras 24 h = «pegando». */
export const UMBRAL_PEGANDO_MINIMO = 100;
export const UMBRAL_PEGANDO_MAXIMO = 10_000_000;

/** Decisión 3.6: tope diario de llamadas a Claude (común con «Sacar todo el jugo»). */
export const CLAUDE_TOPE_DIA_MAXIMO = 200;
export const ASPECTOS_GANCHO = ["maestria", "classic"] as const;

export function leerMarca(db: Database.Database, id: string): Marca {
  const f = db.prepare("SELECT * FROM marca WHERE id = ?").get(id) as (Omit<Marca, "ganchos_ia"> & { ganchos_ia: number }) | undefined;
  // ganchos_ia es 0/1 en la SQLite; en el contrato, booleano.
  return (f ? { ...f, ganchos_ia: f.ganchos_ia === 1 } : f) as Marca;
}

function invalido(mensaje: string, mensaje_en: string, campo: string): never {
  throw new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo });
}

/** Valida y guarda los campos editables. Lanza ErrorApiLocal si algo no vale. */
export function guardarMarca(db: Database.Database, id: string, cambios: Record<string, unknown>): Marca {
  const sets: string[] = [];
  const valores: unknown[] = [];
  for (const [campo, valor] of Object.entries(cambios)) {
    if (!EDITABLES.has(campo)) invalido(`El campo «${campo}» no se puede cambiar.`, `The field "${campo}" cannot be changed.`, campo);
    if (campo === "nombre") {
      if (typeof valor !== "string" || !valor.trim() || valor.length > 120) invalido("El nombre de la marca no puede quedar vacío (máximo 120 caracteres).", "The brand name cannot be empty (120 characters at most).", campo);
      sets.push("nombre = ?");
      valores.push(valor.trim());
    } else if (campo === "idioma_textos") {
      if (!IDIOMAS_TEXTOS.includes(valor as IdiomaTextos)) invalido("Idioma de los textos no válido: neutro, latino, es-ES o en.", "The text language is not valid: neutro, latino, es-ES or en.", campo);
      sets.push("idioma_textos = ?");
      valores.push(valor);
    } else if (campo === "tope_creditos_mes") {
      if (valor !== null && !(Number.isInteger(valor) && (valor as number) >= 0)) invalido("El tope de créditos debe ser un número entero mayor o igual que 0, o vacío.", "The credit limit must be a whole number of 0 or more, or empty.", campo);
      sets.push("tope_creditos_mes = ?");
      valores.push(valor);
    } else if (campo === "umbral_pegando") {
      if (!Number.isInteger(valor) || (valor as number) < UMBRAL_PEGANDO_MINIMO || (valor as number) > UMBRAL_PEGANDO_MAXIMO) {
        invalido("El umbral de «pegando» debe ser un número entero de 100 a 10.000.000 vistas.", "The \"taking off\" threshold must be a whole number from 100 to 10,000,000 views.", campo);
      }
      sets.push("umbral_pegando = ?");
      valores.push(valor);
    } else if (campo === "ganchos_ia") {
      if (typeof valor !== "boolean") invalido("«Ganchos que aprenden» se enciende o se apaga (true o false).", "\"Hooks that learn\" is on or off (true or false).", campo);
      sets.push("ganchos_ia = ?");
      valores.push(valor ? 1 : 0);
    } else if (campo === "claude_tope_dia") {
      if (!Number.isInteger(valor) || (valor as number) < 0 || (valor as number) > CLAUDE_TOPE_DIA_MAXIMO) {
        invalido(`El tope diario de Claude debe ser un número entero de 0 a ${CLAUDE_TOPE_DIA_MAXIMO}.`, `The daily Claude limit must be a whole number from 0 to ${CLAUDE_TOPE_DIA_MAXIMO}.`, campo);
      }
      sets.push("claude_tope_dia = ?");
      valores.push(valor);
    } else if (campo === "gancho_aspecto") {
      if (!ASPECTOS_GANCHO.includes(valor as (typeof ASPECTOS_GANCHO)[number])) invalido("Aspecto del gancho no válido: maestria o classic.", "The hook style is not valid: maestria or classic.", campo);
      sets.push("gancho_aspecto = ?");
      valores.push(valor);
    } else if (campo === "logo_ruta") {
      // Regla 23: el logo solo se pone subiéndolo (POST /api/marca/logo); aquí solo se puede quitar.
      if (valor !== null) invalido("El logo se cambia subiendo una imagen; aquí solo se puede quitar (logo_ruta: null).", "The logo is changed by uploading an image; here it can only be removed (logo_ruta: null).", campo);
      sets.push("logo_ruta = ?");
      valores.push(null);
    } else if (campo === "ubicacion_defecto_id") {
      if (valor !== null) {
        if (typeof valor !== "string" || !db.prepare("SELECT 1 FROM ubicacion WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(valor, id)) {
          invalido("Esa ubicación no existe.", "That location does not exist.", campo);
        }
      }
      sets.push("ubicacion_defecto_id = ?");
      valores.push(valor);
    } else {
      if (valor !== null && typeof valor !== "string") invalido(`El campo «${campo}» debe ser texto.`, `The field "${campo}" must be text.`, campo);
      if (typeof valor === "string" && valor.length > 50000) invalido(`El campo «${campo}» es demasiado largo.`, `The field "${campo}" is too long.`, campo);
      sets.push(`${campo} = ?`);
      valores.push(valor === "" ? null : valor);
    }
  }
  if (sets.length) {
    sets.push("actualizado_en = ?");
    valores.push(ahoraIso());
    db.prepare(`UPDATE marca SET ${sets.join(", ")} WHERE id = ?`).run(...valores, id);
  }
  return leerMarca(db, id);
}

// ── Logo de la marca (regla 23, FR-006) ──
export const MAXIMO_LOGO_BYTES = 2 * 1024 * 1024;
export type FormatoLogo = { ext: "png" | "jpg" | "webp"; tipo: "image/png" | "image/jpeg" | "image/webp" };

/** Formato del logo por sus bytes mágicos (no por el nombre). PNG, JPEG o WebP; cualquier otra cosa (SVG incluido), null. */
export function formatoLogo(b: Uint8Array): FormatoLogo | null {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((x, i) => b[i] === x)) return { ext: "png", tipo: "image/png" };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", tipo: "image/jpeg" };
  const ascii = (desde: number, n: number) => String.fromCharCode(...b.subarray(desde, desde + n));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") return { ext: "webp", tipo: "image/webp" };
  return null;
}

/** Un logo que ya pasó por limpiarLogo lleva «.limpio.» en el nombre: así no se vuelve a limpiar tras reiniciar (logo-subida-3). */
const YA_LIMPIO = /\.limpio\.(png|jpg|webp)$/;

/** Guarda un logo en datos/marca/logo-<ulid>[.limpio].<ext> y devuelve su ruta relativa. Sin `limpio`, la limpieza se reintenta. */
export function guardarLogo(bytes: Uint8Array, ext: FormatoLogo["ext"], limpio = true): string {
  const relativa = `marca/logo-${nuevoId()}${limpio ? ".limpio" : ""}.${ext}`;
  const absoluta = path.join(carpetaDatos(), relativa);
  fs.mkdirSync(path.dirname(absoluta), { recursive: true });
  fs.writeFileSync(absoluta, bytes);
  return relativa;
}

/**
 * Un logo subido antes de la limpieza (18-dic) se limpia aquí, una sola vez y por marca: lo llaman el GET del logo y el
 * render del cierre. Queda una copia marcada (limpia, o el original si no había nada que quitar); el original no se borra.
 * La ruta solo cambia si sigue siendo la leída: un DELETE o POST que llegue mientras tanto gana y la copia se borra.
 */
export function limpiarLogoAntiguo(db: Database.Database, marca_id: string): void {
  const ruta = leerMarca(db, marca_id)?.logo_ruta ?? null;
  const archivo = rutaEnDatos(ruta);
  if (!ruta || !archivo || YA_LIMPIO.test(ruta) || !fs.existsSync(archivo) || !fs.statSync(archivo).isFile()) return;
  const bytes = new Uint8Array(fs.readFileSync(archivo));
  const formato = formatoLogo(bytes);
  if (!formato) return;
  let limpio: ReturnType<typeof limpiarLogo>;
  try {
    limpio = limpiarLogo(bytes);
  } catch {
    return; // ffmpeg no está o agotó el tiempo: sin marcar, se reintenta en el siguiente GET o render
  }
  const nueva = guardarLogo(limpio?.bytes ?? bytes, limpio?.ext ?? formato.ext);
  const r = db.prepare("UPDATE marca SET logo_ruta = ?, actualizado_en = ? WHERE id = ? AND logo_ruta = ?").run(nueva, ahoraIso(), marca_id, ruta);
  if (r.changes === 0) fs.rmSync(path.join(carpetaDatos(), nueva), { force: true });
}

/** Pone o quita el logo (ruta relativa a datos/). Solo lo usan POST y DELETE /api/marca/logo. */
export function fijarLogo(db: Database.Database, id: string, ruta: string | null): Marca {
  db.prepare("UPDATE marca SET logo_ruta = ?, actualizado_en = ? WHERE id = ?").run(ruta, ahoraIso(), id);
  return leerMarca(db, id);
}

/**
 * Ruta absoluta del logo propio de la marca para el render (diseño 2026-12-14-logo-en-el-cierre): se lee al encolar cada
 * render, así que un logo nuevo en Mi marca entra en el siguiente. Null sin logo propio, si el archivo no está dentro
 * de datos/ o si sus bytes no son PNG, JPEG ni WebP (el de Maestria por defecto no va en los reels).
 */
export function rutaLogoDeLaMarca(db: Database.Database, marca_id: string): string | null {
  limpiarLogoAntiguo(db, marca_id);
  const archivo = rutaEnDatos(leerMarca(db, marca_id).logo_ruta);
  if (!archivo || !fs.existsSync(archivo) || !fs.statSync(archivo).isFile()) return null;
  const cabecera = Buffer.alloc(12);
  const fd = fs.openSync(archivo, "r");
  try {
    fs.readSync(fd, cabecera, 0, 12, 0);
  } finally {
    fs.closeSync(fd);
  }
  return formatoLogo(cabecera) ? archivo : null;
}

// ── Nombre y logo sin sesión (regla 39, FR-006): la entrada y la bienvenida los enseñan ──
/** El logo de la marca (la primera, como `marcaActual`) si existe dentro de datos/ y es una imagen válida; si no, null. */
export function logoDeLaMarca(db: Database.Database): { bytes: Buffer; tipo: FormatoLogo["tipo"] } | null {
  const marca_id = marcaActual(db);
  if (!marca_id) return null;
  const archivo = rutaEnDatos(leerMarca(db, marca_id).logo_ruta);
  if (!archivo || !fs.existsSync(archivo) || !fs.statSync(archivo).isFile()) return null;
  const bytes = fs.readFileSync(archivo);
  // El content-type sale de los bytes, como al subirlo; un archivo cambiado a mano que ya no es imagen no se sirve.
  const tipo = formatoLogo(bytes)?.tipo;
  return tipo ? { bytes, tipo } : null;
}

/** Lo único de la marca que sale sin sesión: el nombre y si tiene logo propio. Sin cuenta, null/false. */
export function marcaPublica(db: Database.Database): { nombre: string | null; tiene_logo: boolean } {
  const marca_id = marcaActual(db);
  if (!marca_id) return { nombre: null, tiene_logo: false };
  return { nombre: leerMarca(db, marca_id).nombre, tiene_logo: logoDeLaMarca(db) !== null };
}
