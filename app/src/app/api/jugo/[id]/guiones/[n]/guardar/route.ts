// POST /api/jugo/:id/guiones/:n/guardar: «Guardar en Guiones» (desde ahí, «Rehacer»). Idempotente.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { guardarGuion } from "@/lib/jugo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string; n: string }>("jugo.guardar_guion", async (_req, ctx, { id, n }) => {
  exigirEditar(ctx);
  const numero = Number(n);
  if (![1, 2, 3].includes(numero)) throw new ErrorApiLocal("datos_invalidos", "El guion es el 1, el 2 o el 3.", 400, { campo: "n" });
  return ok(guardarGuion(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id }, id, numero), 201);
});
