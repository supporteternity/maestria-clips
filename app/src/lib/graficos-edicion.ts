// Diseño 2026-12-23 chat-lo-que-faltaba, trozo 3: los gráficos de un Reel vistos y tocados desde una edición (objetos 3D e
// imágenes en cualquier momento, y quitar cualquiera). Funciones puras. El motor (graficos.py, broll.py) recorta o descarta
// en silencio lo que se pisa: aquí se hace la misma cuenta para rechazarlo antes, con motivo.
type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** El motor solo mira los 20 primeros (graficos.py). */
export const MAX_GRAFICOS = 20;
export const DUR_MIN = 1.2;
export const DUR_MAX = 5;
/** Aire entre dos gráficos y antes del cierre, como graficos.py. */
const ENTRE = 0.3;
const ANTES_DEL_CIERRE = 0.2;
/** Los tiempos se guardan a milésimas en el reloj del clip: al volver al del Reel pueden bailar un poco. */
const TOL = 0.005;
const ID = /^g(\d{1,4})$/;

/** El spec con un id estable («g<n>») en cada gráfico. Los de antes del 23-dic no lo traen: se dan por orden, y la edición
 *  hija ya los guarda, así que quitar uno no mueve los demás. El mismo objeto si no falta ninguno. */
export function conIdsDeGraficos<T extends Obj | null>(spec: T): T {
  const lista = spec?.graficos_clip;
  if (!Array.isArray(lista)) return spec;
  const vistos = new Set<unknown>();
  const falta = lista.map((g) => {
    const mal = objeto(g) && (typeof g.id !== "string" || !ID.test(g.id) || vistos.has(g.id));
    if (objeto(g) && !mal) vistos.add(g.id);
    return mal;
  });
  if (!falta.includes(true)) return spec;
  let n = mayorId([...vistos]);
  return { ...spec, graficos_clip: lista.map((g, i) => (falta[i] ? { ...(g as Obj), id: `g${++n}` } : g)) };
}

function mayorId(ids: readonly unknown[]): number {
  return ids.reduce<number>((m, id) => Math.max(m, Number(ID.exec(String(id))?.[1] ?? 0)), 0);
}

/** Un id que no lleva ningún gráfico de esas listas. */
export function siguienteIdDeGrafico(...listas: unknown[]): string {
  return `g${mayorId(listas.flatMap((l) => (Array.isArray(l) ? l : [])).map((g) => (objeto(g) ? g.id : null))) + 1}`;
}

/** Entre qué segundos del Reel puede ir un gráfico: desde el fin del gancho hasta el cierre (o el final). */
export interface LimitesGraficos {
  gancho: number | null;
  cierre: number;
  /** false: sin cierre, `cierre` es el final del Reel. */
  hayCierre: boolean;
}

export interface GraficoEnReel {
  id: string;
  g: Obj;
  a: number;
  z: number;
}

/** Los gráficos que de verdad se ven, con sus segundos del Reel: la misma cuenta que `leer` de graficos.py. */
export function graficosEnReel(lista: unknown, m: (t: number) => number, l: LimitesGraficos): GraficoEnReel[] {
  if (!Array.isArray(lista)) return [];
  const out: GraficoEnReel[] = [];
  const orden = lista
    .slice(0, MAX_GRAFICOS)
    .filter((g): g is Obj => objeto(g) && numero(g.t))
    .map((g) => ({ id: String(g.id ?? ""), g, a: m(g.t as number), dur: numero(g.dur) ? Math.min(DUR_MAX, Math.max(DUR_MIN, g.dur)) : 3 }))
    .sort((x, y) => x.a - y.a);
  for (const { id, g, a, dur } of orden) {
    if ((l.gancho !== null && a < l.gancho) || a > l.cierre - ANTES_DEL_CIERRE - DUR_MIN) continue;
    const previo = out.at(-1);
    if (previo && a < previo.z + ENTRE) {
      if (a - ENTRE - previo.a < DUR_MIN) continue;
      previo.z = a - ENTRE;
    }
    out.push({ id, g, a, z: Math.min(a + dur, l.cierre - ANTES_DEL_CIERRE) });
  }
  return out;
}

export interface Choque {
  id: string;
  motivo: string;
  motivo_en: string;
}
interface Ocupado {
  a: number;
  z: number;
  es: string;
  en: string;
}

/**
 * Los gráficos nuevos que no caben donde se piden (el motor los recortaría o los quitaría sin decirlo), cada uno con su
 * motivo y los segundos libres. `aBase` pasa un segundo del Reel nuevo al Reel que ve la persona.
 */
