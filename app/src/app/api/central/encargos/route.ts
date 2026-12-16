// R2 · GET /api/central/encargos: los encargos del cliente elegido que la persona puede ver (V2-FR-052), con tipo,
// para quién, estado, desde cuándo y el motivo si falló. Solo lectura y solo en modo central. La barrera es la RLS.
import { ok } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { exigirCliente } from "@/lib/central/revision";
import { encargosDelCliente } from "@/lib/central/encargos-lista";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (_req, s) => {
  const cliente_id = exigirCliente(s.cliente_activo);
  return ok({ encargos: await encargosDelCliente(s.access, s.persona_id, cliente_id) });
});
