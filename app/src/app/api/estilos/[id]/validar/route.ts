// POST /api/estilos/:id/validar (contrato, regla 15): prueba el estilo con la muestra de su carpeta (y la marca, §7.4).
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { encolarValidacion } from "@/lib/estilos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.validar", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const t = encolarValidacion(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id }, id);
  return ok({ trabajo_id: t.id }, 202);
});
