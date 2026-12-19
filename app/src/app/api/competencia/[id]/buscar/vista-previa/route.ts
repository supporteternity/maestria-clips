// POST /api/competencia/:id/buscar/vista-previa: paso 1 de 2. Dice cuánto puede costar (3 páginas + hasta 36 fotos) y lo
// normal según la última búsqueda, y da un token; no gasta nada (diseño 2026-12-18 §3.4).
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, fallo, conSesion } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { leerCompetencia, estadoTope, exigirClaveScrapeCreators, quePasaraBusqueda, costeEstimadoBusqueda, PAGINAS_POR_BUSQUEDA, FOTOS_PAGO_MAX, COSTE_MAX_BUSQUEDA } from "@/lib/competencia";
import type { VistaPrevia } from "@/contratos/tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion<{ id: string }>("competencia.buscar_vista_previa", async (_req, ctx, { id }) => {
  exigirEditar(ctx);
  const cuenta = leerCompetencia(ctx.db, ctx.marca_id, id);
  if (!cuenta) return fallo("no_encontrado", "No existe esa cuenta de la competencia.", 404);
  // Diseño §1.9: sin clave, el aviso con su enlace sale antes de la caja de créditos, no después del sí.
  exigirClaveScrapeCreators(ctx.db, ctx.marca_id);
  const tope = estadoTope(ctx.db, ctx.marca_id, COSTE_MAX_BUSQUEDA);
  const coste_estimado = costeEstimadoBusqueda(ctx.db, ctx.marca_id, cuenta.id);
  const { token, caduca_en } = emitirToken("buscar_competencia", ctx.marca_id, { cuenta_id: cuenta.id });
  const vista: VistaPrevia & { requiere_confirmacion_extra: boolean; avisos_en: string[]; fotos_max: number; coste_max: number; coste_estimado: number; paginas_max: number; quedan: number | null } = {
    ...quePasaraBusqueda(cuenta.usuario, coste_estimado),
    coste_creditos: PAGINAS_POR_BUSQUEDA,
    fotos_max: FOTOS_PAGO_MAX,
    coste_max: COSTE_MAX_BUSQUEDA,
    coste_estimado,
    paginas_max: PAGINAS_POR_BUSQUEDA,
    avisos: tope.avisos,
    quedan: tope.quedan,
    avisos_en: tope.avisos_en,
    token_confirmacion: token,
    caduca_en,
    requiere_confirmacion_extra: tope.supera,
  };
  return ok(vista);
});
