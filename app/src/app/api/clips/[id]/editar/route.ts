// POST /api/clips/:id/editar { estilo_id, spec?, paginas?, palabra? } (contrato, reglas 14, 46 y 48): edita el clip con reelkit y un estilo validado.
import fs from "node:fs";
import path from "node:path";
import { ok, fallo, conSesion, leerJson, ErrorApiLocal } from "@/lib/api";
import { exigirEditar } from "@/lib/central/rol-edicion";
import { leerBruto, leerClip, rutaEnDatos } from "@/lib/brutos";
import { carpetaDatos } from "@/lib/base";
import { capturasDeEstilo, huecosDeSpec } from "@/lib/capturas";
import { validarCarpetaEstilo } from "@/lib/estilos-validador";
import { rutaCapturaPagina } from "@/lib/paginas";
import { colaDeLaApp, edicionEnCurso } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import { aplicarBranding, leerBranding } from "@/lib/branding";
import { crearEdicion, clipOrigenDe, palabrasDelClip, type PalabraBruto } from "@/lib/ediciones";
import { edicionEnCursoDeOrigen } from "@/lib/cambiar-edicion";
import { rutaLogoDeLaMarca } from "@/lib/marca";
import type Database from "better-sqlite3";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** FR-043 (regla 46): `paginas` = { <hueco>: <id de página> }. La captura de esa página oficial del clip sustituye a la del
 *  estilo en ese hueco (captura_<hueco>). El hueco se llama como admite el motor (a-z y _). */
function capturasDePaginas(clip_id: string, paginas: unknown): Record<string, string> {
  if (paginas === undefined) return {};
  const invalido = (mensaje: string, mensaje_en: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo: "paginas" });
  if (!paginas || typeof paginas !== "object" || Array.isArray(paginas)) throw invalido("`paginas` debe ser un objeto { hueco: página }.", "`paginas` must be an object { slot: page }.");
  const r: Record<string, string> = {};
  for (const [hueco, pid] of Object.entries(paginas as Record<string, unknown>)) {
    if (!/^[a-z_]+$/.test(hueco)) throw invalido(`El hueco «${hueco}» no es válido: solo letras minúsculas y _.`, `The slot “${hueco}” is not valid: only lowercase letters and _.`);
    const ruta = typeof pid === "string" ? rutaCapturaPagina(clip_id, pid) : null;
    if (!ruta) throw invalido(`La página «${String(pid)}» no existe en este clip o no tiene captura.`, `The page “${String(pid)}” does not exist in this clip or has no screenshot.`);
    r[`captura_${hueco}`] = ruta;
  }
  return r;
}

/** Regla 48: la palabra del cierre («Comenta: PALABRA…») va en cta.keyword. Un spec que aún lleva el relleno «PALABRA» la exige. */
function ponerPalabra(spec: Record<string, unknown>, palabra: unknown): Record<string, unknown> {
  const invalido = (mensaje: string, mensaje_en: string) => new ErrorApiLocal("datos_invalidos", mensaje, 400, { mensaje_en, campo: "palabra" });
  if (palabra !== undefined && (typeof palabra !== "string" || palabra.trim().length > 30 || /[\r\n]/.test(palabra))) {
    throw invalido("La palabra para comentar va en una línea y tiene como mucho 30 caracteres.", "The comment word goes on one line and has 30 characters at most.");
  }
  const dada = typeof palabra === "string" ? palabra.trim() : "";
  const cta = spec.cta && typeof spec.cta === "object" && !Array.isArray(spec.cta) ? (spec.cta as Record<string, unknown>) : null;
  if (!dada) {
    if (cta?.keyword === "PALABRA") throw invalido("Escribe la palabra que la gente comentará (sale en el cierre del reel).", "Type the word people will comment (it shows in the reel's ending).");
    return ponerPalabraEnAviso(spec, typeof cta?.keyword === "string" ? cta.keyword.trim() : "");
  }
  return ponerPalabraEnAviso(cta ? { ...spec, cta: { ...cta, keyword: dada } } : spec, dada);
}

const escaparHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Montaje de prueba del 12-dic (informe 32 §10): el aviso de antes del cierre (`teaser.html`, «Comenta <b>PALABRA</b> ↓»)
 * también lleva el relleno. Se cambia por la palabra del cierre, escapada porque `teaser.html` es HTML (spec.md).
 */
