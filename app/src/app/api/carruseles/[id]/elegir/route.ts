// POST /api/carruseles/:id/elegir { orden: number[] } (regla 56): coloca las imágenes de _revisar/ como slides 1..N.
// No gasta. 202 { trabajo_id }. Al motor la lista le llega en `opciones.lista` (`opciones.orden` es "elegir").
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson } from "@/lib/api";
import { conExtras, elegirOrden } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>(
  "carrusel.elegir",
  conExtras(async (req, ctx, { id }: { id: string }) => {
    exigirEditar(ctx);
    return ok({ trabajo_id: elegirOrden(ctx.db, ctx, id, await leerJson(req)) }, 202);
  }),
);
