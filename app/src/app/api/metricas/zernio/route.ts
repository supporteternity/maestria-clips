// GET /api/metricas/zernio (A5): mejores horas y seguidores por día frente al periodo anterior, leídos de Zernio.
// Una parte que Zernio no da (analíticas sin contratar) sale null: la tarjeta se oculta.
import { ok, conSesion } from "@/lib/api";
import { leerAnaliticaZernio } from "@/lib/metricas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("metrica.listar", async (_req, ctx) => ok({ analitica: await leerAnaliticaZernio(ctx.db, ctx) }));
