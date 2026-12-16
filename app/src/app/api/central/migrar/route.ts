// GET /api/central/migrar: vista previa (qué se subiría, sin enviar nada) para «Pasar mis datos de la v1» de Ajustes.
// POST /api/central/migrar { marca_id? }: pasa la instalación v1 de este equipo al central (B6, V2-FR-005).
// Solo superadmin (lo comprueba el central). Se puede repetir: no duplica nada.
import { ok, leerJson } from "@/lib/api";
import { registrarActividad } from "@/lib/registro";
import { conSesionCentral } from "@/lib/central/ruta";
import { migrarV1, previaMigrarV1 } from "@/lib/central/migrar-v1";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (_req, s) => ok(await previaMigrarV1(s.db, s.access)));

export const POST = conSesionCentral(async (req, s) => {
  const { marca_id } = await leerJson(req);
  const r = await migrarV1(s.db, s.access, { marca_id: typeof marca_id === "string" && marca_id.trim() ? marca_id.trim() : undefined });
  registrarActividad(s.db, {
    marca_id: r.cliente_id,
    persona_id: s.persona_id,
    quien: "persona",
    tipo: "central.migrar_v1",
    donde: "POST /api/central/migrar",
    resultado: "ok",
    nota: `${r.cuentas} cuentas, ${r.publicaciones} publicaciones, ${r.metricas} métricas`,
  });
  return ok(r);
});
