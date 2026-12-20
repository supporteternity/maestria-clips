// DELETE /api/brutos/:id (mejoras 19-dic): borra el vídeo original (borrado suave y su archivo); clips, ediciones y versiones se quedan.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion } from "@/lib/api";
import { borrarBruto } from "@/lib/brutos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = conSesion<{ id: string }>("bruto.borrar", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  const b = borrarBruto(ctx.db, ctx.marca_id, id);
  if (!b) return fallo("no_encontrado", "No existe ese vídeo.", 404);
  return ok({ borrado: b.id });
});
