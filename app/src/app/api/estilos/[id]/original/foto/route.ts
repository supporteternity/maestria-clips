// GET /api/estilos/:id/original/foto (front fácil, Fase 5 · Comparar): un fotograma del reel copiado (el del medio de
// referencia/fotogramas, que se guardan siempre), para cuando el reel ya no está.
import fs from "node:fs";
import path from "node:path";
import { fallo, conSesion } from "@/lib/api";
import { carpetaDeEstilo } from "@/lib/estilos";
import { responderPoster } from "@/lib/posteres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("estilo.video", async (_req, ctx, { id }) => {
  const carpeta = carpetaDeEstilo(ctx.db, ctx.marca_id, id);
  const dir = carpeta ? path.join(carpeta, "referencia", "fotogramas") : null;
  let fotos: string[] = [];
  try {
    if (dir) fotos = fs.readdirSync(dir).filter((f) => /^f_[\w.]+\.jpg$/.test(f)).sort();
  } catch {
    // sin carpeta de fotogramas: 404 abajo
  }
  if (!dir || !fotos.length) return fallo("archivo_falta", "No hay fotos del reel original.", 404, {}, { mensaje_en: "There are no pictures of the original reel." });
  return responderPoster(path.join(dir, fotos[Math.floor((fotos.length - 1) / 2)]));
});
