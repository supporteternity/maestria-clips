// GET /api/estilos: estilos de edición. Solo los «validados» se pueden usar (los da la persona; llegan con el motor reelkit).
// POST /api/estilos (regla 26): añade un estilo en borrador desde un formulario multipart. `carpeta` (V2-FR-060, opcional):
// la carpeta del menú donde nace, nueva o no; sin ella, Viral. Con transcripción, 201; sin ella,
// 202 con el trabajo `transcribir` de la muestra (al terminar, su transcripcion.json va a la carpeta del estilo). No lo valida.
import fs from "node:fs";
import path from "node:path";
import { exigirCrearEstilos } from "@/lib/central/rol-edicion";
import { ok, conSesion, ErrorApiLocal } from "@/lib/api";
import { crearEstilo, deshacerEstilo, importarEstilosIncluidos, tieneMuestra, fotoGanchoOriginal, SPEC_MAXIMO_BYTES, MUESTRA_MAXIMA_BYTES, CAPTURAS_MAXIMAS, CAPTURA_MAXIMA_BYTES } from "@/lib/estilos";
import { colaDeLaApp } from "@/lib/trabajos";
import { huecosDeEstilo } from "@/lib/capturas";
import { aparienciaDeEstilo } from "@/lib/apariencia";
import { rutaEnDatos } from "@/lib/brutos";
import { archivoQueExiste } from "@/lib/servir-video";
import { ENERGIAS } from "@/lib/replica";
import { origenDeEstilo } from "@/lib/estilo-enlace";
import { CARPETA_NO_VALE, normalizarCarpeta } from "@/lib/estilos-carpetas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// FR-043 (regla 46): cada estilo añade `huecos`, los huecos de captura de su spec (para elegir qué página oficial va en cada uno).
// Regla 50: y `apariencia`, lo que se ve del estilo (escenas, subtítulos, cierre, música), para dibujar su ficha.
// `tiene_video`: si hay prueba.mp4 (lo que sirve /video). `tiene_muestra`: si hay muestra.mp4 con la que volver a validar (el mismo criterio que POST /api/estilos/:id/validar).
// Estilo desde un enlace (diseño 2026-12-13): `origen` = { url, copiado, aproximado, no_copiado } de analisis.json, o null.
// Regla 48 retirada (dueño, 22-dic): una instalación nueva no trae estilos; el cliente copia los suyos.
// Los estilos del equipo que trae el zip de entrega (estilos-incluidos/), una vez por marca.
export const GET = conSesion("estilo.listar", async (_req, ctx) => {
  importarEstilosIncluidos(ctx.db, { marca_id: ctx.marca_id, persona_id: ctx.persona_id });
  // Mejoras 19-dic (música): `cancion_original` del reel copiado y `pista_id`, la elegida (viva) o, sin elección, la de su spec.
  const filas = ctx.db
    .prepare("SELECT e.id, e.nombre, e.motor, e.estado, e.validado_en, e.creado_en, e.carpeta, e.cancion_original, p.id AS pista_id FROM estilo e LEFT JOIN pista_musica p ON p.id = e.pista_id AND p.eliminado_en IS NULL WHERE e.marca_id = ? AND e.eliminado_en IS NULL ORDER BY e.id")
    .all(ctx.marca_id) as { carpeta: string | null; pista_id: string | null }[];
  return ok({ estilos: filas.map(({ carpeta, ...e }) => ({ ...e, pista_id: e.pista_id ?? pistaDelSpec(rutaEnDatos(carpeta)), bpm_original: bpmDelSpec(rutaEnDatos(carpeta)), energia_original: energiaDelSpec(rutaEnDatos(carpeta)), tiene_poster: tienePoster(rutaEnDatos(carpeta)), tiene_video: tieneVideo(rutaEnDatos(carpeta)), huecos: huecosDeEstilo(rutaEnDatos(carpeta)), apariencia: aparienciaDeEstilo(rutaEnDatos(carpeta)), tiene_muestra: tieneMuestra(carpeta), origen: origenDeEstilo(rutaEnDatos(carpeta)) })) });
});

function pistaDelSpec(carpeta: string | null): string | null {
  try {
    const m = carpeta ? (JSON.parse(fs.readFileSync(path.join(carpeta, "spec.json"), "utf8")) as { music?: { pista?: unknown } }).music : null;
    return typeof m?.pista === "string" ? m.pista : null;
  } catch {
    return null;
  }
}

/** `audio.musica` del spec (lo medido en el reel original), o null. */
function musicaDelSpec(carpeta: string | null): { bpm?: unknown; energia?: unknown } | null {
  try {
    return carpeta ? ((JSON.parse(fs.readFileSync(path.join(carpeta, "spec.json"), "utf8")) as { audio?: { musica?: { bpm?: unknown; energia?: unknown } } }).audio?.musica ?? null) : null;
  } catch {
    return null;
  }
}

/** Fase 7 · R3: el ritmo medido del reel original (`audio.musica.bpm` del spec), para proponer una pista parecida. */
function bpmDelSpec(carpeta: string | null): number | null {
  const bpm = musicaDelSpec(carpeta)?.bpm;
  return typeof bpm === "number" && Number.isFinite(bpm) && bpm >= 30 && bpm <= 300 ? bpm : null;
}

/** Front fácil · S2: la energía de la música del original (`audio.musica.energia`: baja, media o alta), o null. */
function energiaDelSpec(carpeta: string | null): (typeof ENERGIAS)[number] | null {
  const e = musicaDelSpec(carpeta)?.energia;
  return ENERGIAS.find((x) => x === e) ?? null;
}

/** Front fácil · S2: si GET /api/estilos/:id/poster?gancho=1 (la galería) tendrá foto (su mismo criterio: gancho del original, prueba.mp4 o muestra.mp4), así la
 *  galería no pide una imagen que daría 404. */
function tienePoster(carpeta: string | null): boolean {
  return !!carpeta && !!(fotoGanchoOriginal(carpeta) ?? archivoQueExiste(path.join(carpeta, "prueba.mp4")) ?? archivoQueExiste(path.join(carpeta, "muestra.mp4")));
}

/** EC-3: si GET /api/estilos/:id/video tendrá vídeo (solo sirve prueba.mp4), así la galería no lo pide para dar 404. */
function tieneVideo(carpeta: string | null): boolean {
  return !!carpeta && !!archivoQueExiste(path.join(carpeta, "prueba.mp4"));
}

export const POST = conSesion("estilo.crear", async (req, ctx) => {
  exigirCrearEstilos(ctx);
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data")) {
    throw new ErrorApiLocal("datos_invalidos", "Envía el estilo como formulario (multipart/form-data).", 400, { mensaje_en: "Send the style as a form (multipart/form-data)." });
  }
  // formData() lee el cuerpo entero: uno que ya dice pasar de lo máximo que cabe (spec, muestra y 10 capturas, más 5 MB
  // para la transcripción y las cabeceras del formulario) se rechaza antes, como en marca/musica.
  const largo = Number(req.headers.get("content-length"));
  if (Number.isFinite(largo) && largo > SPEC_MAXIMO_BYTES + MUESTRA_MAXIMA_BYTES + CAPTURAS_MAXIMAS * CAPTURA_MAXIMA_BYTES + 5 * 1024 * 1024) {
    throw new ErrorApiLocal("archivo_demasiado_grande", "El estilo pesa demasiado: la muestra hasta 200 MB y cada captura hasta 5 MB.", 413, {
      mensaje_en: "The style is too large: the sample up to 200 MB and each screenshot up to 5 MB.",
    });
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
