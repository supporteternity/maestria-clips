// POST /api/carruseles/:id/cerrar/vista-previa: qué dejará cerrar (no gasta, pero no tiene vuelta atrás) y el token para confirmarlo.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { comprobarCerrar, conExtras, quePasara } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.cerrar_vista_previa",
  conExtras(async (_req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    const { slides, lugar } = comprobarCerrar(ctx.db, ctx.marca_id, id);
    const { token, caduca_en } = emitirToken("carrusel_cerrar", ctx.marca_id, { carrusel_id: id });
    return ok({ ...quePasara.cerrar(slides, lugar), gasto: { creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 0 }, token_confirmacion: token, caduca_en });
  }),
);
