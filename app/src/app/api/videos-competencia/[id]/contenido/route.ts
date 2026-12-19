// POST /api/videos-competencia/:id/contenido { accion, gancho?, confirmar?, token_confirmacion?, confirmar_tope? }
// (diseño 2026-12-18 §7, §8): paso 2 de 2. Si gasta (falta la transcripción) pide el token de la vista previa.
// texto → 200 { de } (sin Claude); gancho → 200 { gancho, tipo }; guion → 202 { trabajo_id } (trabajo competencia_guion).
// Nunca baja el reel como bruto.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { estadoTope } from "@/lib/competencia";
import { exigirClaude } from "@/lib/ia";
import { leerGanchoGuion } from "@/lib/guiones";
import { colaDeLaApp } from "@/lib/trabajos";
import {
  ACCION_TOKEN, asegurarTexto, costeTexto, exigirClaveScrapeCreators, exigirSinGuion, exigirTopeClaude, ganchoAdaptado, leerAccion,
  leerVideoContenido, type AccionContenido, type EntradaGuionCompetencia,
} from "@/lib/competencia-contenido";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("video_competencia.contenido", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const cuerpo = await leerJson(req);
  const accion = leerAccion(cuerpo.accion);
  const video = leerVideoContenido(ctx.db, ctx.marca_id, id);
  const gancho = accion === "guion" ? leerGanchoGuion(cuerpo.gancho) : undefined;
  exigirTopeClaude(ctx.db, ctx.marca_id, accion);
  if (accion === "guion") exigirSinGuion(ctx.db, ctx.marca_id, video.id);
  const coste = costeTexto(video);
  if (coste > 0) {
    exigirClaveScrapeCreators(ctx.db, ctx.marca_id);
    if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
      throw new ErrorApiLocal("sin_confirmacion", "Esto gasta 1 crédito: pide antes la vista previa y confirma con su token.", 409, {
        mensaje_en: "This spends 1 credit: ask for the preview first and confirm with its token.",
      });
    }
    if (estadoTope(ctx.db, ctx.marca_id, coste).supera && cuerpo.confirmar_tope !== true) {
      throw new ErrorApiLocal("tope_alcanzado", "Con esto alcanzarías o superarías tu tope mensual de créditos. Si de verdad quieres gastarlo, confirma también «confirmar_tope».", 409, {
        mensaje_en: "This would reach or go over your monthly credit limit. If you really want to spend it, also confirm \"confirmar_tope\".",
      });
    }
  }
  // Antes de gastar el crédito: Claude tiene que estar listo para las acciones que lo usan.
  if (accion !== "texto") await exigirClaude();
  if (coste > 0) {
    const carga = consumirToken<{ video_id: string; accion: AccionContenido }>(ACCION_TOKEN, ctx.marca_id, cuerpo.token_confirmacion);
    if (carga.video_id !== video.id || carga.accion !== accion) throw new ErrorApiLocal("token_invalido", "Ese token es de otro vídeo u otra acción. Pide otra vista previa.");
  }
  if (accion === "guion") {
    exigirSinGuion(ctx.db, ctx.marca_id, video.id); // otro POST pudo encolar durante el await de arriba
    const entrada: EntradaGuionCompetencia = { video_competencia_id: video.id, ...(gancho ? { gancho } : {}) };
    const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "competencia_guion", entrada });
    return ok({ trabajo_id: t.id }, 202);
  }
  const { texto, de } = await asegurarTexto(ctx.db, ctx, video);
  if (accion === "texto") return ok({ de });
  return ok(await ganchoAdaptado(ctx.db, ctx, video, texto));
});
