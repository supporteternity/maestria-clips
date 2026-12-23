// Diseño 2026-12-23 chat-lo-que-faltaba, trozo 2: dónde cabe un vídeo de apoyo nuevo. El motor descarta en silencio el plano
// que pisa a otro, al gancho, al cierre o a un gráfico a pantalla completa; aquí se hace la misma cuenta antes de aplicarlo.
// Espejo de motores/reelkit/kit/engine/broll.py (`leer`), graficos.py (`leer`) y ejecutar.py (tiempos del cierre). Sin disco.
import { idDeApoyo, DUR_APOYO, type Motivo } from "./edicion-cambios";
import { duracionReel, palabrasEnReloj, relojClipAReelPegado, type Segmentos } from "./reloj-edicion";

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const entre = (v: unknown, min: number, max: number, def: number) => (numero(v) ? Math.min(max, Math.max(min, v)) : def);
const r3 = (x: number) => Math.round(x * 1000) / 1000;

const ENTRE_PLANOS = 0.3;
const ANTES_DEL_CIERRE = 0.2;
const MIN_GRAFICO = 1.2;
const MARGEN_FINAL = 1.4;
const MIN_PLANO = 0.8;
const COMENTA = new Set(["comenta", "comentad", "comenten", "comentá", "coméntame", "comentame", "comentadme", "coméntanos", "comentanos"]);

type Tramo = [number, number];
interface PalabraClip {
  texto: string;
  inicio: number;
  fin: number;
}
/** Lo que limita a los vídeos de apoyo, en segundos del Reel. */
export interface SitioDelReel {
  /** Fin del gancho; null si no hay. */
  gancho: number | null;
  /** Inicio del cierre (sin cierre, el final del Reel). */
  cierre: number;
  /** Gráficos a pantalla completa. */
  llenos: Tramo[];
  /** Reloj del clip → reloj del Reel. */
  m: (t: number) => number;
}

/** Inicio del cierre en el reloj del clip; null sin cierre. */
function cierreEnClip(spec: Obj, sonadas: readonly PalabraClip[], finVoz: number): number | null {
  const cta = objeto(spec.cta) ? spec.cta : null;
  if (!cta || cta.activo === false) return null;
  const t0 = numero(cta.t) ? cta.t : 0;
  const resto = Math.max(0, ...(["box_at", "type_at", "punch_at", "dm_at"] as const).map((k) => cta[k]).filter(numero).map((v) => v - t0));
  let t = t0;
  if (numero(cta.desde_el_final)) {
    t = Math.max(0.5, finVoz - cta.desde_el_final);
    const dicha = sonadas.filter((p) => p.inicio >= 0.6 * finVoz && COMENTA.has(p.texto.trim().replace(/^[,.;:¿?¡!]+|[,.;:¿?¡!]+$/g, "").toLowerCase())).at(-1);
    const conVoz = dicha ? Math.min(dicha.inicio - 0.3, finVoz - MARGEN_FINAL - resto) : 0;
    if (dicha && conVoz >= 0.5 * finVoz) t = conVoz;
  }
  const limite = finVoz - MARGEN_FINAL;
  return t + resto > limite ? (t * limite) / (t + resto) : t;
}

function graficosLlenos(v: unknown, gancho: number | null, cierre: number, m: (t: number) => number): Tramo[] {
  const lista = (Array.isArray(v) ? v.slice(0, 20) : [])
    .filter((g): g is Obj & { t: number } => objeto(g) && numero(g.t))
    .map((g) => ({ tipo: g.tipo, st: m(g.t), dur: entre(g.dur, MIN_GRAFICO, 5, 3) }))
    .sort((a, b) => a.st - b.st);
  const out: typeof lista = [];
  for (const x of lista) {
    if ((gancho !== null && x.st < gancho) || x.st > cierre - ANTES_DEL_CIERRE - MIN_GRAFICO) continue;
    x.dur = Math.min(x.dur, cierre - ANTES_DEL_CIERRE - x.st);
    const previo = out.at(-1);
    if (previo && x.st < previo.st + previo.dur + ENTRE_PLANOS) {
      const corto = x.st - ENTRE_PLANOS - previo.st;
      if (corto < MIN_GRAFICO) continue;
      previo.dur = corto;
    }
    out.push(x);
  }
  return out.filter((x) => x.tipo === "lista" || x.tipo === "golpe").map((x) => [x.st, x.st + x.dur]);
}

export function sitioDelReel(spec: Obj, palabras: readonly PalabraClip[], montaje: Segmentos): SitioDelReel {
  const m = (t: number) => relojClipAReelPegado(montaje, t).t;
  const enReel = palabrasEnReloj(montaje, palabras);
  const final = duracionReel(montaje) - 0.05;
  const enClip = cierreEnClip(spec, enReel.map((p) => palabras[p.i]), montaje.segments.at(-1)?.[1] ?? 0);
  const cierre = enClip === null ? final : m(enClip);
  let gancho: number | null = null;
  if (objeto(spec.hook) && enReel.length) {
    const t0 = Math.max(0.05, enReel[0].t);
    const fin = Math.min(t0 + entre(spec.hook.dur, 0.8, 4, 2), cierre - 0.3);
    // Con el título fijo ya en pantalla, el motor no saca el gancho.
    const rotulo = objeto(spec.rotulo) ? spec.rotulo.desde_s : null;
    const desdeRotulo = rotulo === null ? Infinity : numero(rotulo) && rotulo >= 0 && rotulo <= 30 ? rotulo : 0;
    if (desdeRotulo >= fin && fin > t0 + 0.3) gancho = fin;
  }
  const tope = enClip === null && spec.loop !== false ? cierre - 0.2 : cierre; // la vuelta del bucle
  return { gancho, cierre: tope, llenos: graficosLlenos(spec.graficos_clip, gancho, tope, m), m };
}

