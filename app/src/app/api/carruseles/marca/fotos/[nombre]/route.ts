// GET /api/carruseles/marca/fotos/:nombre (la imagen) y DELETE (la quita del kit; el archivo pasa a marca_borradas/). Regla 56.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { archivoFotoMarca, borrarFotoMarca, responderImagen } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion<{ nombre: string }>("carrusel.ver", async (_req, ctx, { nombre }) => responderImagen(archivoFotoMarca(ctx.db, ctx.marca_id, nombre)));

export const DELETE = conSesion<{ nombre: string }>("carrusel.marca_borrar_foto", async (_req, ctx, { nombre }) => {
  exigirEditar(ctx);
  return ok(borrarFotoMarca(ctx.db, ctx.marca_id, nombre));
});
