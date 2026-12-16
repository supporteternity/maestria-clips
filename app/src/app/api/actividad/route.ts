// GET /api/actividad?limite=&quien=: registro de lo que se hizo, quién y dónde (FR-037).
// Modo central (T2, V2-FR-080): solo con `ver_logs` (superadmin y admin); la persona lee la tabla `actividad` del central
// (la RLS pone el alcance) con persona, rol, cliente y clave, y además `buscar` y `accion` (filtro de la maqueta).
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { listarActividad, QUIENES } from "@/lib/registro";
import { hayCentral } from "@/lib/central/config";
import { exigirTokenCentral } from "@/lib/central/cuentas-central";
import { ACCIONES_LOGS, exigirVerLogs, leerActividadCentral, type AccionLog } from "@/lib/central/logs-central";
import type { Quien } from "@/contratos/tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BUSCAR = 100;

export const GET = conSesion("actividad.listar", async (req, ctx) => {
  exigirVerLogs(ctx);
  const url = new URL(req.url);
  const quien = url.searchParams.get("quien");
  if (quien && !QUIENES.includes(quien as Quien)) throw new ErrorApiLocal("datos_invalidos", "Filtro «quien» no válido.", 400, { mensaje_en: "The \"quien\" filter is not valid.", campo: "quien" });
  const limite = Number(url.searchParams.get("limite") ?? 200);
  if (hayCentral() && ctx.quien === "persona") {
    const accion = url.searchParams.get("accion");
    if (accion && !(ACCIONES_LOGS as readonly string[]).includes(accion)) {
      throw new ErrorApiLocal("datos_invalidos", "Filtro «accion» no válido.", 400, { mensaje_en: "The \"accion\" filter is not valid.", campo: "accion" });
    }
    const buscar = (url.searchParams.get("buscar") ?? "").slice(0, MAX_BUSCAR);
    const token = await exigirTokenCentral(req);
    return ok({
      central: true,
      actividad: await leerActividadCentral(token, {
        limite: Number.isFinite(limite) ? limite : 200,
        quien: (quien as Quien) || undefined,
        buscar,
        accion: (accion as AccionLog) || undefined,
      }),
    });
  }
  return ok({
    actividad: listarActividad(ctx.db, ctx.marca_id, {
      limite: Number.isFinite(limite) ? limite : 200,
      quien: (quien as Quien) || undefined,
    }),
  });
});
