// POST /api/estilos/:id/validar (contrato, regla 15): prueba el estilo con la muestra de su carpeta.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import path from "node:path";
import { ok, fallo, conSesion, ErrorApiLocal } from "@/lib/api";
import { rutaEnDatos } from "@/lib/brutos";
import { capturasDeEstilo } from "@/lib/capturas";
import { colaDeLaApp } from "@/lib/trabajos";
import { faltanParaValidar } from "@/lib/estilos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.validar", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const e = ctx.db.prepare("SELECT carpeta FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(id, ctx.marca_id) as { carpeta: string } | undefined;
  if (!e) return fallo("no_encontrado", "No existe ese estilo.", 404);
  const carpeta = rutaEnDatos(e.carpeta);
  const faltan = faltanParaValidar(carpeta);
  if (!carpeta || faltan.length) {
    throw new ErrorApiLocal("estilo_incompleto", `A la carpeta del estilo le falta: ${faltan.join(", ")}.`, 409);
  }
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "reelkit",
    entrada: {
      entradas: { video: path.join(carpeta, "muestra.mp4"), transcripcion: path.join(carpeta, "transcripcion.json"), spec: path.join(carpeta, "spec.json"), ...capturasDeEstilo(carpeta) },
      opciones: {},
      dominio: { validar_estilo_id: id },
    },
  });
  return ok({ trabajo_id: t.id }, 202);
});
