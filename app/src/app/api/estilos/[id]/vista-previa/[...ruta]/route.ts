// GET /api/estilos/:id/vista-previa/<clave>/<archivo> (D9, 20-dic): los archivos de la vista previa del estilo (index.html,
// compositions/, assets/) y el player de HyperFrames del repo, solo para la marca de la sesión y sin salir de la carpeta.
import fs from "node:fs";
import path from "node:path";
import { fallo, conSesion } from "@/lib/api";
import { responderVideo } from "@/lib/servir-video";
import { archivoDeVistaPrevia } from "@/lib/vista-previa-estilo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".woff2": "font/woff2",
  ".mp4": "video/mp4", ".webm": "video/webm", ".m4a": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav",
};

export const GET = conSesion<{ id: string; ruta: string[] }>("estilo.vista_previa_archivo", async (req, ctx, { id, ruta }) => {
  const archivo = archivoDeVistaPrevia(ctx.db, ctx.marca_id, id, ruta ?? []);
  const tipo = archivo && TIPOS[path.extname(archivo).toLowerCase()];
  if (!archivo || !tipo) return fallo("no_encontrado", "No existe ese archivo de la vista previa.", 404, {}, { mensaje_en: "That preview file doesn't exist." });
  // Vídeo y audio con Range: el navegador salta en ellos al mover el reproductor.
  if (/^(video|audio)\//.test(tipo)) return responderVideo(req, archivo, tipo);
  return new Response(fs.readFileSync(archivo), { headers: { "content-type": tipo, "cache-control": "no-store" } });
});
