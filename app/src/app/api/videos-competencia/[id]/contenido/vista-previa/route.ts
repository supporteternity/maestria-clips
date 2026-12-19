// POST /api/videos-competencia/:id/contenido/vista-previa { accion: "texto" | "gancho" | "guion" } (diseño 2026-12-18 §7, §8):
// paso 1 de 2. Dice cuánto gasta (1 crédito solo si falta la transcripción) y cuántas ideas con IA usa; no gasta nada.
// Solo da token si gasta. 429 tope_claude si la acción pasaría del tope diario de Claude.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { estadoTope, exigirClaveScrapeCreators } from "@/lib/competencia";
import {
  ACCION_TOKEN, LLAMADAS_CLAUDE, costeTexto, exigirTopeClaude, leerAccion, leerVideoContenido,
  type AccionContenido, type VideoContenido,
} from "@/lib/competencia-contenido";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function quePasara(v: VideoContenido, accion: AccionContenido): { que_pasara: string; que_pasara_en: string } {
  const [texto, texto_en] = v.transcripcion?.trim()
    ? ["Ya tiene su texto: no gasta créditos.", "It already has its text: no credits are spent."]
    : v.transcripcion != null
      ? ["Ya se pidió su transcripción y no tenía voz: se usará el pie del vídeo, sin gastar créditos.", "Its transcript was already requested and it had no speech: the video caption will be used, with no credits spent."]
      : costeTexto(v) === 0
      ? ["Dura más de 2 minutos: se usará el pie del vídeo, sin gastar créditos.", "It is longer than 2 minutes: the video caption will be used, with no credits spent."]
      : ["Se pedirá su transcripción a ScrapeCreators (1 crédito), sin bajar el vídeo.", "Its transcript will be requested from ScrapeCreators (1 credit), without downloading the video."];
  const [hara, hara_en] = {
    texto: ["", ""],
    gancho: ["Claude escribirá un gancho con tu tono y tu oferta (1 idea con IA de hoy).", "Claude will write a hook with your tone and your offer (1 of today's AI ideas)."],
    guion: ["Claude sacará su estructura y escribirá tu guion (2 ideas con IA de hoy).", "Claude will extract its structure and write your script (2 of today's AI ideas)."],
  }[accion];
  return { que_pasara: [texto, hara].filter(Boolean).join(" "), que_pasara_en: [texto_en, hara_en].filter(Boolean).join(" ") };
}

export const POST = conSesion<{ id: string }>("video_competencia.contenido_vista_previa", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const accion = leerAccion((await leerJson(req)).accion);
  const video = leerVideoContenido(ctx.db, ctx.marca_id, id);
  exigirTopeClaude(ctx.db, ctx.marca_id, accion);
  const coste = costeTexto(video);
  const base = { ...quePasara(video, accion), coste_creditos: coste, llamadas_claude: LLAMADAS_CLAUDE[accion] };
  if (coste === 0) return ok({ ...base, avisos: [], avisos_en: [], requiere_confirmacion_extra: false });
  exigirClaveScrapeCreators(ctx.db, ctx.marca_id);
  const tope = estadoTope(ctx.db, ctx.marca_id, coste);
  const { token, caduca_en } = emitirToken(ACCION_TOKEN, ctx.marca_id, { video_id: video.id, accion });
  return ok({ ...base, avisos: tope.avisos, quedan: tope.quedan, avisos_en: tope.avisos_en, token_confirmacion: token, caduca_en, requiere_confirmacion_extra: tope.supera });
});
