// POST /api/clips/:id/descripciones { tema?, idioma? } (contrato, regla 24; FR-024): gancho y descripción con 5 hashtags
// para cada versión del clip, escritos por Claude (`claude -p`, síncrona, sin créditos ni vista previa).
import { ok, conSesion, leerJson } from "@/lib/api";
import { escribirDescripciones } from "@/lib/descripciones";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("clip.descripciones", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  return ok(await escribirDescripciones(ctx.db, ctx, id, await leerJson(req)));
});
