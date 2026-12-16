// E3 · GET /api/conexiones/estado: la tarjeta «Conexiones de tu equipo» de Ajustes en una llamada. Solo lectura:
// - las conexiones guardadas (sin claves: de Zernio solo si hay una, regla 4),
// - ffmpeg, ffprobe, Python y Claude Code de este equipo (--version, como GET /api/sistema/requisitos; nunca `claude -p`),
// - en modo central, si el perfil tiene carpeta de Drive (sin devolver el enlace).
// Las sesiones de Claude y Codex no se miran aquí: eso es «Probar» (POST /api/conexiones/:servicio/probar).
import { ok, conSesion } from "@/lib/api";
import { listarConexiones } from "@/lib/conexiones";
import { comprobarRequisitos } from "@/lib/requisitos";
import { filasConexiones, REQUISITOS_SISTEMA, type EstadoDrive } from "@/lib/conexiones-estado";
import { tokenCentralDePeticion } from "@/lib/central/cuentas-central";
import { crearClienteCentral } from "@/lib/central/cliente";
import { hayCentral } from "@/lib/central/config";
import { clienteActivoDe } from "@/lib/central/clientes";
import { tokenDe } from "@/lib/sesion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IDS_REQUISITOS: readonly string[] = [...REQUISITOS_SISTEMA, "claude"];

async function estadoDrive(req: Request, db: Parameters<typeof clienteActivoDe>[0], persona_id: string): Promise<EstadoDrive> {
  // La carpeta de Drive solo la usa quien envía a revisión: el clipper. A los demás (y en modo local) no se les enseña.
  if (!hayCentral()) return "no_aplica";
  const tokenLocal = tokenDe(req);
  if (!tokenLocal || clienteActivoDe(db, tokenLocal)?.rol_activo !== "clipper") return "no_aplica";
  try {
    const token = await tokenCentralDePeticion(req);
    if (!token) return "sin_red";
    const r = await crearClienteCentral(token).from("persona").select("carpeta_drive").eq("id", persona_id).maybeSingle();
    if (r.error) return "sin_red";
    const carpeta = (r.data as { carpeta_drive?: unknown } | null)?.carpeta_drive;
    return typeof carpeta === "string" && carpeta.trim() ? "con_carpeta" : "sin_carpeta";
  } catch {
    return "sin_red";
  }
}

export const GET = conSesion("conexion.estado", async (req, ctx) => {
  const [requisitos, drive] = await Promise.all([
    comprobarRequisitos().then((l) => l.filter((r) => IDS_REQUISITOS.includes(r.id))),
    ctx.quien === "persona" ? estadoDrive(req, ctx.db, ctx.persona_id) : Promise.resolve<EstadoDrive>("no_aplica"),
  ]);
  const conexiones = listarConexiones(ctx.db, ctx.marca_id);
  return ok({ conexiones, requisitos, drive, filas: filasConexiones({ conexiones, requisitos, drive }) });
});
