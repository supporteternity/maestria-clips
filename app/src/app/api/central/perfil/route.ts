// E4 · GET /api/central/perfil: nombre, email y carpeta de Drive de quien llama. PATCH: cambia nombre y carpeta (el email
// es solo lectura). Con la sesión de la persona (JWT + RLS). Al cambiar el nombre, el saludo de la cabecera lo recoge.
import { ok, leerJson } from "@/lib/api";
import { conSesionCentral } from "@/lib/central/ruta";
import { leerPerfil, guardarPerfil, validarPerfil } from "@/lib/central/perfil";
import { fijarNombreCentral } from "@/lib/central/sesion-central";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesionCentral(async (_req, s) => ok(await leerPerfil(s.access, s.persona_id)));

export const PATCH = conSesionCentral(async (req, s) => {
  const v = validarPerfil(await leerJson(req));
  const perfil = await guardarPerfil(s.access, s.persona_id, v);
  fijarNombreCentral(s.tokenLocal, perfil.nombre);
  return ok(perfil);
});
