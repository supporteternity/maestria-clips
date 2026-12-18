// PUT /api/conexiones/:servicio: guarda la clave cifrada. Responde solo configurada y últimos 4.
// Modo central (F3a, V2-FR-023): la de Zernio va antes al Vault del central (`guardar_clave_zernio`), para leer
// métricas con los equipos apagados; si el central no la acepta, no se guarda tampoco aquí. Nunca en claro.
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { esServicio, guardarClave, SERVICIOS_SIN_CLAVE } from "@/lib/conexiones";
import { hayCentral } from "@/lib/central/config";
import { exigirTokenCentral, guardarClaveZernioCentral } from "@/lib/central/cuentas-central";
import { exigirAccion } from "@/lib/central/rol-edicion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// S1-2: solo la persona con su sesión (una clave de CLI/MCP no cambia claves) y, en central, con un rol que conecta cuentas.
export const PUT = conSesion<{ servicio: string }>("conexion.guardar", async (req, ctx, { servicio }) => {
  exigirAccion(ctx, "conectar_cuentas_propias", {
    es: "Tu rol en este cliente no puede cambiar las claves de las conexiones.",
    en: "Your role in this client cannot change the connection keys.",
  });
  if (!esServicio(servicio)) throw new ErrorApiLocal("no_encontrado", "Ese servicio no existe.", 404);
  if (SERVICIOS_SIN_CLAVE.includes(servicio)) {
    throw new ErrorApiLocal("sin_clave", "Claude y Codex usan la sesión de tu propia cuenta: no hace falta clave. Pulsa «Probar».");
  }
  const { secreto } = await leerJson(req);
  if (typeof secreto !== "string" || secreto.trim().length < 8 || secreto.length > 4000) {
    throw new ErrorApiLocal("datos_invalidos", "Pega la clave completa (al menos 8 caracteres).", 400, { mensaje_en: "Paste the whole key (at least 8 characters).", campo: "secreto" });
  }
  if (servicio === "zernio" && hayCentral() && ctx.quien === "persona") {
    await guardarClaveZernioCentral(await exigirTokenCentral(req), secreto.trim());
  }
  return ok(guardarClave(ctx.db, ctx, servicio, secreto.trim()));
}, { soloPersona: true });
