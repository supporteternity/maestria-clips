// POST /api/videos-competencia/:id/clonar/vista-previa (diseño 2026-12-18 competencia §7.4 paso 1, §8): paso 1 de 2 de
// «Clonar edición». No gasta nada: dice el coste (1 crédito), el nombre libre «Edición de @usuario» y la carpeta Viral, y
// da el token `clonar_competencia`. Ya clonado → 200 { ya_clonado: { estilo_id } }. 409 sin_branding / clon_en_curso,
// 429 tope_claude (el análisis usa hasta 2 ideas con IA de hoy).
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { estadoTope, exigirClaveScrapeCreators } from "@/lib/competencia";
import { leerBranding } from "@/lib/branding";
import { leerVideoContenido, llamadasClaudeReservadas } from "@/lib/competencia-contenido";
import { CREDITOS_ESTILO_ENLACE, nombreLibre } from "@/lib/estilo-enlace";
import { CARPETA_POR_DEFECTO } from "@/lib/estilos-carpetas";
import { ajustesGanchos, llamadasClaudeHoy } from "@/lib/ganchos-aprenden";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LLAMADAS_CLAUDE_CLON = 2;

export const POST = conSesion<{ id: string }>("video_competencia.clonar_vista_previa", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const video = leerVideoContenido(ctx.db, ctx.marca_id, id);
  const clon = ctx.db.prepare("SELECT id FROM estilo WHERE marca_id = ? AND video_competencia_id = ? AND eliminado_en IS NULL LIMIT 1").get(ctx.marca_id, video.id) as { id: string } | undefined;
  if (clon) return ok({ ya_clonado: { estilo_id: clon.id } });
  if (!leerBranding(ctx.marca_id)) {
    throw new ErrorApiLocal("sin_branding", "Primero pon los colores de tu marca en Mi marca: el clon se hace con ellos.", 409, {
      mensaje_en: "First set your brand colours in My brand: the clone is made with them.",
    });
  }
  const enCurso = ctx.db
    .prepare("SELECT 1 FROM trabajo WHERE estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'estilo_enlace' AND json_extract(entrada_json, '$.video_competencia_id') = ? LIMIT 1")
    .get(ctx.marca_id, video.id);
  if (enCurso) throw new ErrorApiLocal("clon_en_curso", "Ya se está clonando la edición de este vídeo. Espera a que termine.", 409, { mensaje_en: "This video's editing is already being cloned. Wait for it to finish." });
  const { claude_tope_dia } = ajustesGanchos(ctx.db, ctx.marca_id);
  if (llamadasClaudeHoy(ctx.db, ctx.marca_id) + llamadasClaudeReservadas(ctx.db, ctx.marca_id) + LLAMADAS_CLAUDE_CLON > claude_tope_dia) {
    throw new ErrorApiLocal("tope_claude", `Hoy ya has usado las ${claude_tope_dia} ideas con IA. Vuelve mañana.`, 429, { mensaje_en: `You have already used today's ${claude_tope_dia} AI ideas. Come back tomorrow.` });
  }
  exigirClaveScrapeCreators(ctx.db, ctx.marca_id);
  const nombre = nombreLibre(ctx.db, ctx.marca_id, `Edición de @${video.usuario}`);
  const carpeta = CARPETA_POR_DEFECTO;
  const tope = estadoTope(ctx.db, ctx.marca_id, CREDITOS_ESTILO_ENLACE);
  const { token, caduca_en } = emitirToken("clonar_competencia", ctx.marca_id, { video_id: video.id, nombre, carpeta });
  return ok({
    coste_creditos: CREDITOS_ESTILO_ENLACE,
    nombre,
    carpeta,
    que_pasara: `Se pedirá el vídeo a ScrapeCreators (1 crédito) y Claude copiará cómo está editado (hasta 2 ideas con IA de hoy). Nace «${nombre}» en ${carpeta}, con los colores, la letra y el logo de tu marca.`,
    que_pasara_en: `The video will be fetched with ScrapeCreators (1 credit) and Claude will copy how it is edited (up to 2 of today's AI ideas). "${nombre}" is created in ${carpeta}, with your brand's colours, font and logo.`,
    avisos: tope.avisos,
    quedan: tope.quedan,
    avisos_en: tope.avisos_en,
    token_confirmacion: token,
    caduca_en,
    requiere_confirmacion_extra: tope.supera,
  });
});
