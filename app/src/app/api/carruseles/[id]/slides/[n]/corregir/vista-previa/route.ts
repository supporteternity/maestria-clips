// POST /api/carruseles/:id/slides/:n/corregir/vista-previa { cambio, rediseno? } (regla 56): 1 imagen de Codex.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { comprobarCorregir, conExtras, quePasara } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string; n: string }>(
  "carrusel.corregir_vista_previa",
  conExtras(async (req, ctx, { id, n }: { id: string; n: string }) => {
    exigirEditar(ctx);
    const { pedido, gasto } = comprobarCorregir(ctx.db, ctx.marca_id, id, n, await leerJson(req));
    const { token, caduca_en } = emitirToken("carrusel_corregir", ctx.marca_id, { carrusel_id: id, ...pedido });
    return ok({ ...quePasara.corregir(pedido.n), gasto, token_confirmacion: token, caduca_en });
  }),
);
