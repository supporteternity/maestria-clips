// V2-FR-061 (hallazgo 6 de la auditoría del 16-dic): las opciones del motor de versiones que salen de la transcripción
// del clip. Los tramos se cortan en los límites de frase (no a mitad) y el último es el cierre (el motor lo deja siempre
// al final); sin título, el gancho es la primera frase. Sin llamadas a IA. Lo usan POST /api/clips/:id/versiones y el
// encargo «crear_versiones» del central.
import fs from "node:fs";
import type Database from "better-sqlite3";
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
    const cta = objeto(spec) && objeto(spec.cta) ? spec.cta : {};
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

/**
 * `opciones` del trabajo «versiones»: `titulo_texto` (el título o, sin él, la primera frase), `tramos` en los límites de
 * frase e `idioma` si la marca escribe en inglés (sin él el motor usa sus plantillas en español). Sin transcripción ni
 * título, {} (el motor hace sus cortes y no hay gancho).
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
  return opciones;
}

/** Decisión 3.6: de dónde sale el gancho que se quemará (va en el dominio del trabajo y luego en version.gancho_origen).
 *  Con ganchos a mano, «manual»; con título, las plantillas sobre él; sin título, la primera frase. Sin nada, {}. */
export function origenDelGancho(opciones: Record<string, unknown>, titulo: string | null): { gancho_origen?: string } {
  if (Array.isArray(opciones.ganchos)) return { gancho_origen: "manual" };
  if (titulo) return { gancho_origen: "plantilla" };
  return typeof opciones.titulo_texto === "string" ? { gancho_origen: "primera_frase" } : {};
}
