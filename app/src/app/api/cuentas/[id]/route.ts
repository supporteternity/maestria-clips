// PUT /api/cuentas/:id. Modo local (regla 20): cambia la ubicación propia de la cuenta (null = usar la de la marca) y las
// metas diarias (migración 0037).
// Modo central (F3a): además asigna (`clipper_id`) y comparte (`compartida`); todo se escribe primero en el central.
import { ok, conSesion, leerJson } from "@/lib/api";
import { cambiarCuentaLocal } from "@/lib/cuentas";
import { hayCentral } from "@/lib/central/config";
import { cambiarCuentaCentral, exigirTokenCentral } from "@/lib/central/cuentas-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PUT = conSesion<{ id: string }>("cuenta.ubicacion", async (req, ctx, { id }) => {
  const datos = await leerJson(req);
  if (!hayCentral()) return ok({ cuenta: cambiarCuentaLocal(ctx.db, ctx.marca_id, id, datos) });
  const token = await exigirTokenCentral(req);
  return ok({ cuenta: await cambiarCuentaCentral(ctx.db, token, ctx.marca_id, id, datos, { rol: ctx.rol_central }) });
});
