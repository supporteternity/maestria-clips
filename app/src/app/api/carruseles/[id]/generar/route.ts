// POST /api/carruseles/:id/generar { confirmar, token_confirmacion } (regla 56): 202 { trabajo_id }; fase `generando`.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { comprobarGenerar, conExtras, encolarCarrusel, exigirConfirmacion, exigirMismoCarrusel, exigirMismosSlides } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.generar",
  conExtras(async (req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const token = exigirConfirmacion(await leerJson(req));
    const { slides } = comprobarGenerar(ctx.db, ctx.marca_id, id);
    const carga = consumirToken<{ carrusel_id: string; slides?: number }>("carrusel_generar", ctx.marca_id, token);
    exigirMismoCarrusel(carga, id);
    exigirMismosSlides(carga, slides);
    return ok({ trabajo_id: encolarCarrusel(ctx.db, ctx, id, [{ orden: "generar" }]) }, 202);
  }),
);
