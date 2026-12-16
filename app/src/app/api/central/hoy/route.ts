// C2 · GET /api/central/hoy?zona=<IANA>: la vista «Hoy» del clipper (metas de hoy, su mes, su estado y sus últimos
// clips). Solo el rol clipper y solo en modo central; los demás roles tienen su Inicio (GET /api/central/panel).
import { ok, ErrorApiLocal } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { contexto } from "@/lib/central/pagos";
import { leerHoyClipper } from "./datos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Zona horaria IANA razonable (como /api/central/metas; el central la valida también). */
function zonaDe(texto: string | null): string {
  return texto && texto.length <= 64 && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(texto) ? texto : "UTC";
}

export const GET = conSesionCentral(async (req, s) => {
  const { cliente, rol } = contexto(s);
  if (rol !== "clipper") {
    throw new ErrorApiLocal("sin_permiso", "«Hoy» es la pantalla del clipper.", 403, { mensaje_en: "«Today» is the clipper's screen." });
  }
  const zona = zonaDe(new URL(req.url).searchParams.get("zona"));
  return ok(await leerHoyClipper(s.db, s.access, { persona_id: s.persona_id, cliente_id: cliente, rol }, zona));
});
