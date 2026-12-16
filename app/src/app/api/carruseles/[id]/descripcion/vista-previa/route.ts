// POST /api/carruseles/:id/descripcion/vista-previa (regla 56): descripción con 5 hashtags y 5 variaciones, 2 llamadas a Claude.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { comprobarDescripcion, conExtras, quePasara } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.descripcion_vista_previa",
  conExtras(async (_req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const gasto = comprobarDescripcion(ctx.db, ctx.marca_id, id);
    const { token, caduca_en } = emitirToken("carrusel_descripcion", ctx.marca_id, { carrusel_id: id });
    return ok({ ...quePasara.descripcion(), gasto, token_confirmacion: token, caduca_en });
  }),
);
