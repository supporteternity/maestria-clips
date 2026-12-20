// POST /api/errores/:id/arreglado: marca un error como arreglado.
// H25: «por» (opcional) dice quién lo arregló y se guarda en arreglado_por. Vale lo que admite la columna
// (persona, claude_mcp, claude_cli, sistema) y «claude», que es el canal de Claude que llama.
// Sin «por», se guarda quien llama. Si quien llama no es la persona (clave de CLI/MCP), «por» no puede ser persona (400).
// Modo central (T2, V2-FR-080): solo con `ver_logs`; la persona lo marca también en el central (lo que ve en Errores).
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { marcarArreglado, QUIENES } from "@/lib/registro";
import { hayCentral } from "@/lib/central/config";
import { exigirTokenCentral } from "@/lib/central/cuentas-central";
import { arreglarErrorCentral, exigirVerLogs } from "@/lib/central/logs-central";
import type { Quien } from "@/contratos/tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function quienArreglo(por: unknown, llama: Quien): Quien {
  if (por === undefined) return llama;
  if (por === "claude") {
    if (llama === "claude_cli" || llama === "claude_mcp") return llama;
    throw new ErrorApiLocal("datos_invalidos", "Desde aquí, «por» no puede ser claude: di claude_cli o claude_mcp.", 400, {
      mensaje_en: "From here, «por» cannot be claude: say claude_cli or claude_mcp.",
      campo: "por",
    });
  }
  if (por === "persona" && llama !== "persona") {
    throw new ErrorApiLocal("datos_invalidos", "Con una clave de CLI o MCP, «por» no puede ser persona: solo la persona dice que lo arregló ella.", 400, {
      mensaje_en: "With a CLI or MCP key, «por» cannot be persona: only the person can say they fixed it.",
      campo: "por",
    });
  }
  if (typeof por === "string" && (QUIENES as string[]).includes(por)) return por as Quien;
  const validos = ["claude", ...QUIENES].join(", ");
  throw new ErrorApiLocal("datos_invalidos", `«por» debe ser ${validos}.`, 400, { mensaje_en: `«por» must be ${validos}.`, campo: "por" });
}

export const POST = conSesion<{ id: string }>("error.arreglado", async (req, ctx, { id }) => {
  exigirVerLogs(ctx);
  const { por } = await leerJson(req);
  const quien = quienArreglo(por, ctx.quien);
  if (hayCentral() && ctx.quien === "persona") {
    const enCentral = await arreglarErrorCentral(await exigirTokenCentral(req), id);
    if (enCentral === "sin_permiso") {
      throw new ErrorApiLocal("sin_permiso", "Tu rol en el cliente de ese error no puede marcarlo como arreglado.", 403, {
        mensaje_en: "Your role in that error's client cannot mark it as fixed.",
      });
    }
    const local = marcarArreglado(ctx.db, ctx.marca_id, id, quien);
    if (enCentral === "no_encontrado" && !local) throw new ErrorApiLocal("no_encontrado", "Ese error no existe.", 404);
    return ok(local ?? { id, arreglado_en: new Date().toISOString(), arreglado_por: quien });
  }
  const e = marcarArreglado(ctx.db, ctx.marca_id, id, quien);
  if (!e) throw new ErrorApiLocal("no_encontrado", "Ese error no existe.", 404);
  return ok(e);
});
