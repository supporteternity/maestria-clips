// Diseño 2026-12-18 graficos-sin-claude §1: si Claude no da ningún gráfico, Maestria los saca por reglas de la
// transcripción. Puro y determinista (mismas palabras, mismos gráficos). Nunca objeto3d. Los textos se cortan por
// palabras a los límites de CAMPOS, así que todo pasa limpiarGraficosClip sin errores.
import { CAMPOS, type TipoGrafico } from "./graficos-reglas";

interface Palabra {
  texto: string;
  inicio: number;
  fin: number;
}
type Grafico = { tipo: TipoGrafico; t: number; dur: number } & Record<string, unknown>;

/** Palabras fuertes (sin tildes) y su emoji: dan golpe, icono o nota. */
const FUERTES: Record<string, string> = {
  gratis: "🎁", free: "🎁", nunca: "🚫", jamas: "🚫", never: "🚫", prohibido: "🚫",
  error: "❌", errores: "❌", mistake: "❌", mentira: "❌",
  secreto: "🤫", secret: "🤫", truco: "💡", idea: "💡", clave: "🔑",
  dinero: "💰", cuidado: "⚠️", ojo: "👀",
};
const LISTAS = [
  ["primero", "segundo", "tercero", "cuarto"],
  ["primera", "segunda", "tercera", "cuarta"],
  ["uno", "dos", "tres", "cuatro"],
  ["1", "2", "3", "4"],
];
const COPULAS = new Set(["es", "son", "era", "eran", "esta", "estan", "que"]);
const NO_O = new Set(["mas", "menos", "algo", "nada", "todo", "otro", "otra", "esto", "esta", "este", "aqui"]);
const RANGO: Record<string, number> = { dato: 0, versus: 0, lista: 0, golpe: 1, icono: 2, nota: 2 };
const DUR: Record<string, number> = { dato: 2.5, versus: 3, golpe: 1.6, icono: 2, nota: 3 };

