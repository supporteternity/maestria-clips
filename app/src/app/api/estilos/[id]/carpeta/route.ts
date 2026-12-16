// PUT /api/estilos/:id/carpeta { carpeta } (F7, V2-FR-060): mueve un estilo de este equipo a otra carpeta del menú
// («Viral», «Talking head/Entrevistas»…). Los bajados del central van en la carpeta que dice el central.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { ahoraIso } from "@/lib/fechas";
import { normalizarCarpeta } from "@/lib/estilos-carpetas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PUT = conSesion<{ id: string }>("estilo.carpeta", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const { carpeta } = await leerJson(req);
  const ruta = normalizarCarpeta(carpeta);
  if (!ruta) {
    throw new ErrorApiLocal("datos_invalidos", "La carpeta no vale: de 1 a 40 caracteres por nivel, hasta 3 niveles separados por «/».", 400, {
      mensaje_en: "The folder is not valid: 1 to 40 characters per level, up to 3 levels separated by \"/\".",
      campo: "carpeta",
    });
  }
  const e = ctx.db.prepare("SELECT origen FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, ctx.marca_id) as { origen: string } | undefined;
  if (!e) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404);
  if (e.origen !== "local") throw new ErrorApiLocal("estilo_del_central", "Este estilo viene del central: su carpeta la decide quien lo publicó.", 409);
  ctx.db.prepare("UPDATE estilo SET carpeta_menu = ?, actualizado_en = ? WHERE id = ?").run(ruta, ahoraIso(), id);
  return ok({ estilo: { id, carpeta_menu: ruta } });
});
