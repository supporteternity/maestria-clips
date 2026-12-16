// DELETE /api/estilos/:id (contrato, regla 29, FR-020): borrado lógico del estilo; su carpeta se queda y su nombre queda libre.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { borrarEstilo } from "@/lib/estilos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = conSesion<{ id: string }>("estilo.borrar", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  return ok({ estilo: borrarEstilo(ctx.db, ctx.marca_id, id) });
});