export function choquesDeGraficos(
  lista: unknown,
  nuevos: ReadonlySet<string>,
  apoyos: readonly { id: string | null; a: number; z: number }[],
  m: (t: number) => number,
  l: LimitesGraficos,
  aBase: (t: number) => number = (t) => t,
): Choque[] {
  if (!Array.isArray(lista)) return [];
  const esNuevo = (g: unknown): g is Obj => objeto(g) && nuevos.has(String(g.id));
  const s = (x: number, coma: string) => String(Math.round(aBase(x) * 10) / 10).replace(".", coma);
  const ocupado: Ocupado[] = [
    ...graficosEnReel(lista.filter((g) => !esNuevo(g)), m, l).map((x) => ({ a: x.a - ENTRE, z: x.z + ENTRE, es: `ya sale otro gráfico (${x.id}, ${s(x.a, ",")}–${s(x.z, ",")} s)`, en: `another graphic is already there (${x.id}, ${s(x.a, ".")}–${s(x.z, ".")} s)` })),
    ...apoyos.map((x) => ({ a: x.a, z: x.z, es: `sale un vídeo de apoyo${x.id ? ` (${x.id}, ${s(x.a, ",")}–${s(x.z, ",")} s)` : ""}`, en: `a support shot is on screen${x.id ? ` (${x.id}, ${s(x.a, ".")}–${s(x.z, ".")} s)` : ""}` })),
  ];
  const desde = l.gancho ?? 0;
  const hasta = l.cierre - ANTES_DEL_CIERRE;
  const out: Choque[] = [];
  const pendientes = lista.filter(esNuevo);
  for (const g of pendientes) {
    if (!numero(g.t) || !numero(g.dur)) continue;
    const a = m(g.t);
    const z = a + g.dur;
    const pisa = ocupado.find((o) => a < o.z - TOL && z > o.a + TOL);
    const porque =
      a < desde
        ? { es: `ahí está el gancho (hasta el ${s(desde, ",")} s)`, en: `the hook is there (until ${s(desde, ".")} s)` }
        : z > hasta + TOL
          ? l.hayCierre
            ? { es: `ahí entra el cierre (en el ${s(l.cierre, ",")} s)`, en: `the ending comes in there (at ${s(l.cierre, ".")} s)` }
            : { es: `el Reel se acaba (tiene que terminar antes del ${s(hasta, ",")} s)`, en: `the Reel ends (it must finish before ${s(hasta, ".")} s)` }
          : pisa;
    if (!porque) {
      ocupado.push({ a: a - ENTRE, z: z + ENTRE, es: "choca con otro que añades en el mismo cambio", en: "it clashes with another one you add in the same change" });
      continue;
    }
    const libres = huecos(ocupado, desde, hasta).map(([x, y]) => [Math.ceil(aBase(x) * 10 - 1e-6) / 10, Math.floor(aBase(y) * 10 + 1e-6) / 10]);
    const decir = (coma: string) => libres.map(([x, y]) => `${String(x).replace(".", coma)}–${String(y).replace(".", coma)}`).join(", ");
    out.push({
      id: String(g.id),
      motivo: `No cabe del ${s(a, ",")} al ${s(z, ",")} s: ${porque.es}. ${libres.length ? `Segundos libres: ${decir(",")}.` : "No queda ningún hueco libre: quita antes otro gráfico."}`,
      motivo_en: `It does not fit from ${s(a, ".")} to ${s(z, ".")} s: ${porque.en}. ${libres.length ? `Free seconds: ${decir(".")}.` : "There is no free gap left: remove another graphic first."}`,
    });
  }
  return out;
}

/** Los trozos libres de al menos 1,2 s entre `desde` y `hasta`. */
function huecos(ocupado: readonly Ocupado[], desde: number, hasta: number): [number, number][] {
  const out: [number, number][] = [];
  let x = desde;
  for (const o of [...ocupado].sort((p, q) => p.a - q.a)) {
    if (Math.min(o.a, hasta) - x >= DUR_MIN) out.push([x, Math.min(o.a, hasta)]);
    x = Math.max(x, o.z);
  }
  if (hasta - x >= DUR_MIN) out.push([x, hasta]);
  return out;
}

/** Lo que dice o enseña un gráfico, en una línea, para que Claude sepa cuál es. */
export function textoDeGrafico(g: Obj): string {
  const t = (k: string) => (typeof g[k] === "string" ? (g[k] as string) : "");
  const partes =
    g.tipo === "lista" ? [t("titulo"), ...(Array.isArray(g.items) ? g.items.filter((x): x is string => typeof x === "string") : [])]
    : g.tipo === "dato" ? [`${numero(g.valor) ? g.valor : ""}${t("sufijo")}`, t("etiqueta")]
    : g.tipo === "versus" ? [t("malo"), t("bueno")]
    : [t("titulo"), t("palabra"), t("emoji"), t("objeto"), t("imagen"), t("texto")];
  return partes.filter(Boolean).join(" · ");
}
