// POST /api/competencia/:id/buscar/vista-previa: paso 1 de 2. Dice cuánto cuesta y da un token; no gasta nada.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { leerCompetencia, estadoTope, quePasaraBusqueda, CREDITOS_POR_BUSQUEDA } from "@/lib/competencia";
import type { VistaPrevia } from "@/contratos/tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("competencia.buscar_vista_previa", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  const cuenta = leerCompetencia(ctx.db, ctx.marca_id, id);
  if (!cuenta) return fallo("no_encontrado", "No existe esa cuenta de la competencia.", 404);
  const tope = estadoTope(ctx.db, ctx.marca_id, CREDITOS_POR_BUSQUEDA);
  const { token, caduca_en } = emitirToken("buscar_competencia", ctx.marca_id, { cuenta_id: cuenta.id });
  const vista: VistaPrevia & { requiere_confirmacion_extra: boolean; avisos_en: string[] } = {
    ...quePasaraBusqueda(cuenta.usuario),
    coste_creditos: CREDITOS_POR_BUSQUEDA,
    avisos: tope.avisos,
    avisos_en: tope.avisos_en,
    token_confirmacion: token,
    caduca_en,
    requiere_confirmacion_extra: tope.supera,
  };
  return ok(vista);
});
