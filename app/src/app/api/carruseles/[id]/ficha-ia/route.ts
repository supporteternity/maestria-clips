// POST /api/carruseles/:id/ficha-ia { confirmar, token_confirmacion } (regla 56): 202 { trabajo_id }; solo la orden
// `ficha_ia` del motor, sin `bajar`: no gasta otro crédito de ScrapeCreators.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { comprobarRehacerFicha, conExtras, encolarCarrusel, exigirConfirmacion, exigirMismoCarrusel } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.ficha_ia",
  conExtras(async (req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const token = exigirConfirmacion(await leerJson(req));
    comprobarRehacerFicha(ctx.db, ctx.marca_id, id);
    exigirMismoCarrusel(consumirToken<{ carrusel_id: string }>("carrusel_ficha_ia", ctx.marca_id, token), id);
    return ok({ trabajo_id: encolarCarrusel(ctx.db, ctx, id, [{ orden: "ficha_ia" }]) }, 202);
  }),
);
