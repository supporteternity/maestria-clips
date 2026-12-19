// POST /api/competencia/:id/buscar: paso 2 de 2 (diseño 2026-12-18 §8). Con confirmar:true y el token de la vista previa
// encola el trabajo `competencia_buscar` → 202 { trabajo_id }. Si lo más que puede costar (3 + 36) alcanzaría o superaría
// el tope mensual, además hace falta confirmar_tope:true. Antes de encolar: 409 sin_confirmacion, 400 sin_clave y 409 busqueda_en_curso.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { leerCompetencia, estadoTope, exigirClaveScrapeCreators, busquedaEnCurso, COSTE_MAX_BUSQUEDA } from "@/lib/competencia";
import { colaDeLaApp } from "@/lib/trabajos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("competencia.buscar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const cuerpo = await leerJson(req);
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Esto gasta créditos: pide antes la vista previa y confirma con su token.", 409, { mensaje_en: "This spends credits: ask for the preview first and confirm with its token." });
  }
  const cuenta = leerCompetencia(ctx.db, ctx.marca_id, id);
  if (!cuenta) return fallo("no_encontrado", "No existe esa cuenta de la competencia.", 404);
  if (estadoTope(ctx.db, ctx.marca_id, COSTE_MAX_BUSQUEDA).supera && cuerpo.confirmar_tope !== true) {
    throw new ErrorApiLocal("tope_alcanzado", "Con esta búsqueda alcanzarías o superarías tu tope mensual de créditos. Si de verdad quieres gastarlos, confirma también «confirmar_tope».", 409, {
      mensaje_en: "This search would reach or go over your monthly credit limit. If you really want to spend them, also confirm \"confirmar_tope\".",
    });
  }
  exigirClaveScrapeCreators(ctx.db, ctx.marca_id);
  // Antes de gastar el token: con otra búsqueda de esta cuenta en marcha, el token sigue valiendo para después.
  if (busquedaEnCurso(ctx.db, ctx.marca_id, cuenta.id)) {
    throw new ErrorApiLocal("busqueda_en_curso", `Ya se están buscando los vídeos de @${cuenta.usuario}. Espera a que termine.`, 409, { mensaje_en: `The videos from @${cuenta.usuario} are already being searched. Wait until it finishes.` });
  }
  const carga = consumirToken<{ cuenta_id: string }>("buscar_competencia", ctx.marca_id, cuerpo.token_confirmacion);
  if (carga.cuenta_id !== cuenta.id) throw new ErrorApiLocal("token_invalido", "Ese token es de otra cuenta. Pide otra vista previa.");
  const t = colaDeLaApp(ctx.db).encolar({
    marca_id: ctx.marca_id,
    persona_id: ctx.persona_id,
    tipo: "competencia_buscar",
    entrada: { confirmar_tope: cuerpo.confirmar_tope === true, dominio: { cuenta_competencia_id: cuenta.id } },
  });
  return ok({ trabajo_id: t.id }, 202);
});
