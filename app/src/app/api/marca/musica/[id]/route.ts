// DELETE /api/marca/musica/:id (regla 55): borrado lógico de una pista de la marca. El archivo se queda en disco.
import { ok, fallo, conSesion } from "@/lib/api";
import { borrarPista } from "@/lib/musica";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = conSesion<{ id: string }>("marca.borrar_musica", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  if (!borrarPista(ctx.db, ctx.marca_id, id)) {
    return fallo("no_encontrado", "No existe esa pista.", 404, {}, { mensaje_en: "That track does not exist." });
  }
  return ok({ id, borrada: true });
});
