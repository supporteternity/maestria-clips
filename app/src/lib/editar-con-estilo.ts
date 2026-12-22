// «Editar con un estilo» (POST /api/clips/:id/editar, contrato y reglas 14, 46 y 48): edita un clip con reelkit y un
// estilo validado. Lo usan la ruta y el trabajador de encargos (crear_versiones con estilo desde el MCP remoto o el CLI,
// hallazgo 12a): las dos pasan por las mismas comprobaciones (estilo validado, carpeta sana, palabra del cierre,
// transcripción) y encolan el mismo trabajo, con su edición con nombre.
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { leerBruto, rutaEnDatos, type ClipPublico } from "./brutos";
import { carpetaDatos } from "./base";
import { capturasDeEstilo, huecosDeSpec } from "./capturas";
import { validarCarpetaEstilo } from "./estilos-validador";
import { rutaCapturaPagina } from "./paginas";
import { colaDeLaApp, edicionEnCurso } from "./trabajos";
import { nuevoId } from "./ulid";
import { aplicarBranding, brandingDeLaMarca } from "./branding";
import { crearEdicion, clipOrigenDe, palabrasDelClip, type PalabraBruto } from "./ediciones";
import { archivoDeLaMusica, edicionEnCursoDeOrigen } from "./cambiar-edicion";
import { rutaLogoDeLaMarca } from "./marca";
import { ARCHIVO_MUSICA, VOLUMEN_MUSICA_POR_DEFECTO } from "./edicion-cambios";
import { pistaParaTextoYMusica } from "./musica";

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
  if (cta?.activo === false) return spec; // P6: sin cierre no hay palabra que poner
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
export function enCursoDelClip(db: Database.Database, marca_id: string, clip_id: string): string | null {
  return edicionEnCursoDeOrigen(db, marca_id, clipOrigenDe(db, marca_id, clip_id)) ?? edicionEnCurso(db, marca_id, clip_id);
}

export interface PedidoEditar {
  db: Database.Database;
  marca_id: string;
  persona_id: string;
  clip: ClipPublico;
  estilo_id: string;
  /** Spec propio (CLI --spec); sin él, el spec.json del estilo con el branding de la marca. */
  spec?: unknown;
  paginas?: unknown;
  palabra?: unknown;
  /** Mejoras 19-dic: una edición más de un lote (una por estilo) que ya pasó el H45 al empezar; no mira la que va delante. */
  enLote?: boolean;
}

/**
 * Comprueba y encola la edición. Lanza ErrorApiLocal (no_encontrado, estilo_no_validado, estilo_incompleto, estilo_roto,
 * datos_invalidos, sin_transcripcion, archivo_falta). Si el clip ya tiene una edición en curso, `{ en_curso }` (H45).
 */
function ponerPistaDelEstilo(db: Database.Database, marca_id: string, estilo_id: string, spec: Record<string, unknown>): Record<string, unknown> {
  const fila = db.prepare("SELECT p.id FROM estilo e JOIN pista_musica p ON p.id = e.pista_id AND p.marca_id = e.marca_id AND p.eliminado_en IS NULL WHERE e.id = ? AND e.marca_id = ?").get(estilo_id, marca_id) as { id: string } | undefined;
  const antes = spec.music && typeof spec.music === "object" ? (spec.music as { bed?: unknown }) : null;
  // D8: la música nunca va por defecto; la recomendada solo se sugiere en EMusicaEstilo. Salvo P5 (22-dic): un estilo
  // «texto y música» sin pista va con la de la marca de ritmo más parecido (sin ninguna, el motor deja la voz y avisa).
  const audio = spec.audio && typeof spec.audio === "object" ? (spec.audio as { musica?: unknown }) : {};
  const id = fila?.id ?? (spec.formato === "texto_musica" && !antes ? pistaParaTextoYMusica(db, marca_id, audio.musica) : null);
  if (!id) return spec;
  const v = typeof antes?.bed === "number" ? antes.bed : VOLUMEN_MUSICA_POR_DEFECTO / 100;
  return { ...spec, music: { pista: id, src: ARCHIVO_MUSICA, bed: v, intro: v, media_start: 0 } };
}

