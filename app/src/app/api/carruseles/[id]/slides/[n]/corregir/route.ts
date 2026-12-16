// POST /api/carruseles/:id/slides/:n/corregir { confirmar, token_confirmacion } (regla 56): hace exactamente lo de la
// vista previa (el cambio va en el token). 202 { trabajo_id }; fase `generando`.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { comprobarCorregir, conExtras, encolarCarrusel, exigirConfirmacion, exigirMismoCarrusel, type PedidoCorregir } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string; n: string }>(
  "carrusel.corregir",
  conExtras(async (req, ctx, { id, n }: { id: string; n: string }) => {
    exigirEditar(ctx);
    const token = exigirConfirmacion(await leerJson(req));
    const carga = consumirToken<{ carrusel_id: string } & PedidoCorregir>("carrusel_corregir", ctx.marca_id, token);
    exigirMismoCarrusel(carga, id);
    if (String(carga.n) !== n) throw new ErrorApiLocal("token_invalido", "El token de confirmación no es válido. Pide otra vista previa.", 400);
    // Lo mismo que la vista previa (imágenes completas, slide válido, kit de marca): pudo cambiar entre medias.
    comprobarCorregir(ctx.db, ctx.marca_id, id, n, { cambio: carga.cambio, rediseno: carga.rediseno });
    return ok({ trabajo_id: encolarCarrusel(ctx.db, ctx, id, [{ orden: "corregir", n: carga.n, cambio: carga.cambio, rediseno: carga.rediseno }]) }, 202);
  }),
);
