// POST /api/carruseles/:id/cerrar { confirmar, token_confirmacion } (regla 56): JPG 1080×1350 sin metadatos con la ubicación por defecto
// de la marca. No gasta, pero no tiene vuelta atrás: pide antes la vista previa (dueño 20-dic). 202 { trabajo_id }.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { cerrarCarrusel, conExtras, exigirConfirmacion, exigirMismoCarrusel } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.cerrar",
  conExtras(async (req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const token = exigirConfirmacion(await leerJson(req));
    exigirMismoCarrusel(consumirToken<{ carrusel_id: string }>("carrusel_cerrar", ctx.marca_id, token), id);
    return ok({ trabajo_id: cerrarCarrusel(ctx.db, ctx, id) }, 202);
  }),
);
