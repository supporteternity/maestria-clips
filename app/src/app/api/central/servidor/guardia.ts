// Guardia de las rutas de Ajustes → Servidor central (F1b): solo el superadmin (V2-FR-090).
// - Modo local (aún sin servidor): la persona de la app es la dueña de esta instalación y es quien lo prepara.
// - Modo central: sesión del central y `es_superadmin`; el permiso sale de puede(rol, "ajustes_globales").
import type Database from "better-sqlite3";
import { conSesion, ErrorApiLocal } from "@/lib/api";
import { registrarActividad } from "@/lib/registro";
import { hayCentral } from "@/lib/central/config";
import { conSesionCentral } from "@/lib/central/ruta";
import { crearClienteCentral } from "@/lib/central/cliente";
import { personaDelToken } from "@/lib/central/clientes";
import { puede } from "@/lib/permisos";
import type { Rol } from "@/lib/central/tipos";

export interface SesionServidor {
  db: Database.Database;
  persona_id: string;
  /** Marca local (modo local) o cliente activo (modo central), para Logs. Puede faltar en modo central. */
  marca_id: string | null;
  modo: "local" | "central";
  /** Access token del central (solo en modo central): para leer version_esquema_actual() con la sesión. */
  access?: string;
}

async function rolCentral(access: string): Promise<Rol | null> {
  const uid = personaDelToken(access);
  const r = await crearClienteCentral(access).from("persona").select("es_superadmin").eq("id", uid).maybeSingle();
  if (r.error) {
    throw new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central. Comprueba la conexión y vuelve a intentarlo.", 503, {
      mensaje_en: "I can't reach the central server. Check the connection and try again.",
    });
  }
  return (r.data as { es_superadmin?: boolean } | null)?.es_superadmin ? "superadmin" : null;
}

const SIN_PERMISO = () =>
  new ErrorApiLocal("sin_permiso", "Solo el superadmin de la agencia prepara el servidor central.", 403, {
    mensaje_en: "Only the agency superadmin can set up the central server.",
  });

/** `tipo` va a Logs en modo local (conSesion lo apunta en cada POST/PUT/DELETE). Nunca con el cuerpo de la petición. */
export function conSuperadminServidor(tipo: string, manejador: (req: Request, s: SesionServidor) => Promise<Response>) {
  const local = conSesion(tipo, (req, ctx) => manejador(req, { db: ctx.db, persona_id: ctx.persona_id, marca_id: ctx.marca_id, modo: "local" }), {
    soloPersona: true,
  });
  const central = conSesionCentral(async (req, s) => {
    if (!puede(await rolCentral(s.access), "ajustes_globales")) throw SIN_PERMISO();
    const respuesta = await manejador(req, { db: s.db, persona_id: s.persona_id, marca_id: s.cliente_activo, modo: "central", access: s.access });
    if (req.method !== "GET" && s.cliente_activo) {
      registrarActividad(s.db, {
        marca_id: s.cliente_activo,
        persona_id: s.persona_id,
        quien: "persona",
        tipo,
        donde: `${req.method} ${new URL(req.url).pathname}`,
        resultado: respuesta.ok ? "ok" : `error ${respuesta.status}`,
      });
    }
    return respuesta;
  });
  return (req: Request): Promise<Response> => (hayCentral() ? central(req) : local(req));
}
