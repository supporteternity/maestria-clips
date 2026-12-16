// POST /api/transcripciones { video: <id del bruto> }: encola la transcripción local con Whisper (no gasta créditos).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { leerBruto, rutaEnDatos } from "@/lib/brutos";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("transcripcion.crear", async (req, ctx) => {
  exigirEditar(ctx);
  const { video, idioma } = await leerJson(req);
  if (typeof video !== "string" || !video.trim()) throw new ErrorApiLocal("datos_invalidos", "Indica el vídeo que quieres transcribir.", 400, { mensaje_en: "Choose the video you want to transcribe.", campo: "video" });
  if (idioma !== undefined && (typeof idioma !== "string" || !/^[a-z]{2,3}(-[A-Za-z]{2,8})?$/.test(idioma))) {
    throw new ErrorApiLocal("datos_invalidos", "El idioma no es válido (por ejemplo «es», «es-latino» o «en»).", 400, {
      mensaje_en: "The language is not valid (for example \"es\", \"es-latino\" or \"en\").",
      campo: "idioma",
    });
  }
  const bruto = leerBruto(ctx.db, ctx.marca_id, video.trim());
  if (!bruto) return fallo("no_encontrado", "No existe ese vídeo.", 404);
  const ruta = rutaEnDatos(bruto.ruta);
  if (!ruta) throw new ErrorApiLocal("archivo_falta", "No encuentro el archivo de este vídeo.");
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "transcribir",
    entrada: { entradas: { video: ruta }, opciones: idioma ? { idioma } : {}, dominio: { bruto_id: bruto.id } },
  });
  return ok({ trabajo_id: t.id }, 202);
});
