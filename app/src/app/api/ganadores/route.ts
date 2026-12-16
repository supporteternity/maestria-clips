// GET /api/ganadores: el 20 % mejor (P80) con 48 h de vida y los marcados a mano. POST: marcar uno a mano.
// Modo central (C3): con la sesión de una persona, se leen del central (RPC ganadores, con el alcance de su rol: el
// director ve los de sus clippers) y marcar escribe en su tabla ganador. Si el central no responde al leer, la lista
// local (como /trials); al marcar, error. Modo local: la base de este equipo, como siempre.
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { calcularGanadores, marcarGanadorManual } from "@/lib/metricas";
import { tokenCentralDePeticion, exigirTokenCentral } from "@/lib/central/cuentas-central";
import { leerGanadoresCentral, marcarGanadorCentral } from "@/lib/central/ganadores";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("ganador.listar", async (req, ctx) => {
  const token = ctx.rol_central && ctx.quien === "persona" ? await tokenCentralDePeticion(req) : null;
  if (token) {
    try {
      return ok(await leerGanadoresCentral(token, ctx.marca_id));
    } catch (e) {
      if (!(e instanceof ErrorApiLocal && e.codigo === "sin_conexion")) throw e;
    }
  }
  return ok(calcularGanadores(ctx.db, ctx.marca_id));
});

export const POST = conSesion("ganador.marcar", async (req, ctx) => {
  const { publicacion_id } = await leerJson(req);
  if (ctx.rol_central && ctx.quien === "persona") {
    const token = await exigirTokenCentral(req);
    return ok({ ganador: await marcarGanadorCentral(token, ctx, publicacion_id) }, 201);
  }
  return ok({ ganador: marcarGanadorManual(ctx.db, ctx, publicacion_id) }, 201);
});
