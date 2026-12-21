// GET /api/trials (v2, F4b, V2-FR-028): «Trials activos», «Ganadores» y si esta persona puede pasarlos al feed.
// Front fácil 2c: también `por_subir` (versiones limpias sin subir) y `pendientes` (Trial programados o a la espera).
// En modo central, «Al feed» solo para quien tiene `pasar_feed` (tabla §5); en modo local, como la v1: sí.
// R5 (T6): en modo central, con la sesión de una persona, los Trial salen del central (los de todos los equipos).
import { ok, conSesion } from "@/lib/api";
import { listarTrials, listarTrialsCentral } from "@/lib/trials";
import { puede } from "@/lib/permisos";
import { tokenDe } from "@/lib/sesion";
import { hayCentral } from "@/lib/central/config";
import { tokenCentralDe } from "@/lib/central/sesion-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("trial.listar", async (req, ctx) => {
  const local = tokenDe(req);
  const token = hayCentral() && ctx.rol_central && local && ctx.quien === "persona" ? await tokenCentralDe(local) : null;
  const lista = token ? await listarTrialsCentral(ctx.db, ctx.marca_id, token) : listarTrials(ctx.db, ctx.marca_id);
  return ok({ ...lista, puede_pasar_feed: ctx.rol_central ? puede(ctx.rol_central, "pasar_feed") : true });
});
