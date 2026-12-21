// Panel de ajustes de un estilo (14-dic): lo que el dueño pedía cambiar a mano en el spec.json —tamaño de los subtítulos,
// cuántos gráficos y cuál destacar (más 3D), cuánto B-roll— con los mismos límites que el motor y que el estilo copiado
// (lib/replica.ts, graficos-reglas.ts, broll-reglas.ts). Funciones puras: leen y devuelven el spec, no tocan archivos.
import { TIPOS_GRAFICO, validarGraficosEstilo } from "./graficos-reglas";
import { validarBrollEstilo } from "./broll-reglas";
import { MODOS, modoDeSpec, type ModoEstilo } from "./replica";

export interface AjustesEstilo {
  tam_subtitulos: number;
  graficos: boolean;
  graficos_cada_s: number;
  tipos: string[];
  destacar: string | null;
  broll: boolean;
  broll_cada_s: number;
  /** Front fácil R4: «identico» (colores y letra del reel) o «marca» (los de Mi marca). */
  modo: ModoEstilo;
  /** D3 (20-dic): «Limpiar ruido de fondo» (afftdn en el motor reelkit). Apagado por defecto. */
  limpiar_audio: boolean;
  /** D4 (20-dic, spec.montaje): transiciones sin repetir la misma seguida (si no, la rueda fija de siempre). */
  variar_transiciones: boolean;
  /** D4: cuántos cortes llevan efecto de sonido (whoosh). */
  efectos_cortes: EfectosCortes;
  /** D4: cuánto antes de la voz entra cada subtítulo. */
  adelanto_ms: number;
  /** D6 (20-dic, spec.trazo): gráficos y gancho «a mano» (Caveat y trazos dibujados) o limpios. */
  trazo: Trazo;
}

/** D6: los mismos valores que motores/reelkit/kit/engine/estilo.py (TRAZOS). */
export const TRAZOS = ["limpio", "mano"] as const;
export type Trazo = (typeof TRAZOS)[number];
const trazoValido = (v: unknown): v is Trazo => (TRAZOS as readonly unknown[]).includes(v);

/** D4: los mismos valores que motores/reelkit/kit/engine/estilo.py (EFECTOS_CORTES, ADELANTOS_MS). */
export const EFECTOS_CORTES = ["todos", "algunos", "ninguno"] as const;
export type EfectosCortes = (typeof EFECTOS_CORTES)[number];
export const ADELANTOS_MS = [0, 40, 80, 120] as const;
const efectosValidos = (v: unknown): v is EfectosCortes => (EFECTOS_CORTES as readonly unknown[]).includes(v);
const adelantoValido = (v: unknown): v is number => (ADELANTOS_MS as readonly unknown[]).includes(v);

export const LIMITES = { tam_subtitulos: [40, 140], graficos_cada_s: [4, 15], broll_cada_s: [3, 20] } as const;
/** Al encender los gráficos en un estilo que no los tenía: todos los tipos menos los que piden un dato concreto. */
const TIPOS_POR_DEFECTO = ["objeto3d", "nota", "versus", "golpe", "icono"];

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function leerAjustes(spec: Obj): AjustesEstilo {
  const caption = objeto(spec.look) && objeto(spec.look.caption) ? spec.look.caption : {};
  const g = objeto(spec.graficos) ? spec.graficos : null;
  const b = objeto(spec.broll) ? spec.broll : null;
  const m = objeto(spec.montaje) ? spec.montaje : {};
  return {
    tam_subtitulos: numero(caption.size) ? caption.size : 86,
    graficos: !!g,
    graficos_cada_s: g && numero(g.cada_s) ? g.cada_s : 6,
    tipos: g && Array.isArray(g.tipos) ? (g.tipos as string[]) : TIPOS_POR_DEFECTO,
    destacar: g && typeof g.destacar === "string" ? g.destacar : null,
    broll: !!b,
    broll_cada_s: b && numero(b.cada_s) ? b.cada_s : 5,
    modo: modoDeSpec(spec),
    limpiar_audio: spec.limpiar_audio === true,
    variar_transiciones: m.variar === true,
    efectos_cortes: efectosValidos(m.efectos_cortes) ? m.efectos_cortes : "todos",
    adelanto_ms: adelantoValido(m.adelanto_ms) ? m.adelanto_ms : 40,
    trazo: trazoValido(spec.trazo) ? spec.trazo : "limpio",
  };
}

/** Lo que el panel manda al guardar (PUT /ajustes) y a la vista previa (D9): todo menos `tipos` (no se cambia ahí) y `modo`
 * (lo guarda EModoEstilo aparte). */
export function cuerpoDeAjustes(a: Omit<AjustesEstilo, "modo"> & { modo?: ModoEstilo }): Obj {
  const { tam_subtitulos, graficos, graficos_cada_s, destacar, broll, broll_cada_s, limpiar_audio, variar_transiciones, efectos_cortes, adelanto_ms, trazo } = a;
  return { tam_subtitulos, graficos, graficos_cada_s, destacar, broll, broll_cada_s, limpiar_audio, variar_transiciones, efectos_cortes, adelanto_ms, trazo };
}

export interface ErrorAjuste {
  campo: string;
  mensaje: string;
  mensaje_en: string;
}

const CAMPOS = new Set(["tam_subtitulos", "graficos", "graficos_cada_s", "destacar", "broll", "broll_cada_s", "modo", "limpiar_audio", "variar_transiciones", "efectos_cortes", "adelanto_ms", "trazo"]);

