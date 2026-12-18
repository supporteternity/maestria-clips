// GET /api/central/panel (F5a y portada C1): Inicio por rol en modo central. Los números los da el central con la RLS
// del rol (kpis, metricas_por y resumen_clippers) para el cliente elegido. Solo lectura: no anota actividad.
// Consulta: ?periodo=hoy|ayer|semana|mes|todo|fechas (con desde y hasta «AAAA-MM-DD») y ?trial=1 («Solo Trial Reels»).
// ?cliente=todos (fase 9, V2-FR-013): «Todos los clientes», solo para superadmin y admin (como el selector): el central
// suma todos los clientes que ve la persona (cliente null) y da el desglose «Por cliente». A otro rol no le cambia nada.
import { ok } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { leerPanel, opcionesDeConsulta } from "@/lib/central/panel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (req, s) => {
  const rol = clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null;
  const consulta = opcionesDeConsulta(new URL(req.url).searchParams);
  const todos = !!consulta.todos && (rol === "superadmin" || rol === "admin");
  const opciones = { ...consulta, rol, todos };
  return ok({ rol, ...(await leerPanel(s.access, todos ? null : s.cliente_activo, new Date(), opciones)) });
});
