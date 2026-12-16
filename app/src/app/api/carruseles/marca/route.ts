// GET/PUT /api/carruseles/marca (regla 56): kit de marca del carrusel (handle, color, ángulo, ropa, tope, fotos y estilos).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { guardarMarcaCarrusel, leerMarcaCarrusel } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("carrusel.ver", async (_req, ctx) => ok(leerMarcaCarrusel(ctx.db, ctx.marca_id)));

export const PUT = conSesion("carrusel.marca_guardar", async (req, ctx) => {
  exigirEditar(ctx);
  return ok(guardarMarcaCarrusel(ctx.db, ctx, await leerJson(req)));
});
