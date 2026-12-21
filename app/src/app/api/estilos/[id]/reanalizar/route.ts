// POST /api/estilos/:id/reanalizar (Fase 7, réplica fiel): vuelve a analizar un estilo copiado de un reel desde el reel
// guardado (referencia/reel.mp4): encola `estilo_enlace` sin ScrapeCreators ni descarga (0 créditos; sí usa tu Claude y,
// si es un clon de Competencia, cuenta en su tope diario). Los ajustes del panel y el modo se quedan.
// 202 { trabajo_id }; 409 sin_reel si no hay reel guardado, 409 analizando si ya hay uno en marcha.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { pedidoReanalizar } from "@/lib/estilo-enlace";
import { colaDeLaApp, MENSAJE_SIN_ESPACIO, MINIMO_LIBRE_PESADO_BYTES } from "@/lib/trabajos";
import { espacioLibre } from "@/lib/sistema";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.reanalizar", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const entrada = pedidoReanalizar(ctx.db, ctx.marca_id, id);
  // Regla 38: es un trabajo pesado (Whisper): sin espacio no se encola.
  if (espacioLibre() < MINIMO_LIBRE_PESADO_BYTES) throw new ErrorApiLocal("sin_espacio", MENSAJE_SIN_ESPACIO, 507);
  const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "estilo_enlace", entrada });
  return ok({ trabajo_id: t.id }, 202);
});
