// GET /api/brutos/:id/poster (front fácil, plan 2026-12-20): JPG de 360 px con un fotograma de los primeros segundos del bruto,
// igual que GET /api/clips/:id/poster. Se guarda en datos/posteres/bruto-<id>.jpg (lib/posteres.ts).
import { fallo, conSesion } from "@/lib/api";
import { leerBruto, rutaEnDatos } from "@/lib/brutos";
import { archivoQueExiste } from "@/lib/servir-video";
import { posterDe, responderPoster } from "@/lib/posteres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("bruto.listar", async (_req, ctx, { id }) => {
  const bruto = leerBruto(ctx.db, ctx.marca_id, id);
  if (!bruto) return fallo("no_encontrado", "No existe ese vídeo.", 404, {}, { mensaje_en: "That video does not exist." });
  const video = archivoQueExiste(rutaEnDatos(bruto.ruta));
  const jpg = video ? await posterDe("bruto", bruto.id, video) : null;
  if (!jpg) {
    return fallo("archivo_falta", "No encuentro este vídeo o no se ha podido sacar su imagen.", 404, {}, { mensaje_en: "I cannot find this video or could not get its picture." });
  }
  return responderPoster(jpg);
});
