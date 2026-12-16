// GET /api/central/panel (F5a y portada C1): Inicio por rol en modo central. Los números los da el central con la RLS
// del rol (kpis, metricas_por y resumen_clippers) para el cliente elegido. Solo lectura: no anota actividad.
// Consulta: ?periodo=hoy|ayer|semana|mes|todo|fechas (con desde y hasta «AAAA-MM-DD») y ?trial=1 («Solo Trial Reels»).
import { ok } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { leerPanel, opcionesDeConsulta } from "@/lib/central/panel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (req, s) => {
  const rol = clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null;
  const opciones = { ...opcionesDeConsulta(new URL(req.url).searchParams), rol };
  return ok({ rol, ...(await leerPanel(s.access, s.cliente_activo, new Date(), opciones)) });
});
