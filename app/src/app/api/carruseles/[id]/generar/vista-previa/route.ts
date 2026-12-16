// POST /api/carruseles/:id/generar/vista-previa (regla 56): imágenes que pedirá a Codex (una por slide) y el cupo de 24 h.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { comprobarGenerar, conExtras, quePasara } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.generar_vista_previa",
  conExtras(async (_req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const { slides, gasto } = comprobarGenerar(ctx.db, ctx.marca_id, id);
    const { token, caduca_en } = emitirToken("carrusel_generar", ctx.marca_id, { carrusel_id: id, slides });
    return ok({ ...quePasara.generar(slides), gasto, token_confirmacion: token, caduca_en });
  }),
);
