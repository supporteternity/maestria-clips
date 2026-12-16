// POST /api/competencia/:id/buscar: paso 2 de 2. Con confirmar:true y el token de la vista previa; gasta 1 crédito.
// Si la búsqueda alcanzaría o superaría el tope mensual, además hace falta confirmar_tope:true.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { leerCompetencia, estadoTope, buscarReels, CREDITOS_POR_BUSQUEDA } from "@/lib/competencia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("competencia.buscar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const cuerpo = await leerJson(req);
  if (cuerpo.confirmar !== true || typeof cuerpo.token_confirmacion !== "string" || !cuerpo.token_confirmacion) {
    throw new ErrorApiLocal("sin_confirmacion", "Esto gasta créditos: pide antes la vista previa y confirma con su token.");
  }
  const cuenta = leerCompetencia(ctx.db, ctx.marca_id, id);
  if (!cuenta) return fallo("no_encontrado", "No existe esa cuenta de la competencia.", 404);
  if (estadoTope(ctx.db, ctx.marca_id, CREDITOS_POR_BUSQUEDA).supera && cuerpo.confirmar_tope !== true) {
    throw new ErrorApiLocal("tope_alcanzado", "Con esta búsqueda alcanzarías o superarías tu tope mensual de créditos. Si de verdad quieres gastarlos, confirma también «confirmar_tope».", 409, {
      mensaje_en: "This search would reach or go over your monthly credit limit. If you really want to spend them, also confirm \"confirmar_tope\".",
    });
  }
  const carga = consumirToken<{ cuenta_id: string }>("buscar_competencia", ctx.marca_id, cuerpo.token_confirmacion);
  if (carga.cuenta_id !== cuenta.id) throw new ErrorApiLocal("token_invalido", "Ese token es de otra cuenta. Pide otra vista previa.");
  return ok(await buscarReels(ctx.db, ctx, cuenta));
});