function ponerPalabraEnAviso(spec: Record<string, unknown>, palabra: string): Record<string, unknown> {
  if (!palabra || palabra === "PALABRA") return spec;
  let r = spec;
  const t = spec.teaser && typeof spec.teaser === "object" && !Array.isArray(spec.teaser) ? (spec.teaser as Record<string, unknown>) : null;
  if (typeof t?.html === "string" && /\bPALABRA\b/.test(t.html)) r = { ...r, teaser: { ...t, html: t.html.replace(/\bPALABRA\b/g, () => escaparHtml(palabra)) } };
  // Prueba real del 14-dic: un estilo copiado trae «Escríbeme PALABRA» en el cierre. label y dm_text son texto plano (el
  // motor los escapa): la palabra va tal cual, con función para que «$&» no sea un patrón de reemplazo.
  const c = r.cta && typeof r.cta === "object" && !Array.isArray(r.cta) ? (r.cta as Record<string, unknown>) : null;
  if (c) {
    const cambiado = { ...c };
    for (const k of ["label", "dm_text"]) if (typeof c[k] === "string") cambiado[k] = (c[k] as string).replace(/\bPALABRA\b/g, () => palabra);
    r = { ...r, cta: cambiado };
  }
  return r;
}

/** H45: una edición en curso por clip ORIGINAL (como /cambios y /chat). Mira todas las ediciones del original del clip y,
 *  por si es un trabajo viejo sin fila `edicion`, los trabajos del propio clip. */
function enCursoDelClip(db: Database.Database, marca_id: string, clip_id: string): string | null {
  return edicionEnCursoDeOrigen(db, marca_id, clipOrigenDe(db, marca_id, clip_id)) ?? edicionEnCurso(db, marca_id, clip_id);
}

function respuestaEnCurso(trabajo_id: string): Response {
  // Como fallo(), más `trabajo_id`: la pantalla y el CLI pueden seguir la edición que ya va.
  return ok(
    {
      error: {
        codigo: "edicion_en_curso",
        mensaje: "Este clip ya se está editando. Espera a que acabe.",
        mensaje_en: "This clip is already being edited. Wait for it to finish.",
        trabajo_id,
      },
    },
    409,
  );
}

