// GET /api/clips/:id/vistazo (D7): la tira «primer vistazo» (6 fotogramas de los 3 primeros segundos) que deja el control de
// calidad del motor reelkit junto al reel (salida/primer_vistazo.jpg). El nombre es fijo y la carpeta sale de la ruta del clip
// (ya dentro de datos/), así que no hay forma de pedir otro archivo.
import path from "node:path";
import { fallo, conSesion } from "@/lib/api";
import { leerClip, rutaEnDatos } from "@/lib/brutos";
import { archivoQueExiste } from "@/lib/servir-video";
import { responderPoster } from "@/lib/posteres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tipo de actividad de una ruta vecina: un GET no se anota en Logs (regla 3).
export const GET = conSesion<{ id: string }>("clip.listar", async (_req, ctx, { id }) => {
  const clip = leerClip(ctx.db, ctx.marca_id, id);
  const video = clip ? rutaEnDatos(clip.ruta) : null;
  const jpg = video ? archivoQueExiste(path.join(path.dirname(video), "primer_vistazo.jpg")) : null;
  if (!jpg) return fallo("no_encontrado", "Este clip no tiene primer vistazo.", 404, {}, { mensaje_en: "This clip has no first look." });
  return responderPoster(jpg);
});
