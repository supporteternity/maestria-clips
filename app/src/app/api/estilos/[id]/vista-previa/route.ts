// POST /api/estilos/:id/vista-previa (D9, 20-dic): compone la muestra del estilo con los ajustes del panel aún sin guardar
// (cuerpo como PUT /ajustes) y devuelve la URL de su index.html para <hyperframes-player>. Ver lib/vista-previa-estilo.ts.
import { ok, conSesion, leerJson } from "@/lib/api";
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { crearVistaPrevia } from "@/lib/vista-previa-estilo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.vista_previa", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx); // como PUT /ajustes: compone en el servidor con ajustes que solo puede cambiar quien edita estilos
  const cuerpo = await leerJson(req);
  return ok(await crearVistaPrevia(ctx.db, ctx.marca_id, id, cuerpo && typeof cuerpo === "object" && !Array.isArray(cuerpo) ? cuerpo : {}));
});
