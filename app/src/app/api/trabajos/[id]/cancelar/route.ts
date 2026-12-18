// POST /api/trabajos/:id/cancelar (M5-3): para el motor que está corriendo para ese trabajo; el trabajo queda fallido
// con «cancelado». Un trabajo en espera o ya terminado no se puede cancelar aquí (409).
import { ok, fallo, conSesion } from "@/lib/api";
import { leerTrabajo } from "@/lib/trabajos";
import { cancelarMotor } from "@/lib/motores";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("trabajo.cancelar", async (_req, ctx, { id }) => {
  if (!leerTrabajo(ctx.db, ctx.marca_id, id)) return fallo("no_encontrado", "No existe ese trabajo.", 404);
  exigirEditar(ctx);
  if (!cancelarMotor(id)) return fallo("no_en_curso", "Ese trabajo no tiene nada en marcha que parar.", 409);
  return ok({ cancelado: true });
});
