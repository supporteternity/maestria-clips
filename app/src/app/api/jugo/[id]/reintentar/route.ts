// POST /api/jugo/:id/reintentar { parte }: vuelve a hacer una parte fallida (1 llamada más a Claude, dentro del tope).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { reintentarParte } from "@/lib/jugo";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("jugo.reintentar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const { parte } = await leerJson(req);
  const ids = { marca_id: ctx.marca_id, persona_id: ctx.persona_id };
  return ok(reintentarParte(ctx.db, ctx.marca_id, id, parte, (entrada) => colaDeLaApp(ctx.db).encolar({ ...ids, tipo: "jugo", entrada }).id), 202);
});