export function editarConEstilo(o: PedidoEditar): { en_curso: string } | { trabajo_id: string; edicion_id: string } {
  const clip = o.clip;
  const capturasDelClip = capturasDePaginas(clip.id, o.paginas);
  const estilo = o.db.prepare("SELECT estado, carpeta, motor FROM estilo WHERE id = ? AND marca_id = ? AND eliminado_en IS NULL").get(o.estilo_id, o.marca_id) as { estado: string; carpeta: string | null; motor: string } | undefined;
  if (!estilo) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404);
  if (estilo.estado !== "validado") throw new ErrorApiLocal("estilo_no_validado", "Este estilo todavía no está validado. Valídalo antes de usarlo.", 409);
  // Sin spec en la petición se usa el spec.json de la carpeta del estilo.
  const rutaSpec = rutaEnDatos(estilo.carpeta ? `${estilo.carpeta}/spec.json` : null);
  if (o.spec === undefined && (!rutaSpec || !fs.existsSync(rutaSpec))) throw new ErrorApiLocal("estilo_incompleto", "Este estilo no tiene spec.json y no se envió un spec.", 409);
  // T2 (auditoría v2, hallazgo 5): la carpeta pasa el validador del menú de Estilos (V2-FR-060), también con un spec propio.
  // 3.5 de DECISIONES-dueño-2026-12-16: el validador completo (contenido de las imágenes y huecos del spec del estilo); un
  // hueco cuya captura llega de una página del clip (`paginas`) cuenta como cubierto.
  const huecosCubiertos = Object.keys(capturasDelClip).map((k) => k.replace(/^captura_/, ""));
  const valido = validarCarpetaEstilo(rutaEnDatos(estilo.carpeta), { motor: estilo.motor, huecosCubiertos });
  if (!valido.ok) {
    throw new ErrorApiLocal("estilo_roto", `Este estilo tiene la carpeta rota: ${valido.motivos[0]} Arréglala en Estilos antes de usarlo.`, 409, {
      mensaje_en: "This style's folder is broken. Fix it in Styles before using it.",
    });
  }
  let spec = o.spec === undefined ? JSON.parse(fs.readFileSync(rutaSpec!, "utf8")) : o.spec;
  spec = ponerPalabra(spec as Record<string, unknown>, o.palabra);
  // Diseño 2026-12-13 estilo-desde-enlace §6: el branding de la marca va encima del spec del ESTILO (sin branding, el del
  // estilo). Un spec propio (CLI --spec) no se toca: quien lo manda ya eligió sus colores (tampoco en sus hijas).
  if (o.spec === undefined) spec = aplicarBranding(spec as Record<string, unknown>, brandingDeLaMarca(o.db, o.marca_id));
  // Mejoras 19-dic (música): la pista elegida en la ficha del estilo (viva) manda sobre la del spec; mismo formato que el chat.
  if (o.spec === undefined) spec = ponerPistaDelEstilo(o.db, o.marca_id, o.estilo_id, spec as Record<string, unknown>);
  // H41 (reglas 46 y 48): con un spec PROPIO (CLI --spec), cada hueco de captura necesita su imagen (del estilo o de una
  // página del clip), como en POST /api/estilos; si no, el render fallaría tarde. Se mira antes de crear la carpeta y de
  // encolar. Con el spec del estilo validado no se mira: ya renderizó al validarse (y estilos validados antes de la
  // regla 48 pueden traer un hueco de la plantilla que el kit no exige).
  const capturas = { ...capturasDeEstilo(rutaEnDatos(estilo.carpeta)), ...capturasDelClip };
  for (const hueco of o.spec === undefined ? [] : huecosDeSpec(spec)) {
    if (!capturas[`captura_${hueco}`]) {
      throw new ErrorApiLocal("datos_invalidos", `Este spec necesita la captura «${hueco}»: añádela al estilo (${hueco}.png, .jpg o .webp) o elige una página oficial del clip para ese hueco.`, 400, {
        mensaje_en: `This spec needs the screenshot "${hueco}": add it to the style (${hueco}.png, .jpg or .webp) or choose an official page of the clip for that slot.`,
        campo: "capturas",
      });
    }
  }
  const bruto = leerBruto(o.db, o.marca_id, clip.bruto_id, true);
  const rutaTr = rutaEnDatos(bruto?.transcripcion_ruta ?? null);
  if (!rutaTr || !fs.existsSync(rutaTr)) throw new ErrorApiLocal("sin_transcripcion", "El vídeo de este clip todavía no está transcrito. Transcríbelo antes.", 409);
  const video = rutaEnDatos(clip.ruta);
  // El logo de Mi marca va en cada render, leído ahora (no se guarda en la edición): diseño 2026-12-14-logo-en-el-cierre.
  const logo = rutaLogoDeLaMarca(o.db, o.marca_id);
  // Mejoras 19-dic: un estilo con música (p. ej. guardado desde una edición) lleva su pista, como las ediciones hijas.
  const musica = archivoDeLaMusica(o.db, o.marca_id, spec as Record<string, unknown>);
  if (!video) throw new ErrorApiLocal("archivo_falta", "No encuentro el vídeo de este clip.", 500);

  // Solo las palabras del clip, con los tiempos en el reloj del clip (reelkit trabaja con el vídeo del clip).
  const delClip = palabrasDelClip((JSON.parse(fs.readFileSync(rutaTr, "utf8")).palabras ?? []) as PalabraBruto[], clip);
  // H45: si el clip (o otra edición de su clip original) ya tiene una edición en cola o en curso, 409 y no se crea otra (doble clic, dos `mclips editar`).
  // Mirar y encolar van en la misma transacción síncrona de better-sqlite3: nada se cuela entre las dos.
  // Versiones v2 (diseño 2026-12-13 §2): la edición con nombre se crea en la misma transacción que encola, con el mismo id
  // que su carpeta (ediciones/<id>). Si el clip ya es un clip editado, la edición cuenta en su clip original.
  const resultado = o.db.transaction((): { en_curso: string } | { trabajo_id: string; edicion_id: string } => {
    const en_curso = o.enLote ? null : enCursoDelClip(o.db, o.marca_id, clip.id);
    if (en_curso) return { en_curso };
    const edicion_id = nuevoId();
    const carpeta = path.join(carpetaDatos(), "ediciones", edicion_id);
    fs.mkdirSync(carpeta, { recursive: true });
    try {
      fs.writeFileSync(path.join(carpeta, "transcripcion.json"), JSON.stringify({ palabras: delClip }));
      fs.writeFileSync(path.join(carpeta, "spec.json"), JSON.stringify(spec));
      // B3 (revisión 2026-12-18): las hijas leen `spec_propio` de estado.json y no tocan su brand.
      if (o.spec !== undefined) fs.writeFileSync(path.join(carpeta, "estado.json"), JSON.stringify({ spec_propio: true }));
      const t = colaDeLaApp(o.db).encolar({
        marca_id: o.marca_id,
        persona_id: o.persona_id,
        tipo: "reelkit",
        entrada: { entradas: { video, transcripcion: path.join(carpeta, "transcripcion.json"), spec: path.join(carpeta, "spec.json"), ...capturas, ...(logo ? { logo } : {}), ...(musica ? { musica } : {}) }, opciones: {}, dominio: { clip_id: clip.id, estilo_id: o.estilo_id } },
      });
      crearEdicion(o.db, {
        id: edicion_id,
        marca_id: o.marca_id,
        persona_id: o.persona_id,
        clip_origen_id: clipOrigenDe(o.db, o.marca_id, clip.id),
        estilo_id: o.estilo_id,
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
  return resultado;
}
