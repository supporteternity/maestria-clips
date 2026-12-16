// POST /api/guiones/:id/rehacer { accion: otro_gancho | acortar | reforzar_cta, idioma? } (contrato, regla 25; FR-015):
// Claude reescribe el guion y se guarda como un guion nuevo con la versión siguiente. El original no se toca.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { rehacerGuion } from "@/lib/guiones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("guion.rehacer", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  return ok({ guion: await rehacerGuion(ctx.db, ctx, id, await leerJson(req)) }, 201);
});
