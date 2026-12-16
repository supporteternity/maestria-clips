// POST /api/central/equipo/invitar { email, rol, cliente_id }: invita (o cambia el rol de quien ya está). La app respeta
// quienPuedeInvitar (403 sin_permiso sin llamar al central); el central lo vuelve a comprobar (42501 → 403).
// R3: además manda el email de invitación (Edge Function `invitar`); `email` dice si salió (enviado, ya_tiene_cuenta, no_enviado).
import { ok, leerJson } from "@/lib/api";
import { registrarActividad } from "@/lib/registro";
import { conSesionCentral } from "@/lib/central/ruta";
import { invitarPersona, origenApp } from "@/lib/central/equipo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesionCentral(async (req, s) => {
  const cuerpo = await leerJson(req);
  const cliente_id = typeof cuerpo.cliente_id === "string" && cuerpo.cliente_id ? cuerpo.cliente_id : s.cliente_activo;
  const { email } = await invitarPersona(s.access, { email: cuerpo.email, rol: cuerpo.rol, cliente_id }, { app: origenApp(req) });
  if (s.cliente_activo) {
    registrarActividad(s.db, { marca_id: s.cliente_activo, persona_id: s.persona_id, quien: "persona", tipo: "equipo.invitar", donde: "POST /api/central/equipo/invitar", resultado: `ok: ${String(cuerpo.rol)} en ${String(cliente_id)}` });
  }
  return ok({ ok: true, email });
});
