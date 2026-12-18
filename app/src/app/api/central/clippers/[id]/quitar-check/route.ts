// POST /api/central/clippers/:id/quitar-check (auditoría 18-dic): devuelve al clipper a «en prueba» en el cliente activo.
// Decide el central (quitar_check: solo quien puede revisar).
import { ok } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { quitarCheck } from "@/lib/central/revision";
import { clienteDe } from "../../datos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, extra: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await extra.params;
  return conSesionCentral(async (_req, s) => {
    await quitarCheck(s.access, id, clienteDe(s).id);
    return ok({ en_prueba: true });
  })(req);
}
