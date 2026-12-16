// GET /api/estilos: estilos de edición. Solo los «validados» se pueden usar (los da la persona; llegan con el motor reelkit).
// POST /api/estilos (regla 26): añade un estilo en borrador desde un formulario multipart. `carpeta` (V2-FR-060, opcional):
// la carpeta del menú donde nace, nueva o no; sin ella, Viral. Con transcripción, 201; sin ella,
// 202 con el trabajo `transcribir` de la muestra (al terminar, su transcripcion.json va a la carpeta del estilo). No lo valida.
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { crearEstilo, deshacerEstilo, asegurarEstiloDeSerie, tieneMuestra } from "@/lib/estilos";
import { colaDeLaApp } from "@/lib/trabajos";
import { huecosDeEstilo } from "@/lib/capturas";
import { aparienciaDeEstilo } from "@/lib/apariencia";
import { rutaEnDatos } from "@/lib/brutos";
import { origenDeEstilo } from "@/lib/estilo-enlace";
import { CARPETA_NO_VALE, normalizarCarpeta } from "@/lib/estilos-carpetas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// FR-043 (regla 46): cada estilo añade `huecos`, los huecos de captura de su spec (para elegir qué página oficial va en cada uno).
// Regla 50: y `apariencia`, lo que se ve del estilo (escenas, subtítulos, cierre, música), para dibujar su ficha.
// `tiene_muestra`: si hay muestra.mp4 con la que volver a validar (el mismo criterio que POST /api/estilos/:id/validar).
// Estilo desde un enlace (diseño 2026-12-13): `origen` = { url, copiado, aproximado, no_copiado } de analisis.json, o null.
// Regla 48: la primera vez que la marca mira sus estilos aparece el estilo de serie, ya validado.
export const GET = conSesion("estilo.listar", async (_req, ctx) => {
  asegurarEstiloDeSerie(ctx.db, ctx);
  const filas = ctx.db.prepare("SELECT id, nombre, motor, estado, validado_en, creado_en, carpeta FROM estilo WHERE marca_id = ? AND eliminado_en IS NULL ORDER BY id").all(ctx.marca_id) as { carpeta: string | null }[];
  return ok({ estilos: filas.map(({ carpeta, ...e }) => ({ ...e, huecos: huecosDeEstilo(rutaEnDatos(carpeta)), apariencia: aparienciaDeEstilo(rutaEnDatos(carpeta)), tiene_muestra: tieneMuestra(carpeta), origen: origenDeEstilo(rutaEnDatos(carpeta)) })) });
});

export const POST = conSesion("estilo.crear", async (req, ctx) => {
  exigirCrearEstilos(ctx);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    throw new ErrorApiLocal("datos_invalidos", "Envía el estilo como formulario (multipart/form-data).", 400, { mensaje_en: "Send the style as a form (multipart/form-data)." });
  }
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ErrorApiLocal("datos_invalidos", "Envía el estilo como formulario (multipart/form-data).", 400, { mensaje_en: "Send the style as a form (multipart/form-data)." });
  }
  // V2-FR-060: la carpeta del menú se mira antes de crear nada y no llega a crearEstilo (que no admite campos de más).
  const carpetas = form.getAll("carpeta");
  form.delete("carpeta");
  const carpeta_menu = carpetas.length ? (carpetas.length === 1 ? normalizarCarpeta(carpetas[0]) : null) : undefined;
  if (carpeta_menu === null) throw new ErrorApiLocal("datos_invalidos", CARPETA_NO_VALE.mensaje, 400, { mensaje_en: CARPETA_NO_VALE.mensaje_en, campo: "carpeta" });
  const { estilo, muestra, transcribir } = await crearEstilo(ctx.db, ctx, form);
  if (carpeta_menu) ctx.db.prepare("UPDATE estilo SET carpeta_menu = ? WHERE id = ?").run(carpeta_menu, estilo.id);
  if (!transcribir) return ok({ estilo }, 201);
  try {
    const t = colaDeLaApp(ctx.db).encolar({
      marca_id: ctx.marca_id,
      persona_id: ctx.persona_id,
      tipo: "transcribir",
      entrada: { entradas: { video: muestra }, opciones: {}, dominio: { estilo_id: estilo.id } },
    });
    return ok({ estilo, trabajo_id: t.id }, 202);
  } catch (e) {
    deshacerEstilo(ctx.db, estilo.id);
    throw e;
  }
});
