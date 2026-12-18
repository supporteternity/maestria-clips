// POST /api/central/solicitudes/:id/anular (auditoría 18-dic): «Anular invitación». Las reglas las pone
// anular_invitacion del central (42501 → 403).
import { ok } from "@/lib/api";
import { registrarActividad } from "@/lib/registro";
import { conSesionCentral } from "@/lib/central/ruta";
import { anularInvitacion } from "@/lib/central/equipo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, extra: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await extra.params;
  return conSesionCentral(async (_r, s) => {
    await anularInvitacion(s.access, id);
    if (s.cliente_activo) {
      registrarActividad(s.db, { marca_id: s.cliente_activo, persona_id: s.persona_id, quien: "persona", tipo: "equipo.anular_invitacion", donde: `POST /api/central/solicitudes/${id}/anular`, resultado: "ok" });
    }
    return ok({ ok: true });
  })(req);
}
