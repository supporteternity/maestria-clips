// POST /api/estilos/:id/transcribir (contrato, regla 29, FR-020): vuelve a encolar «transcribir» con la muestra del estilo si a su
// carpeta le falta transcripcion.json. Al terminar, el gancho de pipeline.ts (dominio estilo_id, regla 26) la copia a la carpeta.
// No cambia el estado del estilo ni lanza la validación.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion } from "@/lib/api";
import { muestraSinTranscribir } from "@/lib/estilos";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("estilo.transcribir", async (_req, ctx, { id }) => {
  exigirCrearEstilos(ctx);
  const muestra = muestraSinTranscribir(ctx.db, ctx.marca_id, id);
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "transcribir",
    entrada: { entradas: { video: muestra }, opciones: {}, dominio: { estilo_id: id } },
  });
  return ok({ trabajo_id: t.id }, 202);
});
