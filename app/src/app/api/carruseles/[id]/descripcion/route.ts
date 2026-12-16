// POST /api/carruseles/:id/descripcion { confirmar, token_confirmacion } (regla 56): 202 { trabajo_id }.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { comprobarDescripcion, conExtras, encolarCarrusel, exigirConfirmacion, exigirMismoCarrusel } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.descripcion",
  conExtras(async (req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const token = exigirConfirmacion(await leerJson(req));
    comprobarDescripcion(ctx.db, ctx.marca_id, id);
    exigirMismoCarrusel(consumirToken<{ carrusel_id: string }>("carrusel_descripcion", ctx.marca_id, token), id);
    return ok({ trabajo_id: encolarCarrusel(ctx.db, ctx, id, [{ orden: "descripcion" }]) }, 202);
  }),
);
