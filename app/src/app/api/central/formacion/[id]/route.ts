// PATCH /api/central/formacion/:id: editar una lección. DELETE: borrarla (borrado lógico). V2-FR-070, para quien crea
// lecciones (superadmin, admin, admin de clippers); la RLS del central (leccion_editar) es la barrera de verdad.
import { ok, leerJson } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { borrarLeccion, clienteDeSesion, editarLeccion } from "../datos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(req: Request, extra: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await extra.params;
  return conSesionCentral(async (r, s) => {
    const cliente = clienteDeSesion(s);
    const cuerpo = await leerJson(r);
    return ok({ leccion: await editarLeccion(s.access, cliente, id, cuerpo) });
  })(req);
}

export async function DELETE(req: Request, extra: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await extra.params;
  return conSesionCentral(async (_r, s) => {
    await borrarLeccion(s.access, clienteDeSesion(s), id);
    return ok({ borrada: true });
  })(req);
}