/** La palabra sin signos en los bordes («¿Grabar» → «Grabar», «35%,» → «35%»). */
const limpia = (w: string) => w.replace(/^[^\p{L}\p{N}$€]+|[^\p{L}\p{N}%€$]+$/gu, "");
/** Para comparar: en minúsculas y sin tildes. */
const clave = (w: string) => limpia(w).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const finDeFrase = (w: string) => /[.?!…]["»)]*$/.test(w);
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Junta palabras limpias mientras quepan en `max` caracteres; empieza en mayúscula. */
function corto(ws: string[], max: number): string {
  let s = "";
  for (const w of ws.map(limpia).filter(Boolean)) {
    const n = s ? `${s} ${w}` : w;
    if (n.length > max) break;
    s = n;
  }
  return mayuscula(s);
}

/** Palabras que no pueden cerrar un lado del versus («el riesgo de mi» → «el riesgo»). */
const COLGADAS = new Set(["de", "del", "al", "a", "en", "con", "por", "para", "sin", "el", "la", "los", "las", "lo", "un", "una", "mi", "tu", "su", "mis", "tus", "sus", "y", "e", "o", "u", "ni", "que"]);

/** Un lado del versus: `corto` sin palabras colgadas al final. */
function lado(ws: string[], max: number): string {
  const s = corto(ws, max).split(" ");
  while (s.length && COLGADAS.has(clave(s[s.length - 1]))) s.pop();
  return mayuscula(s.join(" "));
}

/** Número dicho con su unidad: «35%», «3 mil euros», «$50», «4.500», «2 millones». Los años sueltos no cuentan. */
function leerNumero(ws: string[], i: number): { valor: number; sufijo?: string; usadas: number } | null {
  const m = /^(\$)?(\d{1,3}(?:\.\d{3})+|\d+(?:[.,]\d+)?)(%|€|\$)?$/.exec(limpia(ws[i]));
  if (!m) return null;
  let valor = Number(/^\d{1,3}(\.\d{3})+$/.test(m[2]) ? m[2].replace(/\./g, "") : m[2].replace(",", "."));
  let sufijo = m[1] ?? m[3];
  let usadas = 1;
  const sig = () => (i + usadas < ws.length && !finDeFrase(ws[i + usadas - 1]) ? clave(ws[i + usadas]) : "");
  if (sig() === "mil") (valor *= 1e3), usadas++;
  else if (sig() === "millones" || sig() === "millon") (valor *= 1e6), usadas++;
  const u = sig();
  if (!sufijo && /^(euros?)$/.test(u)) (sufijo = "€"), usadas++;
  else if (!sufijo && /^(dolares|dolar)$/.test(u)) (sufijo = "$"), usadas++;
  else if (!sufijo && u === "por" && clave(ws[i + usadas + 1] ?? "") === "ciento") (sufijo = "%"), (usadas += 2);
  if (!Number.isFinite(valor) || valor > 1e9) return null;
  if (!sufijo && usadas === 1 && Number.isInteger(valor) && valor >= 1900 && valor <= 2100) return null;
  return { valor, ...(sufijo ? { sufijo } : {}), usadas };
}

/**
 * Gráficos por reglas para un clip: `dato`, `versus`, `lista`, `golpe` (la palabra del cierre o una fuerte) e `icono`/`nota`.
 * Solo los `tipos` del estilo (nunca objeto3d), uno cada `cada_s` como mínimo, desde `desde`, ninguno en los 5 últimos
 * segundos y como mucho los mismos que se le piden a Claude.
 */
export function graficosPorReglas(palabras: Palabra[], tipos: readonly string[], cada_s: number, desde: number, duracion: number, palabraCierre?: string): Grafico[] {
  const ws = palabras.map((p) => p.texto);
  const ks = ws.map(clave);
  const n = ws.length;
  // Oración de cada palabra: cambia tras un punto, interrogación o exclamación.
  const frase: number[] = [];
  ws.forEach((w, i) => frase.push(i === 0 ? 0 : frase[i - 1] + (finDeFrase(ws[i - 1]) ? 1 : 0)));
  const hasta = (i: number, max: number) => {
    const out: string[] = [];
    for (let j = i; j < n && out.length < max && frase[j] === frase[i]; j++) out.push(ws[j]);
    return out;
  };
  const opciones = new Map<number, Grafico[]>();
  const poner = (i: number, g: { tipo: TipoGrafico; dur?: number } & Record<string, unknown>) => {
    if (!opciones.has(i)) opciones.set(i, []);
    opciones.get(i)!.push({ dur: DUR[g.tipo] ?? 3, ...g, t: palabras[i].inicio } as Grafico);
  };
  const usadas = new Set<number>();

  // lista: los marcadores en orden, con algo dicho entre ellos.
  for (let i = 0; i < n; i++) {
    for (const marcas of LISTAS) {
      const esMarca = (j: number, k: number) => ks[j] === marcas[k] && (marcas[0] !== "1" || /^\d[.):]$/.test(ws[j]));
      if (!esMarca(i, 0)) continue;
      const pos = [i];
      for (let k = 1; k < 4; k++) {
        const j = pos[k - 1] + 1 + ws.slice(pos[k - 1] + 1, pos[k - 1] + 31).findIndex((_, d) => esMarca(pos[k - 1] + 1 + d, k));
        if (j <= pos[k - 1]) break;
        pos.push(j);
      }
      if (pos.length < 2) continue;
      const trozos = pos.map((p, k) => (k + 1 < pos.length ? ws.slice(p + 1, Math.min(pos[k + 1], p + 6)) : []));
      // El último va hasta el fin de la oración, pero no más largo que los otros (Whisper a veces no pone el punto).
      trozos[trozos.length - 1] = hasta(pos[pos.length - 1] + 1, Math.max(...trozos.slice(0, -1).map((x) => x.length)));
      const items = trozos.map((x) => corto(x, 40));
      if (items.some((x) => !x)) continue;
      const titulo = i > 0 && /:$/.test(ws[i - 1]) ? corto(ws.slice(Math.max(0, i - 6), i).filter((_, d, a) => frase[i - a.length + d] === frase[i - 1]), CAMPOS.lista.titulo) : "";
      poner(i, { tipo: "lista", ...(titulo ? { titulo } : {}), items, dur: Math.min(5, 2 + 0.7 * items.length) });
      pos.forEach((p) => usadas.add(p));
    }
  }

  for (let i = 0; i < n; i++) {
    const k = ks[i];
    // versus: «no … sino …», «antes … ahora …», «X vs Y», «X o Y».
    if (k === "sino") {
      // El «no» que abre cláusula (inicio de oración o tras coma) y, si no hay, el último.
      const nos: number[] = [];
      for (let j = Math.max(0, i - 8); j < i; j++) if (ks[j] === "no" && frase[j] === frase[i]) nos.push(j);
      const abre = nos.filter((j) => j === 0 || frase[j - 1] !== frase[j] || /[,;:]$/.test(ws[j - 1]));
      const a = abre.length ? abre[abre.length - 1] : nos.length ? nos[nos.length - 1] : -1;
      if (a >= 0) {
        const entre = ws.slice(a + 1, i);
        while (entre.length && COPULAS.has(clave(entre[0]))) entre.shift();
        const despues = hasta(i + 1, 8);
        while (despues.length && COPULAS.has(clave(despues[0]))) despues.shift();
        // «no porque … sino porque …»: la palabra común del principio no aporta.
        while (entre.length > 1 && despues.length > 1 && clave(entre[0]) === clave(despues[0])) entre.shift(), despues.shift();
        const malo = lado(entre, CAMPOS.versus.malo), bueno = lado(despues.slice(0, 5), CAMPOS.versus.bueno);
        if (malo && bueno) poner(a, { tipo: "versus", malo, bueno });
      }
    }
    if (k === "antes" && !["de", "que"].includes(ks[i + 1] ?? "")) {
      const j = ks.slice(i + 1, i + 16).indexOf("ahora");
      if (j >= 0) {
        const ahora = i + 1 + j;
        const malo = lado(hasta(i + 1, 4).filter((_, d) => i + 1 + d < ahora), CAMPOS.versus.malo);
        const bueno = lado(hasta(ahora + 1, 4), CAMPOS.versus.bueno);
        if (malo && bueno) poner(i, { tipo: "versus", malo, bueno });
      }
    }
    if ((k === "vs" || k === "versus" || k === "o") && i > 0 && i + 1 < n && frase[i - 1] === frase[i] && frase[i + 1] === frase[i]) {
      const [x, y] = [ks[i - 1], ks[i + 1]];
      const vale = (w: string) => /^\p{L}+$/u.test(w) && (k !== "o" || (w.length >= 4 && !NO_O.has(w)));
      if (vale(x) && vale(y)) poner(i - 1, { tipo: "versus", malo: corto([ws[i - 1]], CAMPOS.versus.malo), bueno: corto([ws[i + 1]], CAMPOS.versus.bueno) });
    }
    // dato: un número con o sin unidad; la etiqueta, lo que viene después (o antes) en la misma oración.
    const num = usadas.has(i) ? null : leerNumero(ws, i);
    if (num) {
      const despues = finDeFrase(ws[i + num.usadas - 1]) ? [] : hasta(i + num.usadas, 5);
      const antes = ws.slice(Math.max(0, i - 5), i).filter((_, d, a) => frase[i - a.length + d] === frase[i]);
      const etiqueta = corto(despues.length ? despues : antes, CAMPOS.dato.etiqueta);
      if (etiqueta) poner(i, { tipo: "dato", valor: num.valor, ...(num.sufijo ? { sufijo: num.sufijo } : {}), etiqueta });
    }
    // golpe, icono y nota: la palabra del cierre o una palabra fuerte.
    const cierre = palabraCierre && k && k === clave(palabraCierre);
    if (cierre || FUERTES[k]) {
      const palabra = (cierre ? palabraCierre! : limpia(ws[i])).toUpperCase();
      if (palabra.length <= CAMPOS.golpe.palabra) poner(i, { tipo: "golpe", palabra });
      if (FUERTES[k]) {
        poner(i, { tipo: "icono", emoji: FUERTES[k], texto: corto([ws[i]], CAMPOS.icono.texto) });
        const oracion = ws.filter((_, j) => frase[j] === frase[i]);
        let texto = "";
        for (const w of oracion) if (`${texto} ${w}`.trim().length <= CAMPOS.nota.texto) texto = `${texto} ${w}`.trim();
        else break;
        if (texto) poner(i, { tipo: "nota", texto, resalta: limpia(ws[i]).slice(0, CAMPOS.nota.resalta) });
      }
    }
  }

  // Del principio al final: en cada hueco del ritmo (los que caben en los cada_s siguientes) gana uno de tipo distinto
  // al anterior, luego el de más contenido (dato, versus, lista > golpe > icono, nota) y luego el primero.
  const objetivo = Math.max(1, Math.floor((duracion - desde - 5) / cada_s));
  const todas = [...opciones.entries()]
    .sort(([a], [b]) => a - b)
    .flatMap(([i, gs]) => gs.map((g) => ({ ...g, t: +palabras[i].inicio.toFixed(2) })))
    .filter((g) => g.tipo !== "objeto3d" && tipos.includes(g.tipo) && g.t <= duracion - 5);
  const out: Grafico[] = [];
  while (out.length < objetivo) {
    const ultimo = out[out.length - 1];
    const libres = todas.filter((g) => g.t >= (ultimo ? ultimo.t + cada_s : desde));
    if (!libres.length) break;
    const puntos = (g: Grafico) => (g.tipo === ultimo?.tipo ? 10 : 0) + (RANGO[g.tipo] ?? 2);
    const g = libres.filter((x) => x.t < libres[0].t + cada_s).reduce((a, b) => (puntos(b) < puntos(a) ? b : a));
    out.push({ ...g, dur: +Math.min(g.dur, cada_s - 0.3).toFixed(2) });
  }
  return out;
}
