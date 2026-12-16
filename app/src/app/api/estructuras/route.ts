// GET /api/estructuras (regla 27): solo lectura, las estructuras guardadas de la marca.
// POST /api/estructuras { video_competencia_id }: extrae la estructura de un vídeo de la competencia con la sesión de Claude del usuario.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { crearEstructura } from "@/lib/guiones";
import { listarEstructuras } from "@/lib/biblioteca";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("estructura.crear", async (req, ctx) => {
  exigirEditar(ctx);
  const { video_competencia_id } = await leerJson(req);
  return ok({ estructura: await crearEstructura(ctx.db, ctx, "POST /api/estructuras", video_competencia_id) }, 201);
});

export const GET = conSesion("estructura.listar", async (_req, ctx) => ok({ estructuras: listarEstructuras(ctx.db, ctx.marca_id) }));
