// DELETE /api/competencia/:id: dejar de vigilar una cuenta (borrado lógico de la cuenta y sus vídeos).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { borrarCompetencia } from "@/lib/competencia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = conSesion<{ id: string }>("competencia.borrar", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  return ok(borrarCompetencia(ctx.db, ctx.marca_id, id));
});
