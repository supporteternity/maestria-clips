// POST /api/videos-competencia/:id/clonar { confirmar: true, token_confirmacion, confirmar_tope? } (diseño 2026-12-18
// competencia §7.4 paso 2, §8): paso 2 de 2 de «Clonar edición». Gasta el token `clonar_competencia` y encola
// `estilo_enlace` con el reel (lib/estilo-enlace.ts analizarReel) → 202 { trabajo_id, estilo_id }. El crédito lo anota
// el trabajo al pedir el reel.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { estadoTope } from "@/lib/competencia";
import { leerVideoContenido, llamadasClaudeReservadas } from "@/lib/competencia-contenido";
import { CREDITOS_ESTILO_ENLACE, type EntradaEnlace } from "@/lib/estilo-enlace";
import { ajustesGanchos, llamadasClaudeHoy } from "@/lib/ganchos-aprenden";
import { colaDeLaApp, MENSAJE_SIN_ESPACIO, MINIMO_LIBRE_PESADO_BYTES } from "@/lib/trabajos";
import { espacioLibre } from "@/lib/sistema";
import { nuevoId } from "@/lib/ulid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LLAMADAS_CLAUDE_CLON = 2;

export const POST = conSesion<{ id: string }>("video_competencia.clonar", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const cuerpo = await leerJson(req);
  const video = leerVideoContenido(ctx.db, ctx.marca_id, id);
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Esto gasta 1 crédito: pide antes la vista previa y confirma con su token.", 409, { mensaje_en: "This spends 1 credit: ask for the preview first and confirm with its token." });
  }
  const { claude_tope_dia } = ajustesGanchos(ctx.db, ctx.marca_id);
  if (llamadasClaudeHoy(ctx.db, ctx.marca_id) + llamadasClaudeReservadas(ctx.db, ctx.marca_id) + LLAMADAS_CLAUDE_CLON > claude_tope_dia) {
    throw new ErrorApiLocal("tope_claude", `Hoy ya has usado las ${claude_tope_dia} ideas con IA. Vuelve mañana.`, 429, { mensaje_en: `You have already used today's ${claude_tope_dia} AI ideas. Come back tomorrow.` });
  }
  if (estadoTope(ctx.db, ctx.marca_id, CREDITOS_ESTILO_ENLACE).supera && cuerpo.confirmar_tope !== true) {
    throw new ErrorApiLocal("tope_alcanzado", "Con esto alcanzarías o superarías tu tope mensual de créditos. Si de verdad quieres gastarlo, confirma también «confirmar_tope».", 409, {
      mensaje_en: "This would reach or go over your monthly credit limit. If you really want to spend it, also confirm \"confirmar_tope\".",
    });
  }
  // Regla 38: es un trabajo pesado (Whisper): sin espacio no se encola.
  if (espacioLibre() < MINIMO_LIBRE_PESADO_BYTES) throw new ErrorApiLocal("sin_espacio", MENSAJE_SIN_ESPACIO, 507);
  // Doble toque: ya clonado o en curso (con otro token) no gasta otra vez. Sin await desde aquí hasta encolar.
  const yaHay = ctx.db
    .prepare(
      `SELECT 1 FROM estilo WHERE marca_id = ? AND video_competencia_id = ? AND eliminado_en IS NULL
       UNION ALL SELECT 1 FROM trabajo WHERE estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'estilo_enlace'
         AND json_extract(entrada_json, '$.video_competencia_id') = ? LIMIT 1`,
    )
    .get(ctx.marca_id, video.id, ctx.marca_id, video.id);
  if (yaHay) throw new ErrorApiLocal("clon_en_curso", "Ya se está clonando (o ya clonaste) la edición de este vídeo.", 409, { mensaje_en: "This video's editing is already being cloned (or was already cloned)." });
  const carga = consumirToken<{ video_id: string; nombre: string; carpeta: string }>("clonar_competencia", ctx.marca_id, cuerpo.token_confirmacion);
  if (carga.video_id !== video.id) throw new ErrorApiLocal("token_invalido", "Ese token es de otro vídeo. Pide otra vista previa.");
  const estilo_id = nuevoId();
  const entrada: EntradaEnlace = { estilo_id, url: video.url, nombre: carga.nombre, carpeta_menu: carga.carpeta, video_competencia_id: video.id, adaptar_marca: true, dominio: { estilo_id } };
  const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "estilo_enlace", entrada });
  return ok({ trabajo_id: t.id, estilo_id }, 202);
});
