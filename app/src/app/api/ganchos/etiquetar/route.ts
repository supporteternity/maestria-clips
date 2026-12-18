// POST /api/ganchos/etiquetar (diseño 2026-12-14-etiquetas-gancho): encola el trabajo «ganchos», una llamada a Claude (la
// sesión del usuario) por vídeo sin etiqueta, como mucho TOPE_GANCHOS_POR_VEZ. 409 claude_no_conectado, sin_pendientes o
// ganchos_en_curso antes de encolar nada.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { colaDeLaApp } from "@/lib/trabajos";
import { exigirSinEtiquetado, prepararEtiquetado } from "@/lib/ganchos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("gancho.etiquetar", async (_req, ctx) => {
  exigirEditar(ctx);
  const { entrada, videos, llamadas } = await prepararEtiquetado(ctx.db, ctx.marca_id);
  exigirSinEtiquetado(ctx.db, ctx.marca_id); // D3-5: otro POST pudo encolar durante el await de arriba
  const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "ganchos", entrada });
  return ok({ trabajo_id: t.id, videos, llamadas }, 202);
});
