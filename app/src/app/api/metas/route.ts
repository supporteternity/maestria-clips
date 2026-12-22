// GET/PUT /api/metas (diseño 2026-12-14-metas): metas del mes de la marca. null = sin meta; engagement en fracción 0–1.
import { ok, conSesion, leerJson } from "@/lib/api";
import { leerMetas, guardarMetas } from "@/lib/metas";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("meta.leer", async (_req, ctx) => ok({ metas: leerMetas(ctx.db, ctx.marca_id) }));

export const PUT = conSesion("meta.guardar", async (req, ctx) => {
  exigirEditar(ctx);
  return ok({ metas: guardarMetas(ctx.db, ctx, await leerJson(req)) });
});
