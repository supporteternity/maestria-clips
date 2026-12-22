// GET/POST /api/ubicaciones (regla 20): ubicaciones que se escriben en los vídeos al publicar.
import { ok, conSesion, leerJson } from "@/lib/api";
import { listarUbicaciones, crearUbicacion } from "@/lib/ubicaciones";
import { exigirEditar } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("ubicacion.listar", async (_req, ctx) => ok({ ubicaciones: listarUbicaciones(ctx.db, ctx.marca_id) }));

export const POST = conSesion("ubicacion.crear", async (req, ctx) => {
  exigirEditar(ctx);
  return ok({ ubicacion: crearUbicacion(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id }, await leerJson(req)) }, 201);
});
