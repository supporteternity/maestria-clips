// GET /api/guiones?estructura_id= (regla 27): solo lectura, los guiones guardados de la marca.
// POST /api/guiones { estructura_id, tema, idioma? }: escribe un guion con el tono, el cliente ideal y la oferta de la marca.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { crearGuion } from "@/lib/guiones";
import { listarGuiones, filtroEstructura } from "@/lib/biblioteca";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("guion.crear", async (req, ctx) => {
  exigirEditar(ctx);
  return ok({ guion: await crearGuion(ctx.db, ctx, "POST /api/guiones", await leerJson(req)) }, 201);
});

export const GET = conSesion("guion.listar", async (req, ctx) => ok({ guiones: listarGuiones(ctx.db, ctx.marca_id, filtroEstructura(new URL(req.url))) }));
