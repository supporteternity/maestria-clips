// POST /api/brutos/:id/recortar: encola el recorte en clips puntuados (con los ganchos medidos, si hay 5). Pide antes la transcripción.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { leerBruto, rutaEnDatos } from "@/lib/brutos";
import { colaDeLaApp } from "@/lib/trabajos";
import { medidosDeLaMarca } from "@/lib/ganchos-del-trabajo";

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
  const { max_clips } = await leerJson(req);
  if (max_clips !== undefined && (!Number.isInteger(max_clips) || (max_clips as number) < 1 || (max_clips as number) > 20)) {
    throw new ErrorApiLocal("datos_invalidos", "«max_clips» debe ser un número entero de 1 a 20.", 400, { mensaje_en: "\"max_clips\" must be a whole number from 1 to 20.", campo: "max_clips" });
  }
  // Tanda 3 §15: con al menos 5 ganchos medidos (6 mejores y 4 peores a 24 h), la puntuación del motor aprende de ellos.
  const medidos = await medidosDeLaMarca(ctx.db, ctx.marca_id);
  const ganchos_medidos = medidos.mejores.length ? { mejores: medidos.mejores.map((m) => m.gancho), peores: medidos.peores.map((m) => m.gancho) } : undefined;
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "recortar",
    entrada: { entradas: { video, transcripcion }, opciones: { ...(max_clips === undefined ? {} : { max_clips }), ...(ganchos_medidos ? { ganchos_medidos } : {}) }, dominio: { bruto_id: id } },
  });
  return ok({ trabajo_id: t.id }, 202);
});