export const POST = conSesion<{ id: string }>("clip.editar", async (req, ctx, { id }) => {
  exigirEditar(ctx);
  const { estilo_id, spec: specPedido, paginas, palabra } = await leerJson(req);
  if (typeof estilo_id !== "string" || !estilo_id.trim()) throw new ErrorApiLocal("datos_invalidos", "Indica el estilo (estilo_id).", 400, { mensaje_en: "Choose the style (estilo_id).", campo: "estilo_id" });
  if (specPedido !== undefined && (!specPedido || typeof specPedido !== "object" || Array.isArray(specPedido))) throw new ErrorApiLocal("datos_invalidos", "El spec debe ser un objeto JSON.", 400, { mensaje_en: "The spec must be a JSON object.", campo: "spec" });
  const clip = leerClip(ctx.db, ctx.marca_id, id);
  if (!clip) return fallo("no_encontrado", "No existe ese clip.", 404);
  // H45: se mira antes (para no leer ni escribir nada en balde) y otra vez dentro de la transacción que encola.
  const yaVa = enCursoDelClip(ctx.db, ctx.marca_id, clip.id);
  if (yaVa) return respuestaEnCurso(yaVa);
  const capturasDelClip = capturasDePaginas(clip.id, paginas);
  const estilo = ctx.db.prepare("SELECT estado, carpeta, motor FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(estilo_id.trim(), ctx.marca_id) as { estado: string; carpeta: string | null; motor: string } | undefined;
  if (!estilo) return fallo("no_encontrado", "No existe ese estilo.", 404);
  if (estilo.estado !== "validado") throw new ErrorApiLocal("estilo_no_validado", "Este estilo todavía no está validado. Valídalo antes de usarlo.", 409);
  // Sin spec en la petición se usa el spec.json de la carpeta del estilo.
  const rutaSpec = rutaEnDatos(estilo.carpeta ? `${estilo.carpeta}/spec.json` : null);
  if (specPedido === undefined && (!rutaSpec || !fs.existsSync(rutaSpec))) throw new ErrorApiLocal("estilo_incompleto", "Este estilo no tiene spec.json y no se envió un spec.", 409);
  // T2 (auditoría v2, hallazgo 5): la carpeta pasa el validador del menú de Estilos (V2-FR-060), también con un spec propio.
  // Sin mirar imágenes ni huecos: con el spec del estilo validado ya renderizó (H41) y las capturas sueltas se ignoran.
  const valido = validarCarpetaEstilo(rutaEnDatos(estilo.carpeta), { motor: estilo.motor, soloEstructura: true });
  if (!valido.ok) {
    throw new ErrorApiLocal("estilo_roto", `Este estilo tiene la carpeta rota: ${valido.motivos[0]} Arréglala en Estilos antes de usarlo.`, 409, {
      mensaje_en: "This style's folder is broken. Fix it in Styles before using it.",
    });
  }
  let spec = specPedido === undefined ? JSON.parse(fs.readFileSync(rutaSpec!, "utf8")) : specPedido;
  spec = ponerPalabra(spec as Record<string, unknown>, palabra);
  // Diseño 2026-12-13 estilo-desde-enlace §6: el branding de la marca va encima del spec del ESTILO (sin branding, el del
  // estilo). Un spec propio (CLI --spec) no se toca: quien lo manda ya eligió sus colores.
  if (specPedido === undefined) spec = aplicarBranding(spec as Record<string, unknown>, leerBranding(ctx.marca_id));
  // H41 (reglas 46 y 48): con un spec PROPIO (CLI --spec), cada hueco de captura necesita su imagen (del estilo o de una
  // página del clip), como en POST /api/estilos; si no, el render fallaría tarde. Se mira antes de crear la carpeta y de
  // encolar. Con el spec del estilo validado no se mira: ya renderizó al validarse (y estilos validados antes de la
  // regla 48 pueden traer un hueco de la plantilla que el kit no exige).
  const capturas = { ...capturasDeEstilo(rutaEnDatos(estilo.carpeta)), ...capturasDelClip };
  for (const hueco of specPedido === undefined ? [] : huecosDeSpec(spec)) {
    if (!capturas[`captura_${hueco}`]) {
      throw new ErrorApiLocal("datos_invalidos", `Este spec necesita la captura «${hueco}»: añádela al estilo (${hueco}.png, .jpg o .webp) o elige una página oficial del clip para ese hueco.`, 400, {
        mensaje_en: `This spec needs the screenshot "${hueco}": add it to the style (${hueco}.png, .jpg or .webp) or choose an official page of the clip for that slot.`,
        campo: "capturas",
      });
    }
  }
  const bruto = leerBruto(ctx.db, ctx.marca_id, clip.bruto_id);
  const rutaTr = rutaEnDatos(bruto?.transcripcion_ruta ?? null);
  if (!rutaTr || !fs.existsSync(rutaTr)) throw new ErrorApiLocal("sin_transcripcion", "El vídeo de este clip todavía no está transcrito. Transcríbelo antes.", 409);
  const video = rutaEnDatos(clip.ruta);
  // El logo de Mi marca va en cada render, leído ahora (no se guarda en la edición): diseño 2026-12-14-logo-en-el-cierre.
  const logo = rutaLogoDeLaMarca(ctx.db, ctx.marca_id);
  if (!video) throw new ErrorApiLocal("archivo_falta", "No encuentro el vídeo de este clip.", 500);

  // Solo las palabras del clip, con los tiempos en el reloj del clip (reelkit trabaja con el vídeo del clip).
  const delClip = palabrasDelClip((JSON.parse(fs.readFileSync(rutaTr, "utf8")).palabras ?? []) as PalabraBruto[], clip);
  // H45: si el clip (o otra edición de su clip original) ya tiene una edición en cola o en curso, 409 y no se crea otra (doble clic, dos `mclips editar`).
  // Mirar y encolar van en la misma transacción síncrona de better-sqlite3: nada se cuela entre las dos.
  // Versiones v2 (diseño 2026-12-13 §2): la edición con nombre se crea en la misma transacción que encola, con el mismo id
  // que su carpeta (ediciones/<id>). Si el clip ya es un clip editado, la edición cuenta en su clip original.
  const resultado = ctx.db.transaction((): { en_curso: string } | { trabajo_id: string; edicion_id: string } => {
    const en_curso = enCursoDelClip(ctx.db, ctx.marca_id, clip.id);
    if (en_curso) return { en_curso };
    const edicion_id = nuevoId();
    const carpeta = path.join(carpetaDatos(), "ediciones", edicion_id);
    fs.mkdirSync(carpeta, { recursive: true });
    try {
      fs.writeFileSync(path.join(carpeta, "transcripcion.json"), JSON.stringify({ palabras: delClip }));
      fs.writeFileSync(path.join(carpeta, "spec.json"), JSON.stringify(spec));
      const t = colaDeLaApp(ctx.db).encolar({
        marca_id: ctx.marca_id,
        persona_id: ctx.persona_id,
        tipo: "reelkit",
        entrada: { entradas: { video, transcripcion: path.join(carpeta, "transcripcion.json"), spec: path.join(carpeta, "spec.json"), ...capturas, ...(logo ? { logo } : {}) }, opciones: {}, dominio: { clip_id: clip.id, estilo_id: estilo_id.trim() } },
      });
      crearEdicion(ctx.db, {
        id: edicion_id,
        marca_id: ctx.marca_id,
        persona_id: ctx.persona_id,
        clip_origen_id: clipOrigenDe(ctx.db, ctx.marca_id, clip.id),
        estilo_id: estilo_id.trim(),
        carpeta: `ediciones/${edicion_id}`,
        origen: "estilo",
        trabajo_id: t.id,
      });
      return { trabajo_id: t.id, edicion_id };
    } catch (err) {
      // Sin trabajo (p. ej. 507 sin_espacio) no se deja una carpeta suelta (como en cambiar-edicion.ts).
      fs.rmSync(carpeta, { recursive: true, force: true });
      throw err;
    }
  })();
  if ("en_curso" in resultado) return respuestaEnCurso(resultado.en_curso);
  return ok({ trabajo_id: resultado.trabajo_id, edicion_id: resultado.edicion_id }, 202);
});
