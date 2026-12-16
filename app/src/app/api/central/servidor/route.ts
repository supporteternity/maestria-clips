// GET /api/central/servidor: estado del servidor central (sin el token, nunca). PUT {token, ref}: comprueba el token con
// la API de gestión (V2-FR-091) y, si vale, lo guarda cifrado. DELETE: borra el token (V2-FR-093). Solo superadmin.
// V2-FR-095: en modo central (servidor puesto desde Ajustes), GET compara version_esquema_actual() del central con la
// versión del paquete, para avisar de «Actualizar mi Supabase» aunque no haya token guardado.
import { ok, leerJson, ErrorApiLocal } from "@/lib/api";
import { leerServidorGuardado } from "@/lib/central/config";
import {
  borrarToken,
  carpetaPaquete,
  clienteGestionPara,
  comprobarToken,
  escrituraSinComprobar,
  guardarToken,
  NOMBRE_PERMISO,
  tokenGuardado,
  validarDatosServidor,
  versionPaquete,
} from "@/lib/central/servidor";
import { crearClienteCentral } from "@/lib/central/cliente";
import { conSuperadminServidor, type SesionServidor } from "./guardia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function estadoPublico(modo: "local" | "central") {
  const g = leerServidorGuardado();
  const porEntorno = !!(process.env.MCLIPS_CENTRAL_URL?.trim() && process.env.MCLIPS_CENTRAL_ANON?.trim());
  return {
    modo,
    origen: porEntorno ? "entorno" : g?.activo ? "ajustes" : null,
    ref: g?.ref ?? null,
    url: porEntorno ? process.env.MCLIPS_CENTRAL_URL!.trim() : (g?.url ?? null),
    anon_guardada: !!g?.anon,
    token_guardado: tokenGuardado() !== null,
    activo: !!g?.activo,
    primera_cuenta_pendiente: !!g?.primera_cuenta_pendiente,
  };
}

export interface EsquemaCentral {
  actual: string | null;
  app: string | null;
  viejo: boolean;
}

/**
 * version_esquema_actual() con la sesión de la persona (la función no se da a `anon`). null si no se pudo saber: sin
 * aviso, la pantalla sigue como siempre. Sin versión apuntada (proyecto hecho a mano) tampoco se avisa.
 */
async function esquemaCentral(s: SesionServidor, origen: string | null): Promise<EsquemaCentral | null> {
  if (s.modo !== "central" || origen !== "ajustes" || !s.access) return null;
  try {
    const app = versionPaquete(carpetaPaquete());
    const r = await crearClienteCentral(s.access).rpc("version_esquema_actual");
    if (r.error) return null;
    const actual = typeof r.data === "string" && r.data ? r.data : null;
    return { actual, app, viejo: !!(actual && app && actual < app) };
  } catch {
    return null;
  }
}

export const GET = conSuperadminServidor("central.servidor.ver", async (_req, s) => {
  const e = estadoPublico(s.modo);
  return ok({ ...e, esquema: await esquemaCentral(s, e.origen) });
});

export const PUT = conSuperadminServidor("central.servidor.token", async (req, s) => {
  const cuerpo = await leerJson(req);
  const { token, ref } = validarDatosServidor(cuerpo.token, cuerpo.ref);
  const { faltan, sobran } = await comprobarToken(clienteGestionPara(token, ref), ref);
  if (faltan.length) {
    throw new ErrorApiLocal(
      "servidor_sin_permiso",
      `Al token le falta: ${faltan.map((p) => `«${NOMBRE_PERMISO[p].es}»`).join(", ")}. Créalo otra vez con esos permisos.`,
      400,
      { mensaje_en: `The token is missing: ${faltan.map((p) => `"${NOMBRE_PERMISO[p].en}"`).join(", ")}. Create it again with those permissions.` },
    );
  }
  guardarToken(token, ref);
  // V2-FR-091: la escritura no se puede probar sin cambiar el proyecto: se comprobará al preparar (y se dice).
  return ok({ ...estadoPublico(s.modo), faltan, sobran, escritura_sin_comprobar: escrituraSinComprobar(faltan) });
});

export const DELETE = conSuperadminServidor("central.servidor.borrar_token", async (_req, s) => {
  borrarToken();
  return ok(estadoPublico(s.modo));
});
