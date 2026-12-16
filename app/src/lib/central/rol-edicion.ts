// T2 (plan v2 §5, «Editar / crear versiones»; V2-SC-007): la barrera de rol de las rutas que editan o crean versiones.
// Modo local (v1): nada cambia. Modo central: vale el rol del cliente activo de la sesión; con una clave de CLI/MCP (sin
// sesión), el último rol guardado de su persona en ese cliente (como B7 al publicar). Sin rol conocido, 403.
import { ErrorApiLocal, type Contexto } from "../api";
import { puede, type Accion } from "../permisos";
import { hayCentral } from "./config";
import type { Rol } from "./tipos";

function rolGuardado(ctx: Contexto): Rol | null {
  const f = ctx.db
    .prepare("SELECT rol_activo FROM sesion_central WHERE persona_id = ? AND cliente_activo = ? ORDER BY actualizado_en DESC LIMIT 1")
    .get(ctx.persona_id, ctx.marca_id) as { rol_activo: Rol | null } | undefined;
  return f?.rol_activo ?? null;
}

/** El rol en el cliente activo, en modo central: el de la sesión o, con una clave de CLI/MCP, el último guardado. */
export function rolEnCentral(ctx: Contexto): Rol | null {
  return ctx.quien === "persona" ? ctx.rol_central : rolGuardado(ctx);
}

/**
 * 403 sin_permiso si, en modo central, el rol del cliente activo no puede hacer `accion` (tabla de lib/permisos.ts).
 * Modo local (v1): nada. Con una clave de CLI/MCP vale el último rol guardado de su persona en ese cliente.
 */
export function exigirAccion(ctx: Contexto, accion: Accion, mensaje: { es: string; en: string }): void {
  if (!hayCentral()) return;
  if (puede(rolEnCentral(ctx), accion)) return;
  throw new ErrorApiLocal("sin_permiso", mensaje.es, 403, { mensaje_en: mensaje.en });
}

/** 403 sin_permiso si, en modo central, el rol no puede editar (usuario y admin de clippers). */
export function exigirEditar(ctx: Contexto): void {
  exigirAccion(ctx, "editar", {
    es: "Tu rol en este cliente no puede editar ni crear versiones.",
    en: "Your role in this client cannot edit or create versions.",
  });
}

/** 403 sin_permiso si, en modo central, el rol no puede crear ni cambiar estilos (solo superadmin, admin y director). */
export function exigirCrearEstilos(ctx: Contexto): void {
  exigirAccion(ctx, "crear_estilos", {
    es: "Tu rol en este cliente no puede crear ni cambiar estilos de edición.",
    en: "Your role in this client cannot create or change editing styles.",
  });
}
