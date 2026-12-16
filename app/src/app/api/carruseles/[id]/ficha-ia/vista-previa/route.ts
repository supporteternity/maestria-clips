// POST /api/carruseles/:id/ficha-ia/vista-previa (regla 56): rehacer la ficha de un carrusel de Instagram con el original
// ya bajado, 1 llamada a Claude y 0 créditos de ScrapeCreators. Sin original: 409 `sin_originales`.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { comprobarRehacerFicha, conExtras, quePasara } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.ficha_ia_vista_previa",
  conExtras(async (_req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const gasto = comprobarRehacerFicha(ctx.db, ctx.marca_id, id);
    const { token, caduca_en } = emitirToken("carrusel_ficha_ia", ctx.marca_id, { carrusel_id: id });
    return ok({ ...quePasara.ficha_ia(), gasto, token_confirmacion: token, caduca_en });
  }),
);
