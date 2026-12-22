// POST /api/estilos/local { bruto_id, nombre, carpeta? } (B2 · CLIP-17, 21-dic): «Desde un vídeo mío». Saca el estilo de
// un vídeo propio (subido o grabado) con el motor estilo_local: en local, sin ScrapeCreators ni Claude (0 créditos), así
// que no hay vista previa ni token. Encola `estilo_enlace` con bruto_id (lib/estilo-enlace.ts). 202 { trabajo_id, estilo_id }.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { pedidoVideoPropio } from "@/lib/estilo-enlace";
import { CARPETA_NO_VALE, normalizarCarpeta } from "@/lib/estilos-carpetas";
import { colaDeLaApp, MENSAJE_SIN_ESPACIO, MINIMO_LIBRE_PESADO_BYTES } from "@/lib/trabajos";
import { espacioLibre } from "@/lib/sistema";
import { nuevoId } from "@/lib/ulid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = conSesion("estilo.local", async (req, ctx) => {
  exigirCrearEstilos(ctx);
  const cuerpo = await leerJson(req);
  const { bruto_id, nombre } = pedidoVideoPropio(ctx.db, ctx.marca_id, cuerpo);
  let carpeta: string | null = null;
  if (cuerpo.carpeta !== undefined) {
    carpeta = normalizarCarpeta(cuerpo.carpeta);
    if (!carpeta) throw new ErrorApiLocal("datos_invalidos", CARPETA_NO_VALE.mensaje, 400, { mensaje_en: CARPETA_NO_VALE.mensaje_en, campo: "carpeta" });
  }
  // Regla 38: estilo_enlace es un trabajo pesado; sin espacio no se encola (como en /api/estilos/enlace).
  if (espacioLibre() < MINIMO_LIBRE_PESADO_BYTES) throw new ErrorApiLocal("sin_espacio", MENSAJE_SIN_ESPACIO, 507);
  const estilo_id = nuevoId();
  const t = colaDeLaApp(ctx.db).encolar({ marca_id: ctx.marca_id, persona_id: ctx.persona_id, tipo: "estilo_enlace", entrada: { estilo_id, url: "", bruto_id, nombre, ...(carpeta ? { carpeta_menu: carpeta } : {}), dominio: { estilo_id } } });
  return ok({ trabajo_id: t.id, estilo_id }, 202);
});
