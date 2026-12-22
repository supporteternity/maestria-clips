// Pósteres de la galería de Versiones (diseño 2026-12-13 §6 y §9): un JPG de 360 px de ancho con el fotograma del segundo 1
// (el primero si el vídeo dura menos). Se saca con ffmpeg la primera vez que se pide y se guarda en datos/posteres/<tipo>-<id>.jpg;
// las siguientes veces se reutiliza. El vídeo de un clip o de una versión no cambia nunca (cada cambio es un clip nuevo), así
// que el póster guardado sigue valiendo. ffmpeg es inyectable en las pruebas (fijarEjecutorPosteres).
import fs from "node:fs";
import path from "node:path";
import { ejecutorReal, type Ejecutor } from "@/integraciones/comun/ejecutor";
import { rutaEnDatos } from "./brutos";
import { nuevoId } from "./ulid";

export type TipoPoster = "clip" | "version" | "competencia" | "bruto" | "estilo";

const ANCHO = 360;
const TIEMPO_MAXIMO_MS = 60_000;

let ejecutorInyectado: Ejecutor | null = null;

/** Solo para pruebas: cambia el ffmpeg que saca los pósteres. `null` lo devuelve al real. */
export function fijarEjecutorPosteres(e: Ejecutor | null): void {
  ejecutorInyectado = e;
}

/** Los pósteres que se están sacando ahora: dos peticiones a la vez del mismo póster esperan al mismo ffmpeg. */
const enMarcha = new Map<string, Promise<string | null>>();

const esArchivo = (ruta: string) => {
  try {
    return fs.statSync(ruta).isFile() && fs.statSync(ruta).size > 0;
  } catch {
    return false;
  }
};

/** Dónde se guarda el póster (dentro de datos/posteres/). Solo ids con forma de id (o los de la semilla, con «_»): nunca sale de esa carpeta. */
export function rutaPoster(tipo: TipoPoster, id: string): string | null {
  if (!/^[0-9A-Za-z_]+$/.test(id)) return null;
  return rutaEnDatos(`posteres/${tipo}-${id}.jpg`);
}

async function sacarFotograma(video: string, destino: string, segundo: number): Promise<boolean> {
  const ejecutar = ejecutorInyectado ?? ejecutorReal;
  const r = await ejecutar(
    "ffmpeg",
    ["-v", "error", "-y", "-ss", String(segundo), "-i", video, "-frames:v", "1", "-vf", `scale=${ANCHO}:-2`, "-q:v", "4", destino],
    { timeoutMs: TIEMPO_MAXIMO_MS },
  );
  return r.codigo === 0 && esArchivo(destino);
}

async function crearPoster(video: string, destino: string): Promise<string | null> {
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  // Se escribe aparte y se renombra al final: nadie sirve un JPG a medias.
  const temporal = path.join(path.dirname(destino), `.${path.basename(destino, ".jpg")}-${nuevoId()}.jpg`);
  try {
    for (const segundo of [1, 0]) {
      fs.rmSync(temporal, { force: true });
      if (await sacarFotograma(video, temporal, segundo)) {
        fs.renameSync(temporal, destino);
        return destino;
      }
    }
    return null;
  } finally {
    fs.rmSync(temporal, { force: true });
  }
}

/**
 * El póster de un clip o una versión (ruta absoluta al JPG), creándolo si aún no existe. `video` es la ruta absoluta del mp4,
 * ya comprobada con rutaEnDatos + archivoQueExiste. null si no se ha podido sacar ningún fotograma.
 */
export async function posterDe(tipo: TipoPoster, id: string, video: string): Promise<string | null> {
  const destino = rutaPoster(tipo, id);
  if (!destino) return null;
  if (esArchivo(destino)) return destino;
  const ya = enMarcha.get(destino);
  if (ya) return ya;
  const p = crearPoster(video, destino)
    .catch(() => null)
    .finally(() => enMarcha.delete(destino));
  enMarcha.set(destino, p);
  return p;
}

/** Respuesta con el JPG del póster (privado: es de la marca y no se guarda en cachés compartidas). */
export function responderPoster(jpg: string): Response {
  const bytes = fs.readFileSync(jpg);
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": "image/jpeg", "content-length": String(bytes.length), "cache-control": "private, max-age=86400" },
  });
}
