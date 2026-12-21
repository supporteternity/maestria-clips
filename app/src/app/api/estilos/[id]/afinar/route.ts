// POST /api/estilos/:id/afinar { confirmar: true, token_confirmacion } (Fase 7, R8): paso 2 de 2. Gasta el token, apunta
// la llamada en el tope de Claude y encola `estilo_afinar` (lib/afinar-estilo.ts): Claude cambia solo los aspectos
// afinables del spec y se encola la prueba nueva, que recalcula el parecido. 202 { trabajo_id } (regla 2).
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { pedidoAfinar, TIPO_AFINAR } from "@/lib/afinar-estilo";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.afinar", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const cuerpo = await leerJson(req);
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Esto usa tu Claude: pide antes la vista previa y confirma con su token.", 400, {
      mensaje_en: "This uses your Claude: ask for the preview first and confirm with its token.",
    });
  }
  const ids = { marca_id: ctx.marca_id, persona_id: ctx.persona_id };
  const t = colaDeLaApp(ctx.db).encolar({ ...ids, tipo: TIPO_AFINAR, entrada: pedidoAfinar(ctx.db, ids, id, cuerpo.token_confirmacion) });
  return ok({ trabajo_id: t.id }, 202);
});
