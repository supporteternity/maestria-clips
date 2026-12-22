// V2-FR-061 (hallazgo 6 de la auditoría del 16-dic): las opciones del motor de versiones que salen de la transcripción
// del clip. Los tramos se cortan en los límites de frase (no a mitad) y el último es el cierre (el motor lo deja siempre
// al final); sin título, el gancho es la primera frase. Sin llamadas a IA. Lo usan POST /api/clips/:id/versiones y el
// encargo «crear_versiones» del central.
import fs from "node:fs";
import type Database from "better-sqlite3";
import { leerBranding } from "./branding";
import { rutaEnDatos, type ClipPublico } from "./brutos";
import { palabrasDelClip, type PalabraBruto } from "./ediciones";
import { palabrasEnReloj, relojClipAReelPegado, type Segmentos } from "./reloj-edicion";

export interface Frase {
  texto: string;
  inicio: number;
  fin: number;
}

/** Pausa entre dos palabras que ya cuenta como fin de frase aunque no haya punto. */
const PAUSA_FRASE_S = 0.7;
const FIN_DE_FRASE = /[.?!…]["»”)]*$/;
/** El motor admite de 3 a 8 tramos de al menos 0,5 s (motores/versiones/ejecutar.py). */
const TRAMOS_MAXIMOS = 8;
const TRAMO_MINIMO_S = 0.5;
const MAX_GANCHO = 120;
const PALABRAS_MINIMAS_GANCHO = 4;
const r3 = (x: number) => Math.round(x * 1000) / 1000;
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const objeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Las palabras agrupadas en frases: una frase acaba en . ? ! … o antes de una pausa de PAUSA_FRASE_S o más. */
export function frasesDe(palabras: readonly PalabraBruto[]): Frase[] {
  const frases: Frase[] = [];
  let actual: PalabraBruto[] = [];
  const cerrar = () => {
    if (actual.length) frases.push({ texto: actual.map((w) => w.texto.trim()).join(" "), inicio: actual[0].inicio, fin: actual[actual.length - 1].fin });
    actual = [];
  };
  palabras.forEach((w, i) => {
    if (!w.texto.trim()) return;
    actual.push(w);
    const siguiente = palabras[i + 1];
    if (FIN_DE_FRASE.test(w.texto.trim()) || !siguiente || siguiente.inicio - w.fin >= PAUSA_FRASE_S) cerrar();
  });
  cerrar();
  return frases;
}

/**
 * Tramos `[[inicio, fin], …]` seguidos desde 0 con los cortes en el hueco entre dos frases. El último tramo es el cierre:
 * empieza en el último hueco (o, si se sabe dónde empieza el CTA, `cierreDesde`, en el último hueco antes de él). Lo de
 * antes se parte en hasta 7 tramos lo más iguales posible. null si no salen al menos 3 tramos (el motor usa los suyos).
 */
export function tramosDeFrases(frases: readonly Frase[], cierreDesde: number | null): [number, number][] | null {
  if (frases.length < 3) return null;
  const huecos = frases.slice(1).map((f, i) => r3((frases[i].fin + f.inicio) / 2));
  const fin = r3(frases[frases.length - 1].fin);
  const antesDelCta = cierreDesde === null ? huecos : huecos.filter((h) => h <= cierreDesde + 1e-9);
  const inicioCierre = antesDelCta.filter((h) => fin - h >= TRAMO_MINIMO_S).at(-1);
  if (inicioCierre === undefined) return null;
  const candidatos = huecos.filter((h) => h >= TRAMO_MINIMO_S && inicioCierre - h >= TRAMO_MINIMO_S);
  const partes = Math.min(TRAMOS_MAXIMOS - 1, candidatos.length + 1);
  const elegidos: number[] = [];
  for (let j = 1; j < partes; j++) {
    const ideal = (inicioCierre * j) / partes;
    const libres = candidatos.filter((c) => !elegidos.includes(c));
    if (!libres.length) break;
    elegidos.push(libres.reduce((m, c) => (Math.abs(c - ideal) < Math.abs(m - ideal) ? c : m)));
  }
  const cortes: number[] = [];
  for (const c of [...elegidos].sort((a, b) => a - b)) if (c - (cortes.at(-1) ?? 0) >= TRAMO_MINIMO_S) cortes.push(c);
  if (cortes.length && inicioCierre - cortes[cortes.length - 1] < TRAMO_MINIMO_S) cortes.pop();
  const limites = [0, ...cortes, inicioCierre, fin];
  const tramos = limites.slice(1).map((b, i) => [limites[i], b] as [number, number]);
  return tramos.length >= 3 ? tramos : null;
}

/** El gancho sin título: la primera frase (si tiene menos de 4 palabras, con las siguientes), hasta 120 caracteres
 *  cortando en una palabra con «…». null sin frases. */
export function ganchoDeFrases(frases: readonly Frase[]): string | null {
  let texto = "";
  for (const f of frases) {
    texto = texto ? `${texto} ${f.texto}` : f.texto;
    if (texto.split(/\s+/).length >= PALABRAS_MINIMAS_GANCHO) break;
  }
  texto = texto.trim();
  if (!texto) return null;
  if (texto.length <= MAX_GANCHO) return texto;
  let corto = "";
  for (const w of texto.split(/\s+/)) {
    const mas = corto ? `${corto} ${w}` : w;
    if (mas.length > MAX_GANCHO - 1) break;
    corto = mas;
  }
  return `${corto || texto.slice(0, MAX_GANCHO - 1)}…`;
}

function leerJson(ruta: string | null): unknown {
  if (!ruta) return undefined;
  try {
    return JSON.parse(fs.readFileSync(ruta, "utf8"));
  } catch {
    return undefined;
  }
}

function palabrasDe(v: unknown, clave: string, texto: string, inicio: string, fin: string): PalabraBruto[] | null {
  const lista = objeto(v) ? v[clave] : undefined;
  if (!Array.isArray(lista)) return null;
  return lista
    .filter((w): w is Record<string, unknown> => objeto(w) && typeof w[texto] === "string" && numero(w[inicio]) && numero(w[fin]))
    .map((w) => ({ texto: w[texto] as string, inicio: w[inicio] as number, fin: w[fin] as number }));
}

/**
 * Las palabras en el reloj del VÍDEO del clip y, si es un clip editado por reelkit, dónde empieza su cierre (CTA).
 * - Clip editado (un trabajo reelkit hecho lo creó): transcript.json y segments.json de su proyecto, pasados al reloj del
 *   reel; el CTA, de su spec.json. Si faltan, null: la transcripción del bruto no vale (el reel quitó silencios y aceleró).
 * - Clip recortado: la transcripción del bruto, solo las palabras de su tramo y en su reloj.
 */
export function transcripcionDelClip(db: Database.Database, marca_id: string, clip: ClipPublico): { palabras: PalabraBruto[]; cierreDesde: number | null } | null {
  const reel = db
    .prepare("SELECT id FROM trabajo WHERE marca_id = ? AND tipo = 'reelkit' AND estado = 'hecho' AND eliminado_en IS NULL AND json_extract(resultado_json, '$.datos.clip_id') = ? ORDER BY creado_en DESC LIMIT 1")
    .get(marca_id, clip.id) as { id: string } | undefined;
  if (reel) {
    const proyecto = (archivo: string) => rutaEnDatos(`trabajos/${reel.id}/salida/proyecto/${archivo}`);
    const seg = leerJson(proyecto("segments.json"));
    const palabras = palabrasDe(leerJson(proyecto("transcript.json")), "words", "text", "start", "end");
    if (!objeto(seg) || !numero(seg.speed) || seg.speed <= 0 || !Array.isArray(seg.segments) || !palabras?.length) return null;
    const segmentos: Segmentos = { speed: seg.speed, segments: (seg.segments as unknown[]).filter((s): s is [number, number] => Array.isArray(s) && s.length === 2 && numero(s[0]) && numero(s[1])) };
    if (!segmentos.segments.length) return null;
    const spec = leerJson(proyecto("spec.json"));
    const cta = objeto(spec) && objeto(spec.cta) && spec.cta.activo !== false ? spec.cta : {}; // activo false: sin cierre
    const tiempos = ["t", "box_at", "type_at", "punch_at", "dm_at"].map((k) => cta[k]).filter(numero);
    return {
      palabras: palabrasEnReloj(segmentos, palabras).map((w) => ({ texto: w.w, inicio: w.t, fin: w.fin })),
      cierreDesde: tiempos.length ? relojClipAReelPegado(segmentos, Math.min(...tiempos)).t : null,
    };
  }
  const bruto = db.prepare("SELECT transcripcion_ruta FROM bruto WHERE id = ? AND marca_id = ?").get(clip.bruto_id, marca_id) as { transcripcion_ruta: string | null } | undefined;
  const palabras = palabrasDe(leerJson(rutaEnDatos(bruto?.transcripcion_ruta ?? null)), "palabras", "texto", "inicio", "fin");
  return palabras ? { palabras: palabrasDelClip(palabras, clip), cierreDesde: null } : null;
}

/** Lo más que admite el motor de versiones en opciones.gancho_hasta_s (motores/versiones, GANCHO_HASTA_MAX_S). */
const GANCHO_HASTA_MAX_S = 30;
/** Sin poder leer el gancho de la edición, se supone que dura esto (EV-1). */
const GANCHO_QUEMADO_S = 3;

/**
 * EV-1 (revisión 21-dic): si el clip es la salida de una edición (una fila viva en `edicion` con ese clip_id), hasta qué
 * segundo del vídeo lleva quemado el gancho de reelkit: el inicio de la primera palabra (como mínimo 0,05) más
 * spec.hook.dur (0,8–4 s, 2 por defecto, como motores/reelkit/kit/engine/estilo.py). Sin spec.hook legible, 3 s. null si
 * no es un clip editado (el motor de versiones pinta su título como siempre).
 */
export function ganchoQuemadoHasta(db: Database.Database, marca_id: string, clip_id: string, palabras: readonly PalabraBruto[] | null): number | null {
  const editado = db.prepare("SELECT 1 FROM edicion WHERE marca_id = ? AND clip_id = ? AND eliminado_en IS NULL LIMIT 1").get(marca_id, clip_id);
  if (!editado) return null;
  const reel = db
    .prepare("SELECT id FROM trabajo WHERE marca_id = ? AND tipo = 'reelkit' AND estado = 'hecho' AND eliminado_en IS NULL AND json_extract(resultado_json, '$.datos.clip_id') = ? ORDER BY creado_en DESC LIMIT 1")
    .get(marca_id, clip_id) as { id: string } | undefined;
  const spec = reel ? leerJson(rutaEnDatos(`trabajos/${reel.id}/salida/proyecto/spec.json`)) : undefined;
  // Réplica idéntica P1 (22-dic): el rótulo fijo hace de gancho quemado (con formato «texto_musica» siempre lo hay).
  // shortcut: con «final» o «cierre» vale hasta GANCHO_HASTA_MAX_S (30 s, el tope del motor); en un clip más largo el título
  // podría salir a partir de ahí. Si hace falta, pasar el fin real del rótulo en el reloj del clip.
  if (objeto(spec) && (objeto(spec.rotulo) || spec.formato === "texto_musica")) {
    const hasta = objeto(spec.rotulo) ? spec.rotulo.hasta : undefined;
    return numero(hasta) && hasta >= 0.5 && hasta <= GANCHO_HASTA_MAX_S ? r3(hasta) : GANCHO_HASTA_MAX_S;
  }
  const hook = objeto(spec) && objeto(spec.hook) ? spec.hook : null;
  if (!hook) return GANCHO_QUEMADO_S;
  const dur = numero(hook.dur) ? Math.min(4, Math.max(0.8, hook.dur)) : 2;
  return r3(Math.max(0.05, palabras?.[0]?.inicio ?? 0) + dur);
}

/** Diseño 2026-12-18 §1: como mucho, las que admite el motor (MAX_HERMANAS). */
const MAX_HERMANAS = 40;
const HUELLA = /^[0-9a-f]{16}$/;
const huella = (v: unknown, partes: number): string[] | null =>
  Array.isArray(v) && v.length === partes && v.every((x) => typeof x === "string" && HUELLA.test(x)) ? (v as string[]) : null;

export interface Hermana {
  huella_dhash: string[];
  huella_amplia: string[] | null;
  receta: string | null;
  orden: number[] | null;
  gancho: string | null;
  /** El puesto (1–5) que tenía en su tanda: el motor no pone el mismo orden ni el mismo gancho en ese puesto (V2). */
  numero: number | null;
}

/** V1: las tandas de antes del catálogo no guardaban `receta`, pero siempre usaron r01–r05 (la versión n, la n), y su
 *  velocidad y recorte final no han cambiado desde el 8-dic (las reservas no los tocan): con eso se sabe cuál era. */
const RECETAS_DE_SIEMPRE: Record<string, string> = { "1:0": "r01", "1.04:0.4": "r02", "1.08:0.8": "r03", "0.96:1.2": "r04", "1.12:1.6": "r05" };
const recetaDe = (c: Record<string, unknown>): string | null =>
  typeof c.receta === "string" ? c.receta : (RECETAS_DE_SIEMPRE[`${c.velocidad}:${c.recorte_final_s}`] ?? null);

/**
 * Diseño 2026-12-18 §1: las versiones ya hechas del mismo clip original (edicion.clip_origen_id) en las DEMÁS ediciones
 * hechas de la misma marca, sea cual sea su estilo (el mismo, otro o NULL: la edición 2 que nace del chat sobre la 1
 * también cuenta, D3), de la última tanda «versiones» hecha de cada una, para que el motor no las repita. Se leen de
 * trabajo.resultado_json (la tabla version no guarda la huella amplia ni la receta: sin migración). Si pasan de 40
 * (MAX_HERMANAS), se quedan las de las tandas más recientes; las que no tienen la huella de 2 fotogramas bien se saltan
 * (el motor rechazaría toda la tanda).
 */
export function hermanasDelClip(db: Database.Database, marca_id: string, clip_id: string): Hermana[] {
  const filas = db
    .prepare(
      `WITH o AS (
         SELECT COALESCE((SELECT clip_origen_id FROM edicion WHERE clip_id = @clip AND marca_id = @marca AND eliminado_en IS NULL ORDER BY id LIMIT 1), @clip) AS origen
       ), h AS (
         SELECT DISTINCT e.clip_id FROM edicion e, o
          WHERE e.clip_origen_id = o.origen AND e.marca_id = @marca AND e.eliminado_en IS NULL AND e.estado = 'hecha'
            AND e.clip_id IS NOT NULL AND e.clip_id <> @clip
       ), t AS (
         SELECT resultado_json, creado_en, id,
                ROW_NUMBER() OVER (PARTITION BY json_extract(entrada_json, '$.dominio.clip_id') ORDER BY creado_en DESC, id DESC) AS n
           FROM trabajo
          WHERE marca_id = @marca AND tipo = 'versiones' AND estado = 'hecho' AND eliminado_en IS NULL AND json_valid(resultado_json)
            AND json_extract(entrada_json, '$.dominio.clip_id') IN (SELECT clip_id FROM h)
       )
       SELECT j.value AS v FROM t, json_each(t.resultado_json, '$.datos.versiones') j
        WHERE t.n = 1 ORDER BY t.creado_en DESC, t.id DESC, j.key`,
    )
    .all({ marca: marca_id, clip: clip_id }) as { v: unknown }[];
  const hermanas: Hermana[] = [];
  for (const { v } of filas) {
    let x: unknown;
    try {
      x = typeof v === "string" ? JSON.parse(v) : v;
    } catch {
      continue;
    }
    if (!objeto(x)) continue;
    const dhash = huella(x.huella_dhash, 2);
    if (!dhash) continue;
    const cambios = objeto(x.cambios) ? x.cambios : {};
    const orden = cambios.orden_tramos;
    hermanas.push({
      huella_dhash: dhash,
      huella_amplia: huella(x.huella_amplia, 8),
      receta: recetaDe(cambios),
      orden: Array.isArray(orden) && orden.every((i) => Number.isInteger(i)) ? (orden as number[]) : null,
      gancho: typeof x.gancho === "string" ? x.gancho : null,
      numero: Number.isInteger(x.numero) && (x.numero as number) >= 1 && (x.numero as number) <= 5 ? (x.numero as number) : null,
    });
    if (hermanas.length === MAX_HERMANAS) break;
  }
  return hermanas;
}

/**
 * `opciones` del trabajo «versiones»: `titulo_texto` (el título o, sin él, la primera frase), `tramos` en los límites de
 * frase, `idioma` si la marca escribe en inglés (sin él el motor usa sus plantillas en español), `hermanas` si otros
 * estilos ya hicieron versiones de este clip, `marca` ({accent, letra?}) si la marca tiene branding y `gancho_hasta_s` si el
 * clip es la salida de una edición (EV-1), con `cierre_desde_s` si se sabe dónde empieza su cierre (EV-3). Sin nada de eso,
 * {} (el motor hace sus cortes y no hay gancho).
 */
export function opcionesDeVersiones(db: Database.Database, marca_id: string, clip: ClipPublico, titulo: string | null): Record<string, unknown> {
  const opciones: Record<string, unknown> = {};
  const tr = transcripcionDelClip(db, marca_id, clip);
  const frases = tr ? frasesDe(tr.palabras) : [];
  const gancho = titulo ?? ganchoDeFrases(frases);
  if (gancho) opciones.titulo_texto = gancho;
  const tramos = tr ? tramosDeFrases(frases, tr.cierreDesde) : null;
  if (tramos) opciones.tramos = tramos;
  const marca = db.prepare("SELECT idioma_textos, gancho_aspecto FROM marca WHERE id = ?").get(marca_id) as { idioma_textos: string; gancho_aspecto: string } | undefined;
  if (marca?.idioma_textos === "en") opciones.idioma = "en";
  // Decisión 3.6: el aspecto «Classic» solo se manda si la marca lo eligió (sin él, el motor usa el de siempre).
  if (marca?.gancho_aspecto === "classic") opciones.gancho_aspecto = "classic";
  // Diseño 2026-12-18 §1 y §3.1: lo que ya hicieron otros estilos con este clip y el acento (y la letra) de la marca.
  const hermanas = hermanasDelClip(db, marca_id, clip.id);
  if (hermanas.length) opciones.hermanas = hermanas;
  const branding = leerBranding(marca_id);
  if (branding) opciones.marca = { accent: branding.accent, ...(branding.letra ? { letra: branding.letra } : {}) };
  // EV-1: el clip editado ya lleva su gancho quemado: el motor no pinta el título encima.
  const gancho_hasta_s = ganchoQuemadoHasta(db, marca_id, clip.id, tr?.palabras ?? null);
  if (gancho_hasta_s !== null) opciones.gancho_hasta_s = gancho_hasta_s;
  // EV-3: y su cierre (la píldora «Comenta…») quemado desde ahí: el título tampoco se pinta encima.
  if (gancho_hasta_s !== null && tr?.cierreDesde != null) opciones.cierre_desde_s = tr.cierreDesde;
  return opciones;
}

/** Decisión 3.6: de dónde sale el gancho que se quemará (va en el dominio del trabajo y luego en version.gancho_origen).
 *  Con ganchos a mano, «manual»; con título, las plantillas sobre él; sin título, la primera frase. Sin nada, {}. */
export function origenDelGancho(opciones: Record<string, unknown>, titulo: string | null): { gancho_origen?: string } {
  if (Array.isArray(opciones.ganchos)) return { gancho_origen: "manual" };
  if (titulo) return { gancho_origen: "plantilla" };
  return typeof opciones.titulo_texto === "string" ? { gancho_origen: "primera_frase" } : {};
}
