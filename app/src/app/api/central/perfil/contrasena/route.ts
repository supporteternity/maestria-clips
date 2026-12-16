// E4 · POST /api/central/perfil/contrasena: «Cambiar contraseña» de Mi perfil. Pide a Supabase Auth el email de restablecer
// para el email de la sesión (nunca uno del cuerpo), con el enlace de vuelta a /contrasena-nueva. Máximo 3 por hora y persona; la respuesta es siempre la misma.
import { ok, fallo } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { pedirCambioContrasena, urlContrasenaNueva } from "@/lib/central/perfil";
import { sesionCentralDe } from "@/lib/central/sesion-central";
import { dentroDelLimite } from "@/lib/limite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAXIMO_POR_HORA = 3;

export const POST = conSesionCentral(async (req, s) => {
  const email = sesionCentralDe(s.db, s.tokenLocal)?.email;
  if (!email) return fallo("sin_sesion", "Entra con tu email y contraseña para continuar.", 401);
  const limite = dentroDelLimite(`perfil_contrasena:${s.persona_id}`, MAXIMO_POR_HORA, 3_600_000);
  if (!limite.ok) {
    const min = Math.ceil(limite.esperarS / 60);
    return fallo("demasiadas_peticiones", `Ya te hemos enviado varios emails. Espera ${min} min antes de pedir otro.`, 429, { "retry-after": String(limite.esperarS) }, {
      mensaje_en: `We have already sent you several emails. Wait ${min} min before asking for another one.`,
    });
  }
  // El enlace del email vuelve a /contrasena-nueva de esta app (Host ya validado como local por conSesionCentral).
  await pedirCambioContrasena(email, urlContrasenaNueva(req));
  return ok({ enviado: true });
});
