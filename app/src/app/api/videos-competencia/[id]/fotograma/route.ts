// GET /api/videos-competencia/:id/fotograma (diseño 2026-12-18, plan T3): el JPG del gancho que dejó la búsqueda en
// datos/posteres/competencia-<id>.jpg. Nunca saca un fotograma aquí: si no está, 404.
import { fallo, conSesion } from "@/lib/api";
import { archivoQueExiste } from "@/lib/servir-video";
import { responderPoster, rutaPoster } from "@/lib/posteres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noEncontrado = () =>
  fallo("no_encontrado", "No hay imagen de este vídeo.", 404, {}, { mensaje_en: "There is no picture for this video." });

// Mismo tipo de actividad que el listado de vídeos de la competencia: un GET no se anota en Logs (regla 3).
export const GET = conSesion<{ id: string }>("video_competencia.listar", async (_req, ctx, { id }) => {
  const fila = ctx.db
    .prepare("SELECT id FROM video_competencia WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL AND fotograma_origen IS NOT NULL")
    .get(id, ctx.marca_id) as { id: string } | undefined;
  const ruta = fila ? rutaPoster("competencia", fila.id) : null;
  const jpg = ruta ? archivoQueExiste(ruta) : null;
  return jpg ? responderPoster(jpg) : noEncontrado();
});
