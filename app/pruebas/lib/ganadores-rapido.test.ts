// T8-2 (auditoría 17-dic): agruparGanadores compara cada ganador con cada publicación. Antes cada comparación hacía
// JSON.parse y BigInt de las dos huellas (2000 publicaciones y 400 ganadores: segundos con la app congelada).
// huellasParecidas tiene que dar lo mismo que antes y el agrupado tardar poco.
import { describe, it, expect } from "vitest";
import { huellasParecidas } from "@/lib/publicaciones";
import { agruparGanadores } from "@/lib/metricas";

/** La versión de antes, tal cual: la referencia. */
function referencia(a: string | null, b: string | null): boolean {
  if (!a || !b) return false;
  const bits = (x: bigint) => {
    let n = 0;
    while (x) {
      n += Number(x & 1n);
      x >>= 1n;
    }
    return n;
  };
  try {
    const x = (JSON.parse(a) as string[]).map((h) => BigInt("0x" + h));
    const y = (JSON.parse(b) as string[]).map((h) => BigInt("0x" + h));
    if (!x.length || x.length !== y.length) return false;
    const lisa = (h: bigint) => h === 0n || h === (1n << 64n) - 1n;
    if (x.some(lisa) || y.some(lisa)) return false;
    return x.reduce((t, h, i) => t + bits(h ^ y[i]), 0) / x.length <= 8;
  } catch {
    return a === b;
  }
}

// Generador fijo (sin Math.random) para que la prueba sea siempre la misma.
let semilla = 12345;
const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const hex = () => Array.from({ length: 16 }, () => "0123456789abcdef"[Math.floor(azar() * 16)]).join("");
/** Cambia n bits al azar de un hash de 16 cifras hexadecimales. */
const tocar = (h: string, n: number) => {
  let v = BigInt("0x" + h);
  for (let i = 0; i < n; i++) v ^= 1n << BigInt(Math.floor(azar() * 64));
  return v.toString(16).padStart(16, "0");
};
const huella = (hs: string[]) => JSON.stringify(hs);

describe("huellas y ganadores sin O(G×P) caro (T8-2)", () => {
  it("huellasParecidas da lo mismo que antes, también en los casos raros", () => {
    const raros = [
      null, "", "igual", "no es json", "[]", "{}", "5", '["zz"]', '[""]', '[123]', '["0x10"]', '["1","2"]',
      huella(["0000000000000000", "ffff0000ffff0000"]), huella(["ffffffffffffffff", "ffff0000ffff0000"]),
      huella(["00000000000000ff", "ffff0000ffff0000"]), huella(["abc", "def"]), huella(["0ffffffffffffffff", "1"]),
      huella(["1ffffffffffffffff", "2"]), huella(["ABCDEF0123456789", "1234"]),
    ];
    for (const a of raros) for (const b of raros) expect(huellasParecidas(a, b), `${a} · ${b}`).toBe(referencia(a, b));
    for (let i = 0; i < 400; i++) {
      const base = [hex(), hex(), hex()];
      const otra = base.map((h) => tocar(h, Math.floor(azar() * 20)));
      expect(huellasParecidas(huella(base), huella(otra))).toBe(referencia(huella(base), huella(otra)));
    }
  });

  it("2000 publicaciones y 400 candidatas se agrupan en menos de 1 s", () => {
    const videos = Array.from({ length: 600 }, () => [hex(), hex(), hex(), hex()]);
    const todas = Array.from({ length: 2000 }, (_, i) => ({ id: `P${i}`, huella_dhash: huella(videos[i % videos.length].map((h) => tocar(h, 2))) }));
    const candidatas = todas.slice(0, 400).map((p, i) => ({ ...p, vistas: 1000 + i }));
    const t0 = performance.now();
    const g = agruparGanadores({ candidatas, elegibles: todas, todas, manuales: [], vistasDe: () => null, pegando: new Set() });
    const ms = performance.now() - t0;
    expect(g.length).toBe(400); // 400 candidatas de 400 vídeos distintos
    expect(g[0].publicaciones.length).toBeGreaterThan(1); // reúne las otras publicaciones del mismo vídeo
    expect(ms).toBeLessThan(1000);
  });
});
