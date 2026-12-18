// GET /api/brutos: vídeos en bruto. POST /api/brutos: sube un archivo o una carpeta del equipo ({ archivo } o { carpeta })
// o descarga un vídeo por enlace ({ url, aceptar_grande? }; los tres con guion_id? opcional, FR-016, trabajo largo: responde 202 con trabajo_id; al terminar, resultado.datos.bruto_id).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { listarBrutos, subirBrutos, urlHttpValida, guionDelCuerpo } from "@/lib/brutos";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("bruto.listar", async (_req, ctx) => ok({ brutos: listarBrutos(ctx.db, ctx.marca_id) }));

export const POST = conSesion("bruto.subir", async (req, ctx) => {
  exigirEditar(ctx);
  const cuerpo = await leerJson(req);
  if (cuerpo.url !== undefined) {
    const url = urlHttpValida(cuerpo.url);
    if (!url) throw new ErrorApiLocal("datos_invalidos", "El enlace no es válido: tiene que empezar por http:// o https:// y llevar la dirección completa del vídeo.", 400, {
      mensaje_en: "The link is not valid: it must start with http:// or https:// and have the full address of the video.",
      campo: "url",
    });
    // FR-046 (H18): como en la subida, «aceptar_grande: true» deja seguir con más de 5 GB; se apunta en el dominio del trabajo
    // y va al motor, que sin él corta la descarga en 5 GB (M5-2).
    const dominio: Record<string, string> = cuerpo.aceptar_grande === true ? { url, aceptar_grande: "si" } : { url };
    // FR-016: el guion del que sale, comprobado ya; se guarda al terminar la descarga.
    const guion_id = guionDelCuerpo(ctx.db, ctx.marca_id, cuerpo.guion_id);
    if (guion_id) dominio.guion_id = guion_id;
    const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "descargar", entrada: { entradas: {}, opciones: dominio.aceptar_grande ? { url, aceptar_grande: true } : { url }, dominio } });
    return ok({ trabajo_id: t.id }, 202);
  }
  const r = await subirBrutos(ctx.db, ctx, cuerpo);
  return ok(r.brutos.length === 1 && !r.saltados.length ? { bruto: r.brutos[0] } : r, 201);
});
