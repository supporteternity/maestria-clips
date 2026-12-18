// Colores exactos del logo (diseño 2026-12-18, pedido del cliente: «que no invente colores»). Sin dependencias nuevas:
// ffmpeg decodifica el logo a su tamaño, sin escalar (el scale de swscale, aun con flags=neighbor, saca colores que no
// están en el logo), y aquí se toma 1 de cada `paso` píxeles en filas y columnas, sin mezclar nada. Todo color propuesto
// es un píxel real del logo: el más frecuente de su grupo, nunca una media ni un color aclarado. Se quitan la transparencia, el fondo
// liso que rodea al logo y los bordes suavizados (mezclas de dos colores). Lo que el logo no da va en null.
import { spawn } from "node:child_process";

export type HuecoColor = "accent" | "good" | "bad" | "ink";
export interface ColorDelLogo { hex: string; peso: number }
export interface ColoresDelLogo {
  /** null = el logo no tiene un color que sirva para ese hueco (se queda el que había). */
  sugerido: Record<HuecoColor, string | null>;
  /** Los colores del logo, del más presente al menos; peso de 0 a 1. */
  paleta: ColorDelLogo[];
}

/** Tope de píxeles que se cuentan; los logos más grandes se recorren saltando píxeles. */
const MUESTRAS = 400 * 400;
const NADA: ColoresDelLogo = { sugerido: { accent: null, good: null, bad: null, ink: null }, paleta: [] };

