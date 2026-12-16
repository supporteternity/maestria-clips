// GET /api/carruseles (lista) y POST /api/carruseles (crear: guion directo o Instagram confirmado). Regla 56.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { consumirToken } from "@/lib/confirmacion";
import { estadoTope } from "@/lib/competencia";
import { CREDITOS_BAJAR, crearDesdeGuion, crearDesdeInstagram, exigirConfirmacion, listarCarruseles } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = conSesion("carrusel.ver", async (_req, ctx) => ok({ carruseles: listarCarruseles(ctx.db, ctx.marca_id) }));

export const POST = conSesion("carrusel.crear", async (req, ctx) => {
  exigirEditar(ctx);
  const cuerpo = await leerJson(req);
  if (cuerpo.modo === "guion") return ok({ carrusel: await crearDesdeGuion(ctx.db, ctx, cuerpo) }, 201);
  if (cuerpo.modo === "instagram") {
    const token = exigirConfirmacion(cuerpo);
    // Como estilos/enlace: si con este crédito se alcanza el tope del mes, hace falta `confirmar_tope` (el token no se gasta).
    if (estadoTope(ctx.db, ctx.marca_id, CREDITOS_BAJAR).supera && cuerpo.confirmar_tope !== true) {
      throw new ErrorApiLocal("tope_alcanzado", "Con esto alcanzarías o superarías tu tope mensual de créditos. Si de verdad quieres gastarlo, confirma también «confirmar_tope».", 409, {
        mensaje_en: "This would reach or go over your monthly credit limit. If you really want to spend it, also confirm \"confirmar_tope\".",
      });
    }
    const { enlace } = consumirToken<{ enlace: string }>("carrusel_instagram", ctx.marca_id, token);
    return ok(crearDesdeInstagram(ctx.db, ctx, enlace), 202);
  }
  throw new ErrorApiLocal("datos_invalidos", "«modo» es «guion» o «instagram».", 400, { mensaje_en: "\"modo\" is \"guion\" or \"instagram\".", campo: "modo" });
});
