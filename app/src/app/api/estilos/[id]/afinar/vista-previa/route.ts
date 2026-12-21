// POST /api/estilos/:id/afinar/vista-previa (Fase 7, R8): paso 1 de 2 de «Afinar». Dice qué aspectos se afinan y lo que
// cuesta (1 llamada a tu Claude · 0 créditos, dentro del tope diario) y da un token. No llama a Claude.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { vistaPreviaAfinar } from "@/lib/afinar-estilo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.afinar_vista_previa", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  return ok(vistaPreviaAfinar(ctx.db, ctx.marca_id, id));
});
