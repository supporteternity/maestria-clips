// E2 · GET /api/central/avisos?zona=<IANA>: los avisos de la campana de la cabecera, según el rol en el cliente elegido
// (lib/central/avisos.ts). Solo modo central; sin cliente elegido, 409 como el resto.
import { ok } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { contexto } from "@/lib/central/pagos";
import { leerAvisos } from "@/lib/central/avisos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Zona horaria IANA razonable (como /api/central/metas; el central la valida también). */
function zonaDe(texto: string | null): string {
  return texto && texto.length <= 64 && /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){0,2}$/.test(texto) ? texto : "UTC";
}

export const GET = conSesionCentral(async (req, s) => {
  const { cliente, rol } = contexto(s);
  const zona = zonaDe(new URL(req.url).searchParams.get("zona"));
  return ok(await leerAvisos(s.db, s.access, { persona_id: s.persona_id, cliente_id: cliente, rol }, zona));
});
