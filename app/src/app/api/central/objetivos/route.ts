// GET /api/central/objetivos?zona=<IANA>: «Objetivos de hoy» del Inicio en modo central (19-dic, opción A). Las cuentas
// con sus metas, lo publicado hoy por todo el equipo en ellas y las versiones listas por cuenta. Sin red, lo último
// leído y `sin_conexion: true` (lib/central/objetivos-central.ts).
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { hayCentral } from "@/lib/central/config";
import { tokenCentralDePeticion } from "@/lib/central/cuentas-central";
import { leerObjetivosCentral } from "@/lib/central/objetivos-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Zona horaria IANA razonable (como /api/central/metas; el central la valida también). */
function zonaDe(texto: string | null): string {
  return texto && texto.length <= 64 && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(texto) ? texto : "UTC";
}

export const GET = conSesion("cuenta.listar", async (req, ctx) => {
  if (!hayCentral()) throw new ErrorApiLocal("sin_central", "Esta app no está conectada a un servidor central.", 404, { mensaje_en: "This app is not connected to a central server." });
  const token = ctx.quien === "persona" ? await tokenCentralDePeticion(req) : null;
  const zona = zonaDe(new URL(req.url).searchParams.get("zona"));
  return ok(await leerObjetivosCentral(ctx.db, token, { cliente: ctx.marca_id, persona_id: ctx.persona_id, rol: ctx.rol_central }, zona));
});
