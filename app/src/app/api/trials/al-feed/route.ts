// POST /api/trials/al-feed { publicacion_id } (v2, F4b): una persona marca que ha pasado un Trial Reel al feed en
// Instagram (Zernio no lo hace por API). Devuelve cómo hacerlo, en español y en inglés.
// R5 (T6): en modo central lo marca `pasar_al_feed` del central (superadmin, admin y director); en local, como la v1.
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { pasarAlFeed, pasarAlFeedCentral } from "@/lib/trials";
import { puede } from "@/lib/permisos";
import { tokenDe } from "@/lib/sesion";
import { hayCentral } from "@/lib/central/config";
import { tokenCentralDe } from "@/lib/central/sesion-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("trial.al_feed", async (req, ctx) => {
  if (ctx.rol_central && !puede(ctx.rol_central, "pasar_feed")) {
    throw new ErrorApiLocal("sin_permiso", "Tu rol no puede pasar Trial Reels al feed.", 403, { mensaje_en: "Your role cannot move Trial Reels to the feed." });
  }
  const { publicacion_id } = await leerJson(req);
  if (!hayCentral() || !ctx.rol_central) return ok(pasarAlFeed(ctx.db, ctx, publicacion_id));
  const local = tokenDe(req);
  const token = local && ctx.quien === "persona" ? await tokenCentralDe(local) : null;
  if (!token) {
    throw new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
      mensaje_en: "I can't reach the central server. Check the connection and try again.",
    });
  }
  return ok(await pasarAlFeedCentral(ctx.db, ctx, token, publicacion_id));
});
