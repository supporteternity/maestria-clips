// T2 (plan v2 §5, «Editar / crear versiones»; V2-SC-007): la barrera de rol de las rutas que editan o crean versiones.
// Modo local (v1): nada cambia. Modo central: vale el rol del cliente activo de la sesión; con una clave de CLI/MCP (sin
// sesión), el último rol guardado de su persona en ese cliente (como B7 al publicar). Sin rol conocido, 403.
import { ErrorApiLocal, type Contexto } from "../api";
import { puede } from "../permisos";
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

/** 403 sin_permiso si, en modo central, el rol no puede editar (usuario y admin de clippers). */
export function exigirEditar(ctx: Contexto): void {
  if (!hayCentral()) return;
  if (puede(rolEnCentral(ctx), "editar")) return;
  throw new ErrorApiLocal("sin_permiso", "Tu rol en este cliente no puede editar ni crear versiones.", 403, {
    mensaje_en: "Your role in this client cannot edit or create versions.",
  });
}
