// GET /api/metricas[?publicacion=<id>]: lecturas guardadas (más recientes primero). null = no disponible.
// B5: en modo local añade `proxima_lectura_en` (la próxima lectura automática de la marca; null si no hay ninguna viva).
import { ok, conSesion } from "@/lib/api";
import { listarMetricas, proximaLecturaMarca } from "@/lib/metricas";
import { hayCentral } from "@/lib/central/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("metrica.listar", async (req, ctx) => {
  const publicacion = new URL(req.url).searchParams.get("publicacion");
  const metricas = listarMetricas(ctx.db, ctx.marca_id, publicacion || undefined);
  // En modo central las lee el central (metricas-hora): esta app no sabe cuándo, así que el campo no viene.
  return ok(hayCentral() ? { metricas } : { metricas, proxima_lectura_en: proximaLecturaMarca(ctx.db, ctx.marca_id, new Date()) });
});
