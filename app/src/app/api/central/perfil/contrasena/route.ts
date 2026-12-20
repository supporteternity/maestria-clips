// E4 · POST /api/central/perfil/contrasena: «Cambiar contraseña» de Mi perfil. Pide a Supabase Auth el email de restablecer
// para el email de la sesión (nunca uno del cuerpo), con el enlace de vuelta a /contrasena-nueva. Máximo 3 por hora y persona; si el central no lo manda, 502 email_no_enviado (no es neutro: es su propio email).
// PUT { actual, nueva } (19-dic): la cambia sin email, comprobando la actual (spec 2026-12-19-cambiar-contrasena-design).
import { ok, fallo, leerJson } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { cambiarContrasena, pedirCambioContrasena, urlContrasenaNueva, validarCambioContrasena } from "@/lib/central/perfil";
import { guardarVerificador, sesionCentralDe } from "@/lib/central/sesion-central";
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
  await pedirCambioContrasena(email, urlContrasenaNueva(req), true);
  return ok({ enviado: true });
});

/** Intentos de PUT que llegan al central (los mal escritos no cuentan): 5 cada 15 min por persona, para no adivinar la actual. */
const INTENTOS_CAMBIO = 5;
const VENTANA_CAMBIO_MS = 15 * 60_000;

export const PUT = conSesionCentral(async (req, s) => {
  const email = sesionCentralDe(s.db, s.tokenLocal)?.email;
  if (!email) return fallo("sin_sesion", "Entra con tu email y contraseña para continuar.", 401);
  const datos = validarCambioContrasena(await leerJson(req));
  const limite = dentroDelLimite(`perfil_cambiar_contrasena:${s.persona_id}`, INTENTOS_CAMBIO, VENTANA_CAMBIO_MS);
  if (!limite.ok) {
    const min = Math.ceil(limite.esperarS / 60);
    return fallo("demasiadas_peticiones", `Demasiados intentos. Espera ${min} min y vuelve a probar.`, 429, { "retry-after": String(limite.esperarS) }, {
      mensaje_en: `Too many attempts. Wait ${min} min and try again.`,
    });
  }
  await cambiarContrasena(email, datos);
  // Sin red, en este equipo abre la nueva y ya no la antigua.
  guardarVerificador(s.db, s.persona_id, email, datos.nueva);
  return ok({ cambiada: true });
});
