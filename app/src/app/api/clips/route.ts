// GET /api/clips (contrato, regla 42): todos los clips no borrados de la marca en una sola petición (Versiones y Publicar).
// Cada clip lleva `gancho` (front fácil P). Filtros opcionales ?bruto_id= y ?estado= (sin_versiones | con_versiones | publicado). El más nuevo primero. Solo lectura.
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { listarTodosLosClips, ESTADOS_CLIP, type EstadoClip } from "@/lib/brutos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("clip.listar", async (req, ctx) => {
  const q = new URL(req.url).searchParams;
  const bruto_id = q.get("bruto_id") ?? undefined;
  const estado = q.get("estado") ?? undefined;
  if (estado !== undefined && !(ESTADOS_CLIP as readonly string[]).includes(estado)) {
    throw new ErrorApiLocal("datos_invalidos", `«estado» debe ser ${ESTADOS_CLIP.join(", ")}.`);
  }
  const clips = listarTodosLosClips(ctx.db, ctx.marca_id, { bruto_id, estado: estado as EstadoClip | undefined });
  // Front fácil P: el gancho (primera frase) de la versión más nueva de cada clip, para pintarlo sobre el color si falla la foto.
  const filas = ctx.db
    .prepare("SELECT clip_id, gancho FROM version WHERE marca_id = ? AND eliminado_en IS NULL AND trim(coalesce(gancho, '')) <> '' ORDER BY creado_en, id")
    .all(ctx.marca_id) as { clip_id: string; gancho: string }[];
  const ganchos = new Map(filas.map((f) => [f.clip_id, f.gancho])); // la última fila de cada clip (la más nueva) gana
  return ok({ clips: clips.map((c) => ({ ...c, gancho: ganchos.get(c.id) ?? null })) });
});
