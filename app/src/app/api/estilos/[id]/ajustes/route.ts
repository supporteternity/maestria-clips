// GET/PUT /api/estilos/:id/ajustes (14-dic): panel de ajustes del estilo (tamaño de subtítulos, gráficos y su ritmo, qué
// gráfico destacar, B-roll y su ritmo). PUT cambia solo esas claves del spec.json (escritura atómica); el estado del estilo
// no cambia: son ajustes de aspecto, la muestra validada sigue valiendo.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import fs from "node:fs";
import path from "node:path";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { rutaEnDatos } from "@/lib/brutos";
import { aplicarAjustes, leerAjustes } from "@/lib/ajustes-estilo";
import type Database from "better-sqlite3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function specDe(db: Database.Database, marca_id: string, id: string): { ruta: string; spec: Record<string, unknown> } {
  const fila = db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, marca_id) as { carpeta: string | null } | undefined;
  const carpeta = fila ? rutaEnDatos(fila.carpeta) : null;
  const ruta = carpeta ? path.join(carpeta, "spec.json") : null;
  if (!ruta || !fs.existsSync(ruta)) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404, { mensaje_en: "That style doesn't exist." });
  try {
    return { ruta, spec: JSON.parse(fs.readFileSync(ruta, "utf8")) as Record<string, unknown> };
  } catch {
    throw new ErrorApiLocal("spec_ilegible", "La receta del estilo (spec.json) está dañada.", 409, { mensaje_en: "The style's recipe (spec.json) is damaged." });
  }
}

export const GET = conSesion<{ id: string }>("estilo.ajustes_leer", async (_req, ctx, { id }) => ok({ ajustes: leerAjustes(specDe(ctx.db, ctx.marca_id, id).spec) }));

export const PUT = conSesion<{ id: string }>("estilo.ajustes_guardar", async (req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const { ruta, spec } = specDe(ctx.db, ctx.marca_id, id);
  const cuerpo = await leerJson(req);
  const r = aplicarAjustes(spec, cuerpo && typeof cuerpo === "object" && !Array.isArray(cuerpo) ? (cuerpo as Record<string, unknown>) : {});
  if (!r.ok) {
    const e = r.errores[0];
    throw new ErrorApiLocal("datos_invalidos", e.mensaje, 400, { mensaje_en: e.mensaje_en, campo: e.campo });
  }
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(r.spec, null, 2));
  fs.renameSync(temporal, ruta);
  return ok({ ajustes: leerAjustes(r.spec) });
});
