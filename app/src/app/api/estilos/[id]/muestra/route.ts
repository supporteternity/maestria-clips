// POST /api/estilos/:id/muestra { clip_id } o { bruto_id } (diseño 2026-12-13 estilo-desde-enlace §2): pone un vídeo tuyo
// como muestra del estilo, con su transcripción (los primeros 15 s si es más largo). Después se valida como siempre.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { ponerMuestra } from "@/lib/estilo-enlace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.muestra", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  return ok({ estilo: await ponerMuestra(ctx.db, ctx.marca_id, id, await leerJson(req)) });
});
