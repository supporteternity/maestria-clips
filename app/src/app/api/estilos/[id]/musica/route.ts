// PUT /api/estilos/:id/musica (mejoras 19-dic, decisión 5 del dueño): la pista de Mi marca → Música que usa el estilo al
// editar (`estilo.pista_id`). `{ pista_id: null }` es «Sin música»: además quita la música que traiga su spec.json (p. ej.
// un estilo guardado desde una edición). Como los ajustes, no cambia el estado del estilo.
import fs from "node:fs";
import path from "node:path";
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { rutaEnDatos } from "@/lib/brutos";
import { obtenerPista } from "@/lib/musica";
import { ahoraIso } from "@/lib/fechas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PUT = conSesion<{ id: string }>("estilo.musica_elegir", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const estilo = ctx.db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, ctx.marca_id) as { carpeta: string | null } | undefined;
  if (!estilo) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404, { mensaje_en: "That style doesn't exist." });
  const cuerpo = (await leerJson(req)) as { pista_id?: unknown } | null;
  const pista_id = cuerpo?.pista_id ?? null;
  if (pista_id !== null && (typeof pista_id !== "string" || !obtenerPista(ctx.db, ctx.marca_id, pista_id))) {
    throw new ErrorApiLocal("datos_invalidos", "Esa pista ya no está en Mi marca → Música. Elige otra.", 400, { mensaje_en: "That track is no longer in My brand → Music. Choose another one.", campo: "pista_id" });
  }
  if (pista_id === null) {
    const carpeta = rutaEnDatos(estilo.carpeta);
    const ruta = carpeta ? path.join(carpeta, "spec.json") : null;
    let spec: Record<string, unknown> | null = null;
    try {
      spec = ruta && fs.existsSync(ruta) ? (JSON.parse(fs.readFileSync(ruta, "utf8")) as Record<string, unknown>) : null;
    } catch {
      spec = null; // un spec dañado lo dice Estilos al validarlo; aquí solo se guarda la elección
    }
    if (ruta && spec && "music" in spec) {
      delete spec.music;
      const temporal = `${ruta}.${process.pid}.tmp`;
      fs.writeFileSync(temporal, JSON.stringify(spec, null, 2));
      fs.renameSync(temporal, ruta);
    }
  }
  ctx.db.prepare("UPDATE estilo SET pista_id = ?, actualizado_en = ? WHERE id = ?").run(pista_id, ahoraIso(), id);
  return ok({ pista_id });
});
