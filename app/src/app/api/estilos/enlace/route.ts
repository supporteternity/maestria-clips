// POST /api/estilos/enlace { confirmar: true, token_confirmacion, confirmar_tope? } (diseño 2026-12-13 §2): paso 2 de 2.
// Gasta el token y encola el trabajo `estilo_enlace` (lib/estilo-enlace.ts). 202 { trabajo_id, estilo_id }; el estilo
// aparece en borrador cuando el trabajo termina bien (resultado.datos.estilo_id), en la carpeta elegida en la vista previa.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { estadoTope } from "@/lib/competencia";
import { CREDITOS_ESTILO_ENLACE, exigirNombreLibre } from "@/lib/estilo-enlace";
import { colaDeLaApp, MENSAJE_SIN_ESPACIO, MINIMO_LIBRE_PESADO_BYTES } from "@/lib/trabajos";
import { espacioLibre } from "@/lib/sistema";
import { nuevoId } from "@/lib/ulid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("estilo.enlace", async (req, ctx) => {
  exigirCrearEstilos(ctx);
  const cuerpo = await leerJson(req);
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Esto gasta créditos: pide antes la vista previa y confirma con su token.", 400, { mensaje_en: "This spends credits: ask for the preview first and confirm with its token." });
  }
  if (estadoTope(ctx.db, ctx.marca_id, CREDITOS_ESTILO_ENLACE).supera && cuerpo.confirmar_tope !== true) {
    throw new ErrorApiLocal("tope_alcanzado", "Con esto alcanzarías o superarías tu tope mensual de créditos. Si de verdad quieres gastarlo, confirma también «confirmar_tope».", 409, {
      mensaje_en: "This would reach or go over your monthly credit limit. If you really want to spend it, also confirm \"confirmar_tope\".",
    });
  }
  // Regla 38: es un trabajo pesado (Whisper): sin espacio no se encola.
  if (espacioLibre() < MINIMO_LIBRE_PESADO_BYTES) throw new ErrorApiLocal("sin_espacio", MENSAJE_SIN_ESPACIO, 507);
  const { url, nombre, carpeta } = consumirToken<{ url: string; nombre: string; carpeta?: string }>("estilo_enlace", ctx.marca_id, cuerpo.token_confirmacion);
  exigirNombreLibre(ctx.db, ctx.marca_id, nombre);
  const estilo_id = nuevoId();
  const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "estilo_enlace", entrada: { estilo_id, url, nombre, ...(carpeta ? { carpeta_menu: carpeta } : {}), dominio: { estilo_id } } });
  return ok({ trabajo_id: t.id, estilo_id }, 202);
});
