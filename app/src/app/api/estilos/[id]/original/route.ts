// GET /api/estilos/:id/original (front fácil, Fase 5 · Comparar): el reel copiado (referencia/reel.mp4), para verlo al lado
// de tu vídeo con ese estilo. Tras el análisis se puede haber borrado (derechos): 404 y la pantalla usa /original/foto.
import path from "node:path";
import { fallo, conSesion } from "@/lib/api";
import { responderVideo, archivoQueExiste } from "@/lib/servir-video";
import { carpetaDeEstilo } from "@/lib/estilos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("estilo.video", async (req, ctx, { id }) => {
  const carpeta = carpetaDeEstilo(ctx.db, ctx.marca_id, id);
  const archivo = carpeta ? archivoQueExiste(path.join(carpeta, "referencia", "reel.mp4")) : null;
  if (!archivo) return fallo("archivo_falta", "El reel original ya no está guardado.", 404, {}, { mensaje_en: "The original reel is no longer stored." });
  return responderVideo(req, archivo);
});
