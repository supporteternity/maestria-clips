// GET /api/carruseles/:id (detalle) y DELETE (borrado lógico). Regla 56.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { borrarCarrusel, conExtras, leerCarrusel } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ id: string }>("carrusel.ver", async (_req, ctx, { id }) => ok({ carrusel: leerCarrusel(ctx.db, ctx.marca_id, id) }));

export const DELETE = conSesion<{ id: string }>(
  "carrusel.borrar",
  conExtras(async (_req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    borrarCarrusel(ctx.db, ctx.marca_id, id);
    return ok({ ok: true });
  }),
);
