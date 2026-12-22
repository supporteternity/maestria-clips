// POST /api/publicaciones/:id/borrada: marca como borrada en Instagram una publicación que la persona quitó a mano
// (Zernio no deja despublicar en Instagram). Pone retirada_en y la app deja de leer sus métricas.
import { ok, conSesion, ErrorApiLocal, type Contexto } from "@/lib/api";
import { marcarBorrada } from "@/lib/publicaciones";
import { exigirEditar, rolEnCentral } from "@/lib/central/rol-edicion";
import { hayCentral } from "@/lib/central/config";
import { puede } from "@/lib/permisos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("publicacion.marcar_borrada", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  exigirPropiaODireccion(ctx, id);
  const publicacion = marcarBorrada(ctx.db, ctx.marca_id, id);
  if (!publicacion) throw new ErrorApiLocal("no_encontrado", "Esa publicación no existe.", 404, { mensaje_en: "That post does not exist." });
  return ok({ publicacion });
});

/** L1: en modo central, solo la publicación propia o con rol de dirección (superadmin, admin o director). */
function exigirPropiaODireccion(ctx: Contexto, id: string): void {
  if (!hayCentral() || puede(rolEnCentral(ctx), "revisar")) return;
  const p = ctx.db.prepare("SELECT persona_id FROM publicacion WHERE id = ? AND marca_id = ?").get(id, ctx.marca_id) as { persona_id: string } | undefined;
  if (p && p.persona_id !== ctx.persona_id) {
    throw new ErrorApiLocal("sin_permiso", "Solo puedes marcar como borradas tus publicaciones.", 403, { mensaje_en: "You can only mark your own posts as deleted." });
  }
}
