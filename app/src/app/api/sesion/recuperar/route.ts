// POST /api/sesion/recuperar: nueva contraseña con la clave de recuperación (FR-002). Entrega una clave nueva.
// Modo central (V2-FR-010): solo {email} → Supabase Auth manda el email de cambio de contraseña (enlace a /contrasena-nueva).
import { obtenerBase } from "@/lib/base";
import { ok, fallo, leerJson, ErrorApiLocal, marcaActual, exigirPeticionLocal } from "@/lib/api";
import { recuperarCuenta, abrirSesion, cerrarSesionesDe, cookieSesion, emailValido, contrasenaValida } from "@/lib/sesion";
import { bloqueado, anotarFallo, anotarAcierto, respuestaDemasiadosIntentos } from "@/lib/intentos";
import { registrarActividad } from "@/lib/registro";
import { hayCentral } from "@/lib/central/config";
import { pedirCambioContrasena, urlContrasenaNueva } from "@/lib/central/perfil";
import { dentroDelLimite } from "@/lib/limite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  if (hayCentral()) return recuperarCentral(req);
  return recuperarLocal(req);
}

const MAXIMO_POR_HORA = 3;

/** Modo central: email de cambio de contraseña. Respuesta neutra (no dice si el email tiene cuenta). */
async function recuperarCentral(req: Request): Promise<Response> {
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await leerJson(req);
  } catch (e) {
    const err = e as ErrorApiLocal;
    return fallo(err.codigo, err.message, err.estado);
  }
  if (cuerpo.clave_recuperacion !== undefined) {
    // La cuenta es de Supabase: no hay clave de recuperación local.
    return fallo("modo_central", "Con el servidor central no hay clave de recuperación: pide a tu administrador que te cambie la contraseña.", 409, {}, {
      mensaje_en: "With the central server there is no recovery key: ask your administrator to reset your password.",
    });
  }
  const email = typeof cuerpo.email === "string" ? cuerpo.email.trim().toLowerCase() : "";
  if (!emailValido(email)) return fallo("datos_invalidos", "Escribe un email válido.", 400, {}, { mensaje_en: "Enter a valid email." });
  const limite = dentroDelLimite(`recuperar_central:${email}`, MAXIMO_POR_HORA, 3_600_000);
  if (!limite.ok) {
    const min = Math.ceil(limite.esperarS / 60);
    return fallo("demasiadas_peticiones", `Ya te hemos enviado varios emails. Espera ${min} min antes de pedir otro.`, 429, { "retry-after": String(limite.esperarS) }, {
      mensaje_en: `We have already sent you several emails. Wait ${min} min before asking for another one.`,
    });
  }
  try {
    await pedirCambioContrasena(email, urlContrasenaNueva(req));
  } catch (e) {
    if (!(e instanceof ErrorApiLocal)) throw e;
    return fallo(e.codigo, e.message, e.estado, {}, { mensaje_en: e.mensaje_en });
  }
  return ok({ enviado: true });
}

async function recuperarLocal(req: Request): Promise<Response> {
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await leerJson(req);
  } catch (e) {
    const err = e as ErrorApiLocal;
    return fallo(err.codigo, err.message, err.estado);
  }
  const { email, clave_recuperacion, contrasena_nueva } = cuerpo;
  if (!emailValido(email)) return fallo("datos_invalidos", "Escribe un email válido.");
  if (typeof clave_recuperacion !== "string" || !clave_recuperacion.trim()) return fallo("datos_invalidos", "Escribe tu clave de recuperación.");
  if (!contrasenaValida(contrasena_nueva)) return fallo("datos_invalidos", "La contraseña nueva debe tener al menos 8 caracteres.");
  // Regla 40: con 5 fallos en 15 minutos no se comprueba nada.
  const espera = bloqueado("recuperar", email);
  if (espera !== null) return respuestaDemasiadosIntentos(espera);
  const db = obtenerBase();
  const r = recuperarCuenta(db, email, clave_recuperacion, contrasena_nueva);
  if (!r) {
    anotarFallo("recuperar", email);
    return fallo("credenciales", "El email o la clave de recuperación no son correctos.", 401);
  }
  anotarAcierto(email);
  // Regla 40: la contraseña cambió, así que se cierran todas las sesiones anteriores; la nueva se abre abajo.
  cerrarSesionesDe(r.persona.id);
  const marca_id = marcaActual(db);
  if (marca_id) {
    registrarActividad(db, { marca_id, persona_id: r.persona.id, quien: "persona", tipo: "sesion.recuperar", donde: "POST /api/sesion/recuperar", resultado: "ok" });
  }
  return ok({ persona: r.persona, clave_recuperacion: r.clave_recuperacion }, 200, { "set-cookie": cookieSesion(abrirSesion(r.persona.id)) });
}
