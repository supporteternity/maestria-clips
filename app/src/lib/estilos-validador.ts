// F7 (V2-FR-060): validador de la carpeta de un estilo. Un estilo que no lo pasa no sale en el menú, no se publica en el
// central y, si llega roto del central, no se baja. Mira solo la carpeta (sin render): el render lo prueba «Validar» (regla 15).
// Lo que se publica es la carpeta pequeña: JSON, textos e imágenes. Los vídeos y audios (la muestra) se quedan en el equipo.
import fs from "node:fs";
import path from "node:path";
import { huecosDeSpec } from "./capturas";
import { formatoImagen, transcripcionValida, SPEC_MAXIMO_BYTES } from "./estilos";

export const TOPE_CARPETA_BYTES = 20 * 1024 * 1024;
export const MOTORES_DE_ESTILO = ["reelkit"] as const;

const TIPOS: Record<string, string> = {
  ".json": "application/json",
  ".md": "text/plain",
  ".txt": "text/plain",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};
const MEDIOS = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v", ".mp3", ".wav", ".m4a", ".aac", ".ogg"]);
const SUBCARPETAS = new Set(["capturas"]);

export interface ArchivoEstilo {
  /** Ruta dentro de la carpeta, con «/». */
  relativa: string;
  bytes: number;
  tipo: string;
}

export interface ResultadoValidador {
  ok: boolean;
  motivos: string[];
  archivos: ArchivoEstilo[];
  /** Lo que se queda fuera de la publicación (vídeos, audios y archivos de otro tipo). */
  omitidos: string[];
  bytes: number;
}

function leerJson(abs: string): { ok: true; valor: unknown } | { ok: false } {
  try {
    return { ok: true, valor: JSON.parse(fs.readFileSync(abs, "utf8")) };
  } catch {
    return { ok: false };
  }
}

/** Recorre la carpeta (y solo sus subcarpetas conocidas) sin seguir enlaces. */
function recorrer(dir: string, prefijo: string, motivos: string[], archivos: ArchivoEstilo[], omitidos: string[]): void {
  for (const nombre of fs.readdirSync(dir).sort()) {
    const abs = path.join(dir, nombre);
    const relativa = prefijo ? `${prefijo}/${nombre}` : nombre;
    const st = fs.lstatSync(abs);
    if (st.isSymbolicLink()) {
      motivos.push(`«${relativa}» es un enlace a otro sitio: copia el archivo dentro de la carpeta.`);
      continue;
    }
    if (st.isDirectory()) {
      if (!prefijo && SUBCARPETAS.has(nombre)) recorrer(abs, relativa, motivos, archivos, omitidos);
      else omitidos.push(`${relativa}/`);
      continue;
    }
    if (!st.isFile()) continue;
    const ext = path.extname(nombre).toLowerCase();
    const tipo = TIPOS[ext];
    if (!tipo || MEDIOS.has(ext)) {
      omitidos.push(relativa);
      continue;
    }
    archivos.push({ relativa, bytes: st.size, tipo });
  }
}

/**
 * ¿Vale la carpeta de este estilo? Devuelve los motivos (en español) y lo que se publicaría. `soloEstructura` (editar con un
 * estilo ya validado, T2): no mira el contenido de las imágenes ni los huecos de captura, que ya probó su render al validarse.
 * `huecosCubiertos` (editar con `paginas`): huecos cuya captura llega de una página del clip, no de la carpeta del estilo.
 */
export function validarCarpetaEstilo(
  dir: string | null,
  opciones: { motor?: string; soloEstructura?: boolean; huecosCubiertos?: string[] } = {},
): ResultadoValidador {
  const motivos: string[] = [];
  const archivos: ArchivoEstilo[] = [];
  const omitidos: string[] = [];
  const fin = (): ResultadoValidador => {
    const bytes = archivos.reduce((s, a) => s + a.bytes, 0);
    if (bytes > TOPE_CARPETA_BYTES) motivos.push(`La carpeta pesa ${(bytes / 1024 / 1024).toFixed(1)} MB sin los vídeos: como mucho 20 MB.`);
    return { ok: motivos.length === 0, motivos, archivos, omitidos, bytes };
  };
  if (opciones.motor !== undefined && !(MOTORES_DE_ESTILO as readonly string[]).includes(opciones.motor)) {
    motivos.push(`El motor «${opciones.motor}» no existe en esta app.`);
  }
  if (!dir || !fs.existsSync(dir) || !fs.lstatSync(dir).isDirectory()) {
    motivos.push("No encuentro la carpeta del estilo.");
    return fin();
  }
  recorrer(dir, "", motivos, archivos, omitidos);

  const spec = archivos.find((a) => a.relativa === "spec.json");
  let specJson: unknown = null;
  if (!spec) motivos.push("Falta spec.json en la carpeta del estilo.");
  else if (spec.bytes > SPEC_MAXIMO_BYTES) motivos.push("spec.json pasa de 1 MB.");
  else {
    const r = leerJson(path.join(dir, "spec.json"));
    if (!r.ok || !r.valor || typeof r.valor !== "object" || Array.isArray(r.valor)) motivos.push("spec.json no es un objeto JSON válido ({ … }).");
    else specJson = r.valor;
  }

  for (const a of archivos) {
    if (a.relativa === "spec.json" || a.tipo !== "application/json") continue;
    const r = leerJson(path.join(dir, a.relativa));
    if (!r.ok) motivos.push(`«${a.relativa}» no es un JSON válido.`);
    else if (a.relativa === "transcripcion.json" && !transcripcionValida(r.valor)) motivos.push("transcripcion.json no tiene el formato del motor transcribir.");
  }

  for (const a of opciones.soloEstructura ? [] : archivos) {
    if (!a.tipo.startsWith("image/")) continue;
    const fd = fs.openSync(path.join(dir, a.relativa), "r");
    const cabeza = Buffer.alloc(12);
    try {
      fs.readSync(fd, cabeza, 0, 12, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (!formatoImagen(cabeza)) motivos.push(`«${a.relativa}» no es una imagen PNG, JPEG o WebP.`);
  }

  if (specJson && !opciones.soloEstructura) {
    const capturas = new Set(archivos.filter((a) => a.relativa.startsWith("capturas/")).map((a) => path.parse(a.relativa).name));
    for (const hueco of huecosDeSpec(specJson)) {
      if (!capturas.has(hueco) && !opciones.huecosCubiertos?.includes(hueco)) motivos.push(`Este estilo necesita la captura «${hueco}» (capturas/${hueco}.png, .jpg o .webp).`);
    }
  }
  return fin();
}
