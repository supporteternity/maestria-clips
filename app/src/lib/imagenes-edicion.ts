// Diseño 2026-12-23 chat-lo-que-faltaba, trozo 3: las imágenes que una edición puede poner encima (gráfico «imagen»). Lista
// cerrada, siempre de ESTA marca: las fotos subidas en Mi marca, el logo y las capturas de páginas oficiales de este clip.
// Claude y la API solo dan el id; la ruta la resuelve la app. Las referencias de estilo de Mi marca no entran: pueden ser de
// otros creadores. Antes del render la imagen se copia junto al spec, y las ediciones hijas reutilizan esa copia.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { carpetaDatos } from "./base";
import { rutaEnDatos } from "./brutos";
import { archivoFotoMarca, leerMarcaCarrusel } from "./carruseles";
import { leerMarca, rutaLogoDeLaMarca } from "./marca";
import { leerPaginas, rutaCapturaPagina } from "./paginas";

export interface ImagenDisponible {
  id: string;
  nombre: string;
  /** De dónde sale, en palabras. */
  de: string;
}

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const sinExtension = (n: string) => n.replace(/\.\w+$/, "");

function rutaDeFoto(db: Database.Database, marca_id: string, nombre: string): string | null {
  try {
    return archivoFotoMarca(db, marca_id, nombre);
  } catch {
    return null; // en la lista, pero sin su archivo
  }
}

export function imagenesDisponibles(db: Database.Database, marca_id: string, clip_id: string): ImagenDisponible[] {
  const fotos = leerMarcaCarrusel(db, marca_id).marca.fotos.filter((f) => rutaDeFoto(db, marca_id, f.nombre));
  const logo = rutaEnDatos(leerMarca(db, marca_id).logo_ruta);
  return [
    ...fotos.map((f, i) => ({ id: sinExtension(f.nombre), nombre: `Foto ${i + 1}`, de: "foto subida en Mi marca" })),
    ...(logo && fs.existsSync(logo) ? [{ id: "logo", nombre: "Logo de la marca", de: "Mi marca" }] : []),
    ...leerPaginas(clip_id).paginas.filter((p) => rutaCapturaPagina(clip_id, p.id)).map((p) => ({ id: `pagina_${p.id}`, nombre: p.nombre, de: "captura de la página oficial que se nombra en este clip" })),
  ];
}

/** El archivo de una imagen de la lista, o null si ya no está. */
function rutaDeImagen(db: Database.Database, marca_id: string, clip_id: string, id: string): string | null {
  if (id === "logo") return rutaLogoDeLaMarca(db, marca_id);
  if (id.startsWith("pagina_")) return rutaCapturaPagina(clip_id, id.slice("pagina_".length));
  const foto = leerMarcaCarrusel(db, marca_id).marca.fotos.find((f) => sinExtension(f.nombre) === id);
  return foto ? rutaDeFoto(db, marca_id, foto.nombre) : null;
}

const ARCHIVO = /^assets\/imagenes\/(imagen_\d{1,2})\.png$/;

/**
 * Antes del render: deja junto al spec una copia de cada imagen y la pasa al motor en la entrada `imagen_<n>` (ejecutar.py la
 * convierte a PNG). La que ya no está se quita del Reel, con aviso: el trabajo nunca falla por esto.
 */
export function prepararImagenes(db: Database.Database, rutaSpec: string | undefined, ids: { marca_id: string; clip_id: string | null }): { aviso: string | null; entradas: Record<string, string> } {
  const entradas: Record<string, string> = {};
  let spec: Obj;
  try {
    spec = JSON.parse(fs.readFileSync(rutaSpec ?? "", "utf8")) as Obj;
  } catch {
    return { aviso: null, entradas };
  }
  const lista = Array.isArray(spec.graficos_clip) ? (spec.graficos_clip as unknown[]) : [];
  const esImagen = (g: unknown): g is Obj => objeto(g) && g.tipo === "imagen";
  if (!lista.some(esImagen)) return { aviso: null, entradas };

  const copias = path.resolve(carpetaDatos(), "ediciones") + path.sep;
  const yaHecha = (g: Obj): string | null => {
    const clave = typeof g.archivo === "string" ? ARCHIVO.exec(g.archivo)?.[1] : undefined;
    const origen = typeof g.origen === "string" ? path.resolve(g.origen) : "";
    if (!clave || !origen.startsWith(copias) || !fs.existsSync(origen)) return null;
    entradas[clave] = origen;
    return clave;
  };
  const listas = new Set(lista.filter((g) => esImagen(g) && yaHecha(g)));
  let faltan = 0;
  const nueva = lista.flatMap((g) => {
    if (!esImagen(g) || listas.has(g)) return [g];
    try {
      const ruta = ids.clip_id ? rutaDeImagen(db, ids.marca_id, ids.clip_id, String(g.imagen)) : null;
      if (!ruta) throw new Error("ya no está");
      let n = 0;
      while (entradas[`imagen_${n}`]) n++;
      const destino = path.join(path.dirname(rutaSpec!), "imagenes", `imagen_${n}${path.extname(ruta)}`);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.copyFileSync(ruta, destino);
      entradas[`imagen_${n}`] = destino;
      return [{ ...g, archivo: `assets/imagenes/imagen_${n}.png`, origen: destino }];
    } catch {
      faltan++;
      return [];
    }
  });
  if (nueva.length !== lista.length || nueva.some((g, i) => g !== lista[i])) fs.writeFileSync(rutaSpec!, JSON.stringify({ ...spec, graficos_clip: nueva }, null, 2));
  return { aviso: faltan ? `El Reel sale sin ${faltan === 1 ? "una imagen" : `${faltan} imágenes`}: ya no está en Mi marca ni en las páginas del clip.` : null, entradas };
}
