// POST /api/fijados/publicar/vista-previa { ids, cuenta_social_id }: paso 1 de 2 (M4). No publica nada: dice qué pasará y
// da un token de un solo uso (10 min) que POST /api/fijados/publicar exige.
import { ok, conSesion, leerJson } from "@/lib/api";
import { vistaPreviaFijados } from "../../fijados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("fijado.vista_previa", async (req, ctx) => ok(await vistaPreviaFijados(ctx, await leerJson(req))));
