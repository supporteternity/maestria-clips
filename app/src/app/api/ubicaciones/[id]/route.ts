// DELETE /api/ubicaciones/:id (prueba real 20-dic): quita una ubicación del cliente; las cuentas que la usaban pasan a la de la marca.
import { ok, conSesion } from "@/lib/api";
import { borrarUbicacion } from "@/lib/ubicaciones";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = conSesion<{ id: string }>("ubicacion.borrar", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  return ok({ ubicacion: borrarUbicacion(ctx.db, ctx.marca_id, id) });
});
