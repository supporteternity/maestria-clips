// POST /api/clips/:id/paginas (contrato, regla 46; FR-043): encola la búsqueda de las páginas oficiales de lo que se
// menciona en el clip (Claude con WebSearch, captura con el navegador sin ventana y comparación con lo dicho).
// GET /api/clips/:id/paginas: lo encontrado la última vez ({ paginas: [], buscado_en: null } si nunca se buscó).
import { ok, fallo, conSesion } from "@/lib/api";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { leerClip } from "@/lib/brutos";
import { colaDeLaApp } from "@/lib/trabajos";
import { comprobarAntesDeBuscar, leerPaginas } from "@/lib/paginas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("clip.paginas", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  await comprobarAntesDeBuscar(ctx.db, ctx.marca_id, id);
  const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "paginas", entrada: { clip_id: id } });
  return ok({ trabajo_id: t.id }, 202);
});

export const GET = conSesion<{ id: string }>("clip.paginas_leer", async (_req, ctx, { id }) => {
  if (!leerClip(ctx.db, ctx.marca_id, id)) return fallo("no_encontrado", "No existe ese clip.", 404);
  return ok(leerPaginas(id));
});