const hex = (c: number[]) => "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Luminancia relativa (WCAG) de #rrggbb, de 0 (negro) a 1 (blanco). */
export function luminancia(c: string): number {
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

/** Tono en grados, saturación y luz (0–1). */
function hsl([r, g, b]: number[]): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

/** ¿c está en la recta entre a y b (una mezcla de los dos, como el borde suavizado entre ellos)? */
function esMezcla(c: number[], a: number[], b: number[]): boolean {
  const ab = [0, 1, 2].map((i) => b[i] - a[i]);
  const largo2 = ab.reduce((s, x) => s + x * x, 0);
  if (largo2 < 40 * 40) return false;
  const t = [0, 1, 2].reduce((s, i) => s + (c[i] - a[i]) * ab[i], 0) / largo2;
  return t > 0.1 && t < 0.9 && dist(c, a.map((x, i) => x + t * ab[i])) < 14;
}

interface Rejilla { w: number; h: number; px: Uint8Array }

/** El logo en RGBA a su tamaño (PAM por la tubería), quedándose con 1 de cada `paso` filas y columnas al vuelo. */
function leer(ruta: string): Promise<Rejilla | null> {
  return new Promise((listo) => {
    const ff = spawn("ffmpeg", ["-v", "error", "-i", ruta, "-frames:v", "1", "-pix_fmt", "rgba", "-c:v", "pam", "-f", "image2pipe", "-"], { stdio: ["ignore", "pipe", "ignore"] });
    const reloj = setTimeout(() => ff.kill("SIGKILL"), 30_000);
    let pendiente: Buffer = Buffer.alloc(0);
    let w = 0, h = 0, paso = 1, y = 0, out: Rejilla | null = null, n = 0;
    ff.stdout.on("data", (trozo: Buffer) => {
      pendiente = pendiente.length ? Buffer.concat([pendiente, trozo]) : trozo;
      if (!out) {
        const fin = pendiente.indexOf("ENDHDR\n");
        if (fin < 0) return;
        const cab = pendiente.subarray(0, fin).toString("latin1");
        w = Number(/WIDTH (\d+)/.exec(cab)?.[1]);
        h = Number(/HEIGHT (\d+)/.exec(cab)?.[1]);
        if (!/DEPTH 4/.test(cab) || !w || !h) return ff.kill("SIGKILL");
        paso = Math.max(1, Math.ceil(Math.sqrt((w * h) / MUESTRAS)));
        out = { w: Math.ceil(w / paso), h: Math.ceil(h / paso), px: new Uint8Array(Math.ceil(w / paso) * Math.ceil(h / paso) * 4) };
        pendiente = pendiente.subarray(fin + 7);
      }
      const fila = w * 4;
      let i = 0;
      for (; i + fila <= pendiente.length && y < h; i += fila, y++) {
        if (y % paso) continue;
        for (let x = 0; x < w; x += paso, n += 4) out.px.set(pendiente.subarray(i + x * 4, i + x * 4 + 4), n);
      }
      pendiente = pendiente.subarray(i);
    });
    ff.on("error", () => { clearTimeout(reloj); listo(null); });
    ff.on("close", () => { clearTimeout(reloj); listo(out && y === h ? out : null); });
  });
}

export async function coloresDeLogo(ruta: string): Promise<ColoresDelLogo> {
  const img = await leer(ruta);
  if (!img) return NADA;
  const { w: AN, h: AL, px: datos } = img;
  // Colores exactos de los píxeles opacos; los semitransparentes son bordes suavizados contra la transparencia.
  const cuenta = new Map<number, number>();
  const borde = new Map<number, number>();
  let enBorde = 0;
  for (let p = 0; p < AN * AL; p++) {
    const i = p * 4;
    if (datos[i + 3] < 250) continue;
    const k = (datos[i] << 16) | (datos[i + 1] << 8) | datos[i + 2];
    cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
    const x = p % AN, y = Math.floor(p / AN);
    if (x === 0 || y === 0 || x === AN - 1 || y === AL - 1) { borde.set(k, (borde.get(k) ?? 0) + 1); enBorde++; }
  }
  const rgb = (k: number) => [k >> 16, (k >> 8) & 255, k & 255];
  let colores = [...cuenta.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ c: rgb(k), n }));
  // Fondo: solo con el borde casi todo opaco (si es transparente, no hay fondo que quitar) y un color claro y neutro o casi
  // negro (±24) que cubre al menos el 60 % del borde; un color de marca a sangre (insignia, cuadrado) no es fondo.
  // Si quitarlo deja casi nada, el logo es ese color.
  const masBorde = [...borde.entries()].sort((a, b) => b[1] - a[1])[0];
  let fondo: number[] | null = null;
  if (masBorde && enBorde >= 0.9 * (2 * AN + 2 * AL - 4)) {
    const f = rgb(masBorde[0]);
    const [, s, l] = hsl(f);
    const cubre = [...borde.entries()].filter(([k]) => dist(rgb(k), f) <= 24).reduce((s, [, n]) => s + n, 0);
    const resto = colores.filter((x) => dist(x.c, f) > 24);
    const total = colores.reduce((s, x) => s + x.n, 0);
    const liso = (s < 0.15 && l > 0.85) || l < 0.06;
    if (liso && cubre >= 0.6 * enBorde && resto.reduce((s, x) => s + x.n, 0) >= 0.05 * total) { fondo = f; colores = resto; }
  }
  // Grupos: cada color se une al primer grupo cercano; el color del grupo es su píxel más frecuente (el primero).
  const grupos: { c: number[]; n: number }[] = [];
  for (const x of colores) {
    const g = grupos.find((g) => dist(g.c, x.c) < 40);
    if (g) g.n += x.n; else grupos.push({ ...x });
  }
  const total = grupos.reduce((s, g) => s + g.n, 0);
  if (!total) return NADA;
  grupos.sort((a, b) => b.n - a.n);
  // Fuera lo poco presente y las mezclas (bordes suavizados) entre dos colores con más peso o con el fondo. Una mezcla
  // con el 8 % o más del logo no es un borde: es un color del logo (un gris entre negro y blanco, un rosa junto al rojo).
  const vale = grupos.filter((g, i) => {
    if (g.n / total < 0.01) return false;
    if (g.n / total >= 0.08) return true;
    const mayores = grupos.slice(0, i).map((m) => m.c).concat(fondo ? [fondo] : []);
    return !mayores.some((a, j) => mayores.slice(j + 1).some((b) => esMezcla(g.c, a, b)));
  }).slice(0, 8);
  const enPaleta = vale.reduce((s, g) => s + g.n, 0);
  const paleta = vale.map((g) => ({ hex: hex(g.c), peso: Math.round((g.n / enPaleta) * 1000) / 1000 }));
  if (!paleta.length) return NADA;

  // Cada hueco con su criterio; mejor un color de peso (≥ 5 %) aún sin usar; si no, se repite el de peso que sirva (antes
  // que tomar un resto del suavizado), y si ninguno sirve, null.
  const usados = new Set<string>();
  const elegir = (sirve: (h: number, s: number, l: number) => boolean, orden?: (a: ColorDelLogo, b: ColorDelLogo) => number) => {
    const c = paleta.filter((p) => sirve(...hsl(rgb(parseInt(p.hex.slice(1), 16)))));
    if (orden) c.sort(orden);
    const x = c.find((p) => p.peso >= 0.05 && !usados.has(p.hex)) ?? c.find((p) => p.peso >= 0.05) ?? c[0];
    if (x) usados.add(x.hex);
    return x?.hex ?? null;
  };
  const vivo = (_h: number, s: number, l: number) => s >= 0.25 && l >= 0.08 && l <= 0.92;
  // Primero el texto (el más oscuro), para que el principal sea otro color del logo si lo hay.
  const ink = elegir((_h, _s, l) => l < 0.35, (a, b) => luminancia(a.hex) - luminancia(b.hex));
  // Sin color vivo, el principal no es el blanco (el de dentro de las letras de un logo limpio) salvo que no haya otro.
  const accent = elegir(vivo) ?? elegir((_h, _s, l) => l <= 0.92) ?? elegir(() => true);
  const good = elegir((h, s, l) => vivo(h, s, l) && h >= 75 && h <= 170);
  const bad = elegir((h, s, l) => vivo(h, s, l) && (h <= 20 || h >= 335));
  return { sugerido: { accent, good, bad, ink }, paleta };
}
