// POST /api/ediciones/:id/cambios { cambios } (Versiones v2, diseño 2026-12-13 §4–§6, §8 y §9): cambios directos sin Claude
// (recuperar un trozo, la palabra del cierre, «un poco más rápido», «déjalo en 40 s»…). La misma lista cerrada y la misma
// validación que el chat: si cambia algo, edición hija (origen cambio_directo) y render de reelkit sobre el vídeo del
// clip original con opciones.cortes y velocidad. 202 { edicion_id, trabajo_id } · 200 { sin_cambios } · 400 · 404 ·
// 409 edicion_en_curso / sin_segmentos · 422 cambio_invalido { motivos }.
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { aplicarALaEdicion, cargarEdicionMedida, crearEdicionHija, edicionEnCursoDeOrigen, respuestaCambioInvalido, respuestaEnCurso } from "@/lib/cambiar-edicion";
import { MAX_CAMBIOS } from "@/lib/edicion-cambios";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Tipo de actividad de una ruta vecina (editar un clip): el texto de un tipo nuevo va en i18n/textos.ts.
export const POST = conSesion<{ id: string }>("clip.editar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const { cambios } = await leerJson(req);
  if (!Array.isArray(cambios) || cambios.length > MAX_CAMBIOS) {
    throw new ErrorApiLocal("datos_invalidos", `«cambios» tiene que ser una lista de hasta ${MAX_CAMBIOS} cambios.`, 400, { mensaje_en: `"cambios" must be a list of up to ${MAX_CAMBIOS} changes.`, campo: "cambios" });
  }
  const base = await cargarEdicionMedida(ctx.db, ctx.marca_id, id);
  if (!base) return fallo("no_encontrado", "No existe esa edición.", 404, {}, { mensaje_en: "That edit does not exist." });
  // H45 antes de nada: mientras renderiza otra edición del clip, ni se valida (la base puede no tener montaje aún).
  const ya = edicionEnCursoDeOrigen(ctx.db, ctx.marca_id, base.clipOrigen.id);
  if (ya) return ok(respuestaEnCurso(ya), 409);
  const r = aplicarALaEdicion(ctx.db, ctx.marca_id, base, cambios);
  if (!r.ok) return respuestaCambioInvalido(r.motivos);
  if (!r.cambiado) return ok({ sin_cambios: true });
  const hecho = crearEdicionHija(ctx.db, ctx, base, r.nuevo, { origen: "cambio_directo", cambios });
  if ("en_curso" in hecho) return ok(respuestaEnCurso(hecho.en_curso), 409);
  return ok({ edicion_id: hecho.edicion_id, trabajo_id: hecho.trabajo_id }, 202);
});
