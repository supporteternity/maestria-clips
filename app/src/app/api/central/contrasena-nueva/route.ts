// E4 · POST /api/central/contrasena-nueva: la página /contrasena-nueva (a la que lleva el enlace del email de «Cambiar
// contraseña») manda los tokens de recuperación del enlace y la contraseña nueva. SIN sesión de la app: quien abre el enlace
// puede no haber entrado. Defensas: petición local (A8), solo en modo central y 10 intentos cada 10 min en este equipo.
import { ok, fallo, leerJson, exigirPeticionLocal, ErrorApiLocal } from "@/lib/api";
import { hayCentral } from "@/lib/central/config";
import { ponerContrasenaNueva } from "@/lib/central/perfil";
import { guardarVerificador } from "@/lib/central/sesion-central";
import { obtenerBase } from "@/lib/base";
import { dentroDelLimite } from "@/lib/limite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  if (!hayCentral()) return fallo("sin_central", "Esta app no está conectada a un servidor central.", 404, {}, { mensaje_en: "This app is not connected to a central server." });
  const limite = dentroDelLimite("contrasena_nueva", 10, 600_000);
  if (!limite.ok) {
    return fallo("demasiadas_peticiones", `Demasiados intentos. Espera ${limite.esperarS} s y vuelve a probar.`, 429, { "retry-after": String(limite.esperarS) }, {
      mensaje_en: `Too many attempts. Wait ${limite.esperarS} s and try again.`,
    });
  }
  try {
    const cuerpo = await leerJson(req);
    const quien = await ponerContrasenaNueva(cuerpo);
    // Sin red, en este equipo abre la nueva y ya no la antigua (si esa persona ya entró aquí).
    if (quien) guardarVerificador(obtenerBase(), quien.id, quien.email, cuerpo.contrasena as string);
    return ok({ cambiada: true });
  } catch (e) {
    if (e instanceof ErrorApiLocal) return fallo(e.codigo, e.message, e.estado, {}, { mensaje_en: e.mensaje_en, campo: e.campo });
    console.error("[mclips] POST /api/central/contrasena-nueva:", (e as Error)?.message ?? String(e));
    return fallo("error_interno", "Algo salió mal. Vuelve a intentarlo.", 500, {}, { mensaje_en: "Something went wrong. Try again." });
  }
}
