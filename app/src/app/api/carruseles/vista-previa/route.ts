// POST /api/carruseles/vista-previa { modo: "instagram", enlace } (regla 56): paso 1 de 2 de copiar un carrusel de
// Instagram. Comprueba el enlace (un reel o un enlace de otro sitio: 400 no_es_carrusel), dice el gasto y da un token.
import { exigirEditar } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { emitirToken } from "@/lib/confirmacion";
import { estadoTope } from "@/lib/competencia";
import { leerSecreto, simulando } from "@/lib/conexiones";
import { CREDITOS_BAJAR, enlaceCarrusel, quePasara } from "@/lib/carruseles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("carrusel.crear_vista_previa", async (req, ctx) => {
  exigirEditar(ctx);
  const enlace = enlaceCarrusel((await leerJson(req)).enlace);
  if (!simulando() && !leerSecreto(ctx.db, ctx.marca_id, "scrapecreators")) {
    throw new ErrorApiLocal("sin_clave", "Falta la clave de ScrapeCreators. Añádela en Ajustes → Conexiones.", 400, { mensaje_en: "The ScrapeCreators key is missing. Add it in Settings → Connections." });
  }
  const tope = estadoTope(ctx.db, ctx.marca_id, CREDITOS_BAJAR);
  const { token, caduca_en } = emitirToken("carrusel_instagram", ctx.marca_id, { enlace });
  return ok({
    ...quePasara.instagram(enlace),
    gasto: { creditos_scrapecreators: CREDITOS_BAJAR, imagenes_codex: 0, llamadas_claude: 1 },
    avisos: tope.avisos,
    avisos_en: tope.avisos_en,
    token_confirmacion: token,
    caduca_en,
    requiere_confirmacion_extra: tope.supera,
  });
});
