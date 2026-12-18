// «Pide acceso» (F2). POST sin sesión { nombre, email, contrasena, codigo }: con el código del enlace del cliente
// (DECISIONES 3.8) crea la cuenta en el central (pendiente) y la
// solicitud; no entra hasta que la aprueben. Máximo 5 cada 15 min desde este equipo. GET con sesión: las pendientes y
// las invitaciones vigentes (quien puede invitar; la RLS decide cuáles ve).
import { ok, fallo, leerJson, exigirPeticionLocal, ErrorApiLocal } from "@/lib/api";
import { dentroDelLimite } from "@/lib/limite";
import { tokenDe, leerSesion } from "@/lib/sesion";
import { puede } from "@/lib/permisos";
import { hayCentral } from "@/lib/central/config";
import { conSesionCentral } from "@/lib/central/ruta";
import { clienteActivoDe } from "@/lib/central/clientes";
import { listarInvitaciones, listarSolicitudes, pedirAcceso, exigirRol } from "@/lib/central/equipo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAXIMO = 5;
const VENTANA_MS = 15 * 60 * 1000;

export const GET = conSesionCentral(async (_req, s) => {
  exigirRol(clienteActivoDe(s.db, s.tokenLocal)?.rol_activo ?? null, (r) => puede(r, "invitar"));
  const [solicitudes, invitaciones] = await Promise.all([listarSolicitudes(s.access), listarInvitaciones(s.access)]);
  return ok({ solicitudes, invitaciones });
});

export async function POST(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  if (!hayCentral()) {
    // Como todas las rutas en modo local: sin sesión, 401 (A8); con sesión, esta ruta no aplica.
    if (!leerSesion(tokenDe(req))) return fallo("sin_sesion", "Entra con tu email y contraseña para continuar.", 401);
    return fallo("sin_central", "Esta app no está conectada a un servidor central.", 404, {}, { mensaje_en: "This app is not connected to a central server." });
  }
  try {
    const cuerpo = await leerJson(req);
    const limite = dentroDelLimite("pide_acceso", MAXIMO, VENTANA_MS);
    if (!limite.ok) {
      return fallo("demasiados_intentos", `Demasiadas solicitudes seguidas. Espera ${limite.esperarS} s.`, 429, { "retry-after": String(limite.esperarS) }, { mensaje_en: `Too many requests in a row. Wait ${limite.esperarS} s.` });
    }
    return ok(await pedirAcceso({ nombre: cuerpo.nombre, email: cuerpo.email, contrasena: cuerpo.contrasena, codigo: cuerpo.codigo }), 201);
  } catch (e) {
    if (e instanceof ErrorApiLocal) return fallo(e.codigo, e.message, e.estado, {}, { mensaje_en: e.mensaje_en, campo: e.campo });
    console.error("[mclips] POST /api/central/solicitudes:", e);
    return fallo("error_interno", "Algo salió mal. Vuelve a intentarlo.", 500, {}, { mensaje_en: "Something went wrong. Try again." });
  }
}
