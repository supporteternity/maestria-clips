// POST /api/ediciones/:id/guardar-estilo { nombre? } (mejoras 19-dic): crea un estilo nuevo con todo el spec de la edición.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { guardarComoEstilo } from "@/lib/guardar-estilo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("edicion.guardar_estilo", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const { nombre } = await leerJson(req);
  return ok({ estilo: guardarComoEstilo(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id }, id, nombre) }, 201);
});
