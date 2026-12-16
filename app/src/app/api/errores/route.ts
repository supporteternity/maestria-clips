// GET /api/errores?estado=pendientes|todos: errores con su contador de repeticiones (FR-038).
// Modo central (T2, V2-FR-080): solo con `ver_logs`; la persona lee la tabla `error_app` del central con persona y cliente.
import { ok, conSesion } from "@/lib/api";
import { listarErrores } from "@/lib/registro";
import { hayCentral } from "@/lib/central/config";
import { exigirTokenCentral } from "@/lib/central/cuentas-central";
import { exigirVerLogs, leerErroresCentral } from "@/lib/central/logs-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("error.listar", async (req, ctx) => {
  exigirVerLogs(ctx);
  const soloPendientes = new URL(req.url).searchParams.get("estado") === "pendientes";
  if (hayCentral() && ctx.quien === "persona") {
    return ok({ central: true, errores: await leerErroresCentral(await exigirTokenCentral(req), { soloPendientes }) });
  }
  return ok({ errores: listarErrores(ctx.db, ctx.marca_id, { soloPendientes }) });
});
