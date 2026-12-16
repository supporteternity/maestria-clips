// F5b · GET/PUT /api/central/ajustes-globales: tarifa, «pegando», metas diarias, ubicación y si cuentan los Trial Reels
// (V2-FR-044), y la ubicación global (C4: `ubicacion_global_id`). Los lee cualquiera con sesión; los cambia solo el superadmin (la RLS del central lo repite). Modo central.
import { ok, leerJson } from "@/lib/api";
import { puede } from "@/lib/permisos";
import { registrarActividad } from "@/lib/registro";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { guardarAjustesGlobales, leerAjustesGlobales } from "@/lib/central/pagos";
import { sincronizarCuentas } from "@/lib/central/cuentas-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (_req, s) => {
  const rol = clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null;
  return ok({ ajustes: await leerAjustesGlobales(s.access), puede_editar: puede(rol, "ajustes_globales") });
});

export const PUT = conSesionCentral(async (req, s) => {
  const c = clienteActivoDe(s.db, s.tokenLocal);
  const ajustes = await guardarAjustesGlobales(s.access, c?.rol_activo ?? null, await leerJson(req), s.db);
  if (c?.cliente_activo) {
    registrarActividad(s.db, { marca_id: c.cliente_activo, persona_id: s.persona_id, quien: "persona", tipo: "ajustes.globales", donde: "PUT /api/central/ajustes-globales", resultado: "ok" });
    // C4: el modo y la ubicación global cambian la ubicación de las cuentas al publicar; en este equipo se bajan ya
    // (en los demás, en su sincronización de cada 5 min). Sin red no pasa nada: lo guardado ya está en el central.
    await sincronizarCuentas(s.db, s.access, c.cliente_activo).catch(() => undefined);
  }
  return ok({ ajustes, puede_editar: true });
});
