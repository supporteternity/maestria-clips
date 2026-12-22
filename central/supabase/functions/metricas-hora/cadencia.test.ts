// deno test -A: la regla de cadencia del central con la MISMA tabla de casos que la app (app/src/lib/cadencia-casos.json).
import { proximaLectura, proximaLecturaEn, rachaSinCambios, toca, type LecturaCadencia } from './cadencia.ts';

function igual(a: unknown, b: unknown, que: string): void {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${que}: tengo ${JSON.stringify(a)}, espero ${JSON.stringify(b)}`);
}

interface Casos {
  proximaLectura: { edad: number | 'NaN'; racha: number; min: number }[];
  rachaSinCambios: { lecturas: LecturaCadencia[]; n: number }[];
  proximaLecturaEn: { caso: number; publicada_en: string | null; lecturas: LecturaCadencia[]; resultado: string | null }[];
  toca: { ahora: string; casos: { proxima: string | null; toca: boolean }[] };
}
const casos = JSON.parse(await Deno.readTextFile(new URL('../../../../app/src/lib/cadencia-casos.json', import.meta.url))) as Casos;

Deno.test('proximaLectura: bandas por edad y retroceso ×2 hasta ×8 (tabla compartida)', () => {
  if (casos.proximaLectura.length !== 22) throw new Error('faltan casos');
  for (const c of casos.proximaLectura) igual(proximaLectura(Number(c.edad), c.racha), c.min, `edad ${c.edad}, racha ${c.racha}`);
});

Deno.test('rachaSinCambios: pares seguidos iguales desde la más reciente, tope 3; la retención no cuenta', () => {
  casos.rachaSinCambios.forEach((c, i) => igual(rachaSinCambios(c.lecturas), c.n, `caso ${i}`));
});

Deno.test('proximaLecturaEn: los 16 casos, con los hitos de 23 h y cierre de mes', () => {
  igual(casos.proximaLecturaEn.length, 16, 'casos');
  for (const c of casos.proximaLecturaEn) igual(proximaLecturaEn(c.publicada_en, c.lecturas), c.resultado, `caso ${c.caso}`);
});

Deno.test('toca: null toca; hasta 5 min de margen', () => {
  const ahora = new Date(casos.toca.ahora);
  for (const c of casos.toca.casos) igual(toca(c.proxima, ahora), c.toca, `proxima ${c.proxima}`);
});

Deno.test('proximaLectura: una racha enorme se queda en ×8 y una edad enorme en la última banda', () => {
  igual(proximaLectura(10, Infinity), 180 * 8, 'racha Infinity');
  igual(proximaLectura(10, 1e9), 180 * 8, 'racha 1e9');
  igual(proximaLectura(Infinity, 0), 1440, 'edad Infinity');
});
