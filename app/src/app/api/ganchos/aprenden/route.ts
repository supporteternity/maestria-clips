// GET /api/ganchos/aprenden (decisión 3.6; diseño 2026-12-16-ganchos-que-aprenden §6): solo lee. Los ajustes de «Ganchos
// que aprenden», las llamadas a Claude de hoy y lo que verá Claude: cuántos ganchos hay medidos a 24 h y los 6 mejores y
// 4 peores (de la marca; en modo central, del cliente entero), y la media de vistas por origen. No llama a Claude.
import { ok, conSesion } from "@/lib/api";
import { leerGanchosAprenden } from "@/lib/ganchos-del-trabajo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("gancho.aprenden", async (_req, ctx) => ok(await leerGanchosAprenden(ctx.db, ctx.marca_id)));