/** Los planos de `broll_clip` que el motor pinta de verdad, en orden. */
export function apoyosQueSalen(spec: Obj, s: SitioDelReel): { id: string; desde: number; hasta: number }[] {
  const planos = (Array.isArray(spec.broll_clip) ? spec.broll_clip.slice(0, 30) : [])
    .flatMap((p) => {
      const id = idDeApoyo(p);
      if (!id || !objeto(p) || !numero(p.t)) return [];
      const desde = r3(s.m(p.t));
      return [{ id, desde, hasta: desde + r3(entre(p.dur, MIN_PLANO, 4, DUR_APOYO)) }];
    })
    .sort((a, b) => a.desde - b.desde);
  const out: typeof planos = [];
  for (const x of planos) {
    if (x.desde < (out.at(-1)?.hasta ?? -1) + ENTRE_PLANOS || (s.gancho !== null && x.desde < s.gancho) || x.hasta > s.cierre - ANTES_DEL_CIERRE) continue;
    if (s.llenos.some(([a, b]) => x.desde < b && a < x.hasta)) continue;
    out.push(x);
  }
  return out;
}

/** Tramos del Reel donde cabe un plano entero, a décimas y hacia dentro para no rozar los márgenes. */
export function huecosDeApoyo(spec: Obj, s: SitioDelReel): Tramo[] {
  const ocupado: Tramo[] = [...apoyosQueSalen(spec, s).map((x): Tramo => [x.desde - ENTRE_PLANOS, x.hasta + ENTRE_PLANOS]), ...s.llenos].sort((a, b) => a[0] - b[0]);
  const huecos: Tramo[] = [];
  let desde = s.gancho ?? 0;
  for (const [a, b] of [...ocupado, [s.cierre - ANTES_DEL_CIERRE, Infinity] as Tramo]) {
    const ini = desde === 0 ? 0 : Math.ceil((desde + 0.001) * 10) / 10;
    const fin = Math.floor((a - 0.001) * 10) / 10;
    if (fin - ini >= MIN_PLANO - 1e-9) huecos.push([ini, fin]);
    desde = Math.max(desde, b);
  }
  return huecos;
}

/**
 * null si el plano `id` (recién añadido) saldrá en el Reel sin echar a otro; si no, el motivo con los huecos libres.
 * `aBase` pasa del reloj del Reel que saldrá al que ve ahora la persona (cambian si el lote también corta o acelera).
 */
export function sinSitio(spec: Obj, s: SitioDelReel, id: string, aBase: (t: number) => number): Motivo | null {
  const planos = Array.isArray(spec.broll_clip) ? spec.broll_clip : [];
  const sinEl = { ...spec, broll_clip: planos.filter((p) => idDeApoyo(p) !== id) };
  const salen = new Set(apoyosQueSalen(spec, s).map((x) => x.id));
  if (salen.has(id) && apoyosQueSalen(sinEl, s).every((x) => salen.has(x.id))) return null;
  const p = planos.find((x) => idDeApoyo(x) === id);
  const desde = objeto(p) && numero(p.t) ? s.m(p.t) : 0;
  const hasta = desde + (objeto(p) ? entre(p.dur, MIN_PLANO, 4, DUR_APOYO) : 0);
  // Sin el plano en la lista, es que el gancho lo tapaba y se apartó (apartarDelGancho).
  const [es, en] =
    !p || (s.gancho !== null && desde < s.gancho)
      ? ["pisa el gancho del principio", "it overlaps the opening hook"]
      : hasta > s.cierre - ANTES_DEL_CIERRE
        ? ["pisa el cierre o el final", "it overlaps the ending"]
        : s.llenos.some(([a, b]) => desde < b && a < hasta)
          ? ["pisa un gráfico a pantalla completa", "it overlaps a full-screen graphic"]
          : ["pisa otro vídeo de apoyo", "it overlaps another support shot"];
  const huecos = huecosDeApoyo(sinEl, s).map(([a, b]) => [aBase(a), aBase(b)].map((x) => String(Math.round(x * 10) / 10)));
  const libresEs = huecos.length ? `Huecos libres: ${huecos.map(([a, b]) => `de ${a.replace(".", ",")} a ${b.replace(".", ",")} s`).join("; ")}.` : "No queda ningún hueco libre.";
  const libresEn = huecos.length ? `Free gaps: ${huecos.map(([a, b]) => `from ${a} to ${b} s`).join("; ")}.` : "There is no free gap left.";
  return { motivo: `El vídeo de apoyo nuevo no cabe ahí: ${es}. ${libresEs}`, motivo_en: `The new support shot does not fit there: ${en}. ${libresEn}` };
}
