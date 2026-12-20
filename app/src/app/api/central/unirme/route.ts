// R3 · POST /api/central/unirme { enlace, access_token? } o { url, anon }: «Unirme a un servidor» (V2-FR-012, V2-FR-094).
// Lee el enlace del email de invitación (o la URL y la clave pública pegadas a mano) y lo deja puesto en
// servidor-central.json: la app pasa a modo central sin token de gestión ni Terminal.
// Quién puede (contrato A8: ninguna ruta abierta de más): con la sesión local de este equipo; o, en una instalación nueva
// (sin cuenta local), con el access_token de la invitación (el enlace del email abierto en la app), que el propio servidor
// confirma (GET /auth/v1/user). Con sesión, el servidor se comprueba con GET /auth/v1/settings. Solo desde modo local (409 si ya hay servidor). Nunca acepta una
// clave de servicio.
import { ok, fallo, leerJson, exigirPeticionLocal, ErrorApiLocal } from "@/lib/api";
import { obtenerBase } from "@/lib/base";
import { hayCuenta, leerSesion, tokenDe } from "@/lib/sesion";
import { hayCentral, leerEnlaceUnirme, leerServidorGuardado, validarServidorUnirme, type ServidorUnirme } from "@/lib/central/config";
import { guardarServidor } from "@/lib/central/servidor";
import { iniciarCentral } from "@/lib/central/fondo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET al Auth del servidor con su anon (y el token de la invitación, si lo hay). El estado HTTP, o 0 si no responde. */
async function pedirAuth(s: ServidorUnirme, ruta: "settings" | "user", token?: string): Promise<number> {
  try {
    const headers: Record<string, string> = { apikey: s.anon };
    if (token) headers.Authorization = `Bearer ${token}`;
    const r = await fetch(`${s.url}/auth/v1/${ruta}`, { headers, signal: AbortSignal.timeout(10_000) });
    return r.status;
  } catch {
    return 0;
  }
}

const NO_RESPONDE = () =>
  new ErrorApiLocal("servidor_no_responde", "El servidor no responde o no acepta esa clave pública. Comprueba el enlace y la conexión.", 502, {
    mensaje_en: "The server does not respond or does not accept that public key. Check the link and the connection.",
  });

export async function POST(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  try {
    const cuerpo = await leerJson(req);
    const conSesion = !!leerSesion(tokenDe(req));
    const invitacion = typeof cuerpo.access_token === "string" && cuerpo.access_token.length <= 8192 ? cuerpo.access_token : "";
    if (!conSesion && hayCuenta(obtenerBase())) {
      throw new ErrorApiLocal("sin_sesion", "Entra con tu cuenta de este equipo para unirte a un servidor.", 401, { mensaje_en: "Sign in with this computer's account to join a server." });
    }
    if (!conSesion && !invitacion) {
      throw new ErrorApiLocal("sin_sesion", "Abre el enlace del email de invitación en esta app, o entra con tu cuenta de este equipo.", 401, {
        mensaje_en: "Open the invitation email link in this app, or sign in with this computer's account.",
      });
    }
    if (hayCentral()) {
      throw new ErrorApiLocal("ya_conectada", "Esta app ya está conectada a un servidor central.", 409, { mensaje_en: "This app is already connected to a central server." });
    }
    let s: ServidorUnirme | null;
    if (cuerpo.enlace !== undefined) {
      s = leerEnlaceUnirme(cuerpo.enlace);
      if (!s) {
        throw new ErrorApiLocal("enlace_invalido", "Ese enlace no es una invitación de Maestria Clips. Copia el enlace entero del email.", 400, {
          mensaje_en: "That link is not a Maestria Clips invitation. Copy the whole link from the email.",
          campo: "enlace",
        });
      }
    } else {
      s = validarServidorUnirme(cuerpo.url, cuerpo.anon);
    }
    if (conSesion) {
      const estado = await pedirAuth(s, "settings");
      if (estado < 200 || estado > 299) throw NO_RESPONDE();
    } else {
      const estado = await pedirAuth(s, "user", invitacion);
      if (estado === 0 || estado >= 500) throw NO_RESPONDE();
      if (estado < 200 || estado > 299) {
        throw new ErrorApiLocal("enlace_caducado", "El enlace de la invitación ha caducado o ya se usó. Pide otra invitación.", 401, {
          mensaje_en: "The invitation link has expired or was already used. Ask for another invitation.",
        });
      }
    }
    const antes = leerServidorGuardado();
    guardarServidor({
      url: s.url,
      anon: s.anon,
      ref: s.ref,
      // Un token guardado de otro proyecto no vale para este.
      token_cifrado: antes?.token_cifrado && antes.ref && antes.ref === s.ref ? antes.token_cifrado : null,
      activo: true,
      primera_cuenta_pendiente: false,
    });
    // Sin esperar al próximo reinicio: la bandeja y los encargos arrancan ya (no arranca dos veces).
    iniciarCentral({ db: obtenerBase });
    return ok({ activo: true, url: s.url });
  } catch (e) {
    if (e instanceof ErrorApiLocal) return fallo(e.codigo, e.message, e.estado, {}, { mensaje_en: e.mensaje_en, campo: e.campo });
    console.error("[mclips] POST /api/central/unirme:", (e as Error)?.message ?? String(e));
    return fallo("error_interno", "Algo salió mal. Vuelve a intentarlo.", 500, {}, { mensaje_en: "Something went wrong. Try again." });
  }
}