/** Aplica los ajustes pedidos (todos opcionales) a una copia del spec. */
export function aplicarAjustes(spec: Obj, pedido: Obj): { ok: true; spec: Obj } | { ok: false; errores: ErrorAjuste[] } {
  const e: ErrorAjuste[] = [];
  const mal = (campo: string, mensaje: string, mensaje_en: string) => e.push({ campo, mensaje, mensaje_en });
  for (const k of Object.keys(pedido)) if (!CAMPOS.has(k)) mal(k, `Sobra el campo «${k}».`, `The field "${k}" is not allowed.`);
  const rango = (k: keyof typeof LIMITES, entero: boolean) => {
    const v = pedido[k];
    if (v === undefined) return;
    const [lo, hi] = LIMITES[k];
    if (!numero(v) || v < lo || v > hi || (entero && !Number.isInteger(v))) mal(k, `Tiene que ser ${entero ? "un entero" : "un número"} de ${lo} a ${hi}.`, `It must be ${entero ? "a whole number" : "a number"} from ${lo} to ${hi}.`);
  };
  rango("tam_subtitulos", true);
  rango("graficos_cada_s", false);
  rango("broll_cada_s", false);
  if (pedido.modo !== undefined && !(MODOS as readonly unknown[]).includes(pedido.modo)) mal("modo", "Tiene que ser «identico» o «marca».", 'It must be "identico" or "marca".');
  if (pedido.efectos_cortes !== undefined && !efectosValidos(pedido.efectos_cortes)) mal("efectos_cortes", "Tiene que ser «todos», «algunos» o «ninguno».", 'It must be "todos", "algunos" or "ninguno".');
  if (pedido.adelanto_ms !== undefined && !adelantoValido(pedido.adelanto_ms)) mal("adelanto_ms", "Tiene que ser 0, 40, 80 o 120 ms.", "It must be 0, 40, 80 or 120 ms.");
  if (pedido.trazo !== undefined && !trazoValido(pedido.trazo)) mal("trazo", "Tiene que ser «limpio» o «mano».", 'It must be "limpio" or "mano".');
  for (const k of ["graficos", "broll", "limpiar_audio", "variar_transiciones"]) if (pedido[k] !== undefined && typeof pedido[k] !== "boolean") mal(k, "Tiene que ser sí o no.", "It must be yes or no.");

  const s: Obj = JSON.parse(JSON.stringify(spec));
  const actual = leerAjustes(s);
  const conGraficos = pedido.graficos === undefined ? actual.graficos : pedido.graficos === true;
  if (pedido.destacar !== undefined && pedido.destacar !== null && !(conGraficos && typeof pedido.destacar === "string" && actual.tipos.includes(pedido.destacar))) {
    mal("destacar", `Tiene que ser uno de los gráficos del estilo (${actual.tipos.join(", ")}) o nada.`, `It must be one of the style's graphics (${actual.tipos.join(", ")}) or none.`);
  }
  if (e.length) return { ok: false, errores: e };

  if (pedido.tam_subtitulos !== undefined) {
    const look = objeto(s.look) ? s.look : (s.look = {});
    const caption = objeto(look.caption) ? look.caption : (look.caption = {});
    caption.size = pedido.tam_subtitulos;
  }
  if (pedido.modo !== undefined) s.modo = pedido.modo;
  if (pedido.limpiar_audio === true) s.limpiar_audio = true;
  else if (pedido.limpiar_audio === false) delete s.limpiar_audio;
  if (pedido.trazo === "mano") s.trazo = "mano";
  else if (pedido.trazo === "limpio") delete s.trazo;
  if (pedido.variar_transiciones !== undefined || pedido.efectos_cortes !== undefined || pedido.adelanto_ms !== undefined) {
    const m: Obj = objeto(s.montaje) ? s.montaje : (s.montaje = {});
    if (pedido.variar_transiciones !== undefined) m.variar = pedido.variar_transiciones;
    if (pedido.efectos_cortes !== undefined) m.efectos_cortes = pedido.efectos_cortes;
    if (pedido.adelanto_ms !== undefined) m.adelanto_ms = pedido.adelanto_ms;
  }
  if (!conGraficos) delete s.graficos;
  else {
    const g: Obj = objeto(s.graficos) ? s.graficos : { cada_s: actual.graficos_cada_s, tipos: [...TIPOS_POR_DEFECTO] };
    if (pedido.graficos_cada_s !== undefined) g.cada_s = pedido.graficos_cada_s;
    if (pedido.destacar === null) delete g.destacar;
    else if (pedido.destacar !== undefined) g.destacar = pedido.destacar;
    s.graficos = g;
  }
  const conBroll = pedido.broll === undefined ? actual.broll : pedido.broll === true;
  if (!conBroll) delete s.broll;
  else {
    const b: Obj = objeto(s.broll) ? s.broll : { cada_s: actual.broll_cada_s, fuentes: ["stock", "bruto", "captura"] };
    if (pedido.broll_cada_s !== undefined) b.cada_s = pedido.broll_cada_s;
    s.broll = b;
  }
  // Doble comprobación con las reglas de siempre (las que usa el motor y el estilo copiado).
  const finales: string[] = [];
  if (s.graficos !== undefined) validarGraficosEstilo(s.graficos, finales);
  if (s.broll !== undefined) validarBrollEstilo(s.broll, finales);
  if (finales.length) return { ok: false, errores: finales.map((m) => ({ campo: "spec", mensaje: m, mensaje_en: "The style would not be valid with these settings." })) };
  return { ok: true, spec: s };
}

export { TIPOS_GRAFICO };
