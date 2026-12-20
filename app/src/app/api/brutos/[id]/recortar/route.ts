// POST /api/brutos/:id/recortar: encola el recorte en clips puntuados (con los ganchos medidos, si hay 10). Pide antes la transcripción.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { leerBruto, rutaEnDatos } from "@/lib/brutos";
import { colaDeLaApp } from "@/lib/trabajos";
import { ganchosParaRecortar } from "@/lib/ganchos-del-trabajo";

/** Lo que admite el modo `tramo` del motor recortar (motores/recortar/ejecutar.py). */
const TRAMO_MIN_S = 8;
const TRAMO_MAX_S = 90;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("bruto.recortar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const bruto = leerBruto(ctx.db, ctx.marca_id, id);
  if (!bruto) return fallo("no_encontrado", "No existe ese vídeo.", 404);
  const video = rutaEnDatos(bruto.ruta);
  const transcripcion = rutaEnDatos(bruto.transcripcion_ruta);
  if (!transcripcion) throw new ErrorApiLocal("sin_transcripcion", "Primero hay que transcribir este vídeo.", 409);
  if (!video) throw new ErrorApiLocal("archivo_falta", "No encuentro el archivo de este vídeo.");
  const { max_clips, completo } = await leerJson(req);
  // Mejoras 19-dic, «Vídeo completo»: un solo clip 0→duración (modo `tramo` del motor: sin puntuar ni mínimo de habla, 8–90 s).
  if (completo === true) {
    const d = bruto.duracion_s;
    if (!d || d > TRAMO_MAX_S) {
      throw new ErrorApiLocal("demasiado_largo", `Este vídeo dura más de ${TRAMO_MAX_S} s: para un reel, recórtalo «En clips».`, 409, {
        mensaje_en: `This video is longer than ${TRAMO_MAX_S} s: for a reel, cut it "Into clips".`,
      });
    }
    if (d < TRAMO_MIN_S) {
      throw new ErrorApiLocal("demasiado_corto", `Este vídeo dura menos de ${TRAMO_MIN_S} s: es muy corto para un reel.`, 409, { mensaje_en: `This video is shorter than ${TRAMO_MIN_S} s: too short for a reel.` });
    }
    const t = colaDeLaApp(ctx.db).encolar({
      marca_id: ctx.marca_id,
      persona_id: ctx.persona_id,
      tipo: "recortar",
      entrada: { entradas: { video, transcripcion }, opciones: { tramo: { inicio: 0, fin: d } }, dominio: { bruto_id: id, completo: "si" } },
    });
    return ok({ trabajo_id: t.id }, 202);
  }
  if (max_clips !== undefined && (!Number.isInteger(max_clips) || (max_clips as number) < 1 || (max_clips as number) > 20)) {
    throw new ErrorApiLocal("datos_invalidos", "«max_clips» debe ser un número entero de 1 a 20.", 400, { mensaje_en: "\"max_clips\" must be a whole number from 1 to 20.", campo: "max_clips" });
  }
  // Tanda 3 §15: con al menos 10 ganchos medidos (6 mejores y 4 peores a 24 h), la puntuación del motor aprende de ellos.
  const ganchos_medidos = await ganchosParaRecortar(ctx.db, ctx.marca_id);
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "recortar",
    entrada: { entradas: { video, transcripcion }, opciones: { ...(max_clips === undefined ? {} : { max_clips }), ...(ganchos_medidos ? { ganchos_medidos } : {}) }, dominio: { bruto_id: id } },
  });
  return ok({ trabajo_id: t.id }, 202);
});
