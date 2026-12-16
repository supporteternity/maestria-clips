// GET /api/sesion: ¿hay cuenta? ¿sesión abierta? POST /api/sesion: entrar (o crear la cuenta la primera vez). DELETE /api/sesion: salir.
import { simulando } from "@/lib/conexiones";
import { sembrarSimulacion } from "@/lib/simulacion";
import { obtenerBase } from "@/lib/base";
import { ok, fallo, leerJson, ErrorApiLocal, marcaActual, exigirPeticionLocal } from "@/lib/api";
import {
  hayCuenta,
  crearCuenta,
  comprobarContrasena,
  abrirSesion,
  cerrarSesion,
  cookieSesion,
  cookieBorrada,
  tokenDe,
  leerSesion,
  personaPublica,
  emailValido,
  contrasenaValida,
} from "@/lib/sesion";
import { registrarActividad } from "@/lib/registro";
import { bloqueado, anotarFallo, anotarAcierto, respuestaDemasiadosIntentos } from "@/lib/intentos";
import { modoCentral, hayCentral } from "@/lib/central/config";
import { entrarCentral, salirCentral, personaPublicaCentral, nombreCentralDe } from "@/lib/central/sesion-central";
import { clienteActivoDe } from "@/lib/central/clientes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  const db = obtenerBase();
  if (hayCentral()) {
    // Modo central (v2): la cuenta vive en Supabase; aquí no se crea ninguna.
    const token = tokenDe(req);
    const persona = token ? personaPublicaCentral(db, token) : null;
    // Oleada 2 (Tarea 0): el rol en el cliente elegido, para que la barra lateral pinte menuDe(rol). null sin cliente elegido.
    const rol = token && persona ? (clienteActivoDe(db, token)?.rol_activo ?? null) : null;
    // D1: el nombre de la persona (saludo de la cabecera en Inicio).
    const nombre = token && persona ? await nombreCentralDe(token) : null;
    return ok({ modo: "central", hay_cuenta: true, sesion_abierta: !!persona, persona, rol, nombre });
  }
  const id = leerSesion(tokenDe(req));
  const persona = id ? personaPublica(db, id) : null;
  return ok({ hay_cuenta: hayCuenta(db), sesion_abierta: !!persona, persona });
}

export async function POST(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = await leerJson(req);
  } catch (e) {
    const err = e as ErrorApiLocal;
    return fallo(err.codigo, err.message, err.estado);
  }
  const { email, contrasena } = cuerpo;
  if (!emailValido(email)) return fallo("datos_invalidos", "Escribe un email válido.");
  if (!contrasenaValida(contrasena)) return fallo("datos_invalidos", "La contraseña debe tener al menos 8 caracteres.");
  let central;
  try {
    central = modoCentral();
  } catch (e) {
    const err = e as ErrorApiLocal;
    return fallo(err.codigo, err.message, err.estado, {}, { mensaje_en: err.mensaje_en });
  }
  if (central) return entrarConCentral(email, contrasena);
  const db = obtenerBase();

  if (!hayCuenta(db)) {
    const cuenta = crearCuenta(db, email, contrasena);
    if (simulando() && process.env.MCLIPS_SEMILLA === "1") sembrarSimulacion(db, { marca_id: cuenta.marca.id, persona_id: cuenta.persona.id });
    registrarActividad(db, {
      marca_id: cuenta.marca.id,
      persona_id: cuenta.persona.id,
      quien: "persona",
      tipo: "sesion.crear_cuenta",
      donde: "POST /api/sesion",
      resultado: "ok",
    });
    const token = abrirSesion(cuenta.persona.id);
    return ok({ creada: true, persona: cuenta.persona, clave_recuperacion: cuenta.clave_recuperacion }, 201, {
      "set-cookie": cookieSesion(token),
    });
  }

  // Regla 40: con 5 fallos en 15 minutos no se comprueba la contraseña.
  const espera = bloqueado("entrar", email);
  if (espera !== null) return respuestaDemasiadosIntentos(espera);
  const persona = comprobarContrasena(db, email, contrasena);
  if (!persona) {
    anotarFallo("entrar", email);
    return fallo("credenciales", "El email o la contraseña no son correctos.", 401);
  }
  anotarAcierto(email);
  const marca_id = marcaActual(db);
  if (marca_id) {
    registrarActividad(db, { marca_id, persona_id: persona.id, quien: "persona", tipo: "sesion.entrar", donde: "POST /api/sesion", resultado: "ok" });
  }
  return ok({ creada: false, persona }, 200, { "set-cookie": cookieSesion(abrirSesion(persona.id)) });
}

/** Modo central (B2): entra con Supabase (o sin red, con el verificador local: V2-FR-006). Mismos textos y mismo límite de intentos (regla 40) que la v1. */
async function entrarConCentral(email: string, contrasena: string): Promise<Response> {
  const espera = bloqueado("entrar", email);
  if (espera !== null) return respuestaDemasiadosIntentos(espera);
  try {
    const { token, persona, sin_red } = await entrarCentral(email, contrasena);
    anotarAcierto(email);
    // V2-FR-006: sin red entra con el verificador local; `sin_red` avisa de que lo del central espera a volver a entrar con red.
    return ok(sin_red ? { creada: false, persona, sin_red } : { creada: false, persona }, 200, { "set-cookie": cookieSesion(token) });
  } catch (e) {
    if (!(e instanceof ErrorApiLocal)) throw e;
    if (e.codigo === "credenciales") anotarFallo("entrar", email);
    return fallo(e.codigo, e.message, e.estado, {}, { mensaje_en: e.mensaje_en });
  }
}

export async function DELETE(req: Request): Promise<Response> {
  const noLocal = exigirPeticionLocal(req);
  if (noLocal) return noLocal;
  if (hayCentral()) {
    const token = tokenDe(req);
    if (token) await salirCentral(token);
    return ok({ ok: true }, 200, { "set-cookie": cookieBorrada() });
  }
  const token = tokenDe(req);
  const persona_id = leerSesion(token);
  if (persona_id) {
    const db = obtenerBase();
    const marca_id = marcaActual(db);
    if (marca_id) registrarActividad(db, { marca_id, persona_id, quien: "persona", tipo: "sesion.salir", donde: "DELETE /api/sesion", resultado: "ok" });
  }
  cerrarSesion(token);
  return ok({ ok: true }, 200, { "set-cookie": cookieBorrada() });
}
