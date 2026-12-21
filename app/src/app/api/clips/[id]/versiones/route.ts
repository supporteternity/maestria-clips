// GET /api/clips/:id/versiones (contrato, reglas 17 y 28): solo lectura, las versiones del clip con su gancho y su descripción (o null)
// y, desde la decisión 3.6, el gancho quemado en el vídeo y su origen. D10: si el último trabajo de versiones hecho lo midió,
// también distintas_de_verdad (cuántas son distintas de verdad y qué pares se parecen demasiado; umbral sin calibrar).
// POST /api/clips/:id/versiones { titulo? } (contrato, regla 16): encola las 5 versiones de un clip (cada una limpia de metadatos).
// V2-FR-061: con la transcripción del clip, los tramos van en los límites de frase y, sin título, el gancho es la primera frase.
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { leerClip, rutaEnDatos } from "@/lib/brutos";
import { colaDeLaApp } from "@/lib/trabajos";
import { opcionesDeVersiones, origenDelGancho } from "@/lib/versiones-opciones";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TITULO = 120;

export const POST = conSesion<{ id: string }>("clip.versiones", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const { titulo } = await leerJson(req);
  let tituloTexto: string | undefined;
  if (titulo !== undefined) {
    tituloTexto = typeof titulo === "string" ? titulo.trim() : "";
    if (!tituloTexto || tituloTexto.length > MAX_TITULO) throw new ErrorApiLocal("datos_invalidos", `El título debe ser un texto de 1 a ${MAX_TITULO} caracteres.`, 400, {
      mensaje_en: `The title must be a text of 1 to ${MAX_TITULO} characters.`,
      campo: "titulo",
    });
  }
  const clip = leerClip(ctx.db, ctx.marca_id, id);
  if (!clip) return fallo("no_encontrado", "No existe ese clip.", 404);
  const video = rutaEnDatos(clip.ruta);
  if (!video) throw new ErrorApiLocal("archivo_falta", "No encuentro el vídeo de este clip.");
  const opciones = opcionesDeVersiones(ctx.db, ctx.marca_id, clip, tituloTexto ?? null);
  // D3-5 (M11 del 13-dic): una tanda por clip. Sin await entre esta comprobación y encolar.
  const enCurso = ctx.db
    .prepare("SELECT 1 FROM trabajo WHERE estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND marca_id = ? AND tipo = 'versiones' AND json_extract(entrada_json, '$.dominio.clip_id') = ? LIMIT 1")
    .get(ctx.marca_id, clip.id);
  if (enCurso) {
    throw new ErrorApiLocal("versiones_en_curso", "Ya se están creando las versiones de este clip. Espera a que termine.", 409, {
      mensaje_en: "The versions of this clip are already being created. Wait for it to finish.",
    });
  }
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "versiones",
    // V2-FR-061: tramos en los límites de frase y, sin título, la primera frase como gancho (si hay transcripción).
    // Decisión 3.6: el origen del gancho va en el dominio (version.gancho_origen); con «Ganchos que aprenden» lo cambia el trabajo.
    entrada: { entradas: { video }, opciones, dominio: { clip_id: clip.id, ...origenDelGancho(opciones, tituloTexto ?? null) } },
  });
  // Mejoras 19-dic: con menos de 3 tramos de frase el motor usa sus cortes y las 5 se parecen más: la pantalla lo avisa.
  return ok({ trabajo_id: t.id, ...(opciones.tramos ? {} : { pocos_tramos: true }) }, 202);
});

/** D10: solo se devuelve si tiene la forma que pinta VVersiones (un resultado raro no rompe la pantalla). */
function formaDistintas(d: unknown): boolean {
  const x = d as { distintas?: unknown; total?: unknown; pares_parecidos?: unknown } | null;
  return !!x && typeof x.distintas === "number" && typeof x.total === "number" && Array.isArray(x.pares_parecidos) &&
    x.pares_parecidos.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number"));
}

export const GET = conSesion<{ id: string }>("clip.versiones_leer", async (_req, ctx, { id }) => {
  if (!leerClip(ctx.db, ctx.marca_id, id)) return fallo("no_encontrado", "No existe ese clip.", 404);
  const filas = ctx.db
    .prepare("SELECT id, formato, limpio, gancho, descripcion, gancho_pantalla, gancho_origen FROM version WHERE clip_id = ? AND marca_id = ? AND eliminado_en IS NULL ORDER BY creado_en, id")
    .all(id, ctx.marca_id) as { id: string; formato: string; limpio: number; gancho: string | null; descripcion: string | null; gancho_pantalla: string | null; gancho_origen: string | null }[];
  const medida = ctx.db
    .prepare("SELECT CASE WHEN json_valid(resultado_json) AND json_type(resultado_json, '$.datos.distintas_de_verdad') = 'object' THEN json_extract(resultado_json, '$.datos.distintas_de_verdad') END AS d FROM trabajo WHERE marca_id = ? AND tipo = 'versiones' AND estado = 'hecho' AND eliminado_en IS NULL AND json_extract(entrada_json, '$.dominio.clip_id') = ? ORDER BY creado_en DESC, id DESC LIMIT 1")
    .get(ctx.marca_id, id) as { d: string | null } | undefined;
  const distintas: unknown = medida?.d ? JSON.parse(medida.d) : null;
  // Decisión 3.6: también el gancho quemado en el vídeo y de dónde salió (null en las versiones de antes).
  return ok({
    ...(formaDistintas(distintas) ? { distintas_de_verdad: distintas } : {}),
    versiones: filas.map((v) => ({
      id: v.id,
      formato: v.formato,
      limpio: v.limpio === 1,
      gancho: v.gancho,
      descripcion: v.descripcion,
      gancho_pantalla: v.gancho_pantalla,
      gancho_origen: v.gancho_origen,
    })),
  });
});
