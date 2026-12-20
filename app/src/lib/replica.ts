// Diseño 2026-12-14 estilo-replica: vocabulario para replicar la edición de un Reel copiado (letra y subtítulo, aspecto
// del vídeo, ritmo, transiciones, gancho y efectos de sonido propios). Los mismos límites que el motor
// (motores/reelkit/kit/engine/estilo.py y spec.md, «Replicating a copied style»), para que Claude reintente con el
// motivo en vez de que el motor ignore el valor sin avisar.

import { validarGraficosEstilo } from "./graficos-reglas";
import { validarBrollEstilo } from "./broll-reglas";
/** Letras que HyperFrames trae de serie (no hace falta red ni archivos). */
export const FUENTES = ["Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "Poppins", "Roboto", "Open Sans", "Source Sans 3", "Playfair Display", "EB Garamond"] as const;
// T7d (18-dic): wipe, whip_pan, zoom_through, anim «barrido»/«golpe», hook.anim y presenter.camara son piezas de
// hyperframes-registry copiadas en motores/reelkit/kit/assets/hyperframes/ (el render no abre red).
export const TRANSICIONES = ["zoom_blur", "flash", "whip", "glitch", "shake", "wipe", "whip_pan", "zoom_through"] as const;
export const ANIM_SUBTITULO = ["pop", "rise", "type", "none", "barrido", "golpe"] as const;
export const CAMARAS = ["punch_in", "paneo"] as const;
export const AUDIO_REPLICA = ["sfx", "whoosh", "pop", "riser", "impact"] as const;

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

type Regla = { tipo: "num"; min: number; max: number; entero?: boolean } | { tipo: "uno"; de: readonly unknown[] } | { tipo: "bool" };
const num = (min: number, max: number, entero = false): Regla => ({ tipo: "num", min, max, entero });
const uno = (...de: unknown[]): Regla => ({ tipo: "uno", de });
const BOOL: Regla = { tipo: "bool" };

const CAPTION: Record<string, Regla> = {
  size: num(40, 140, true), weight: uno(700, 800, 900), upper: BOOL, color: uno("ink", "white"), hl: uno("box", "text"),
  stroke: num(0, 12, true), shadow: uno("none", "soft", "hard"), y: num(300, 1650, true), lines: uno(1, 2), anim: uno(...ANIM_SUBTITULO),
  activa: BOOL, // palabra activa por estilo (reelkit): encendida por defecto, false la apaga
};
const VIDEO: Record<string, Regla> = { contrast: num(0.8, 1.4), saturation: num(0, 1.6), brightness: num(0.8, 1.2), gradient: num(0, 1), vignette: num(0, 1), grain: num(0, 1) };
const AUTO: Record<string, Regla> = { every: num(1, 6, true), zoom: num(1, 1.35) };
const HOOK: Record<string, Regla> = { words: num(2, 8, true), dur: num(0.8, 4), style: uno("caption", "box", "plain"), y: num(250, 900, true), anim: uno("desenfoque") };
const CAMARA = uno(...CAMARAS);

function texto(r: Regla): string {
  if (r.tipo === "num") return `${r.entero ? "un entero" : "un número"} de ${r.min} a ${r.max}`;
  if (r.tipo === "bool") return "true o false";
  return `uno de: ${r.de.map((x) => JSON.stringify(x)).join(", ")}`;
}

function cumple(v: unknown, r: Regla): boolean {
  if (r.tipo === "bool") return typeof v === "boolean";
  if (r.tipo === "uno") return r.de.includes(v);
  return numero(v) && v >= r.min && v <= r.max && (!r.entero || Number.isInteger(v));
}

function grupo(v: unknown, nombre: string, reglas: Record<string, Regla>, e: string[]): void {
  if (!objeto(v)) {
    e.push(`«${nombre}» tiene que ser un objeto.`);
    return;
  }
  for (const [k, x] of Object.entries(v)) {
    const r = reglas[k];
    if (!r) e.push(`«${nombre}.${k}» no existe (se admiten: ${Object.keys(reglas).join(", ")}).`);
    else if (!cumple(x, r)) e.push(`«${nombre}.${k}» tiene que ser ${texto(r)}.`);
  }
}

/** Añade a `e` los errores de las claves de réplica que traiga el spec (todas opcionales). */
export function validarReplica(spec: Obj, e: string[]): void {
  if (spec.look !== undefined) {
    if (!objeto(spec.look)) e.push("«look» tiene que ser un objeto.");
    else {
      const l = spec.look;
      for (const k of Object.keys(l)) if (!["font", "caption", "video", "progress"].includes(k)) e.push(`«look.${k}» no existe (se admiten: font, caption, video, progress).`);
      if (l.progress !== undefined && typeof l.progress !== "boolean") e.push("«look.progress» tiene que ser true o false.");
      if (l.font !== undefined && !(FUENTES as readonly unknown[]).includes(l.font)) e.push(`«look.font» tiene que ser una de: ${FUENTES.join(", ")}. Si el Reel usa otra, pon la más parecida y apúntalo en aproximado.`);
      if (l.caption !== undefined) grupo(l.caption, "look.caption", CAPTION, e);
      if (l.video !== undefined) grupo(l.video, "look.video", VIDEO, e);
    }
  }
  if (objeto(spec.presenter) && spec.presenter.auto !== undefined) grupo(spec.presenter.auto, "presenter.auto", AUTO, e);
  if (objeto(spec.presenter) && spec.presenter.camara !== undefined && !cumple(spec.presenter.camara, CAMARA)) e.push(`«presenter.camara» tiene que ser ${texto(CAMARA)}.`);
  if (spec.transitions !== undefined) {
    const t = spec.transitions;
    if (!objeto(t)) e.push("«transitions» tiene que ser un objeto.");
    else {
      for (const k of Object.keys(t)) if (!["kinds", "intro", "every"].includes(k)) e.push(`«transitions.${k}» no existe (se admiten: kinds, intro, every).`);
      const kinds = t.kinds;
      if (!(Array.isArray(kinds) && kinds.length >= 1 && kinds.length <= 4 && kinds.every((k) => (TRANSICIONES as readonly unknown[]).includes(k)))) e.push(`«transitions.kinds» tiene que ser una lista de 1 a 4 de: ${TRANSICIONES.join(", ")}.`);
      if (t.intro !== undefined && t.intro !== null && !(TRANSICIONES as readonly unknown[]).includes(t.intro)) e.push(`«transitions.intro» tiene que ser null o una de: ${TRANSICIONES.join(", ")}.`);
      if (t.every !== undefined && !cumple(t.every, num(1, 6, true))) e.push("«transitions.every» tiene que ser un entero de 1 a 6.");
    }
  }
  if (spec.hook !== undefined) grupo(spec.hook, "hook", HOOK, e);
}

/** Las claves de audio que admite un estilo copiado, con su comprobación. */
export function validarAudioReplica(a: Obj, e: string[]): void {
  if (a.sfx !== undefined && a.sfx !== "propios") e.push('«audio.sfx» solo puede ser "propios" (nuestros efectos de sonido).');
  for (const k of ["whoosh", "pop", "riser", "impact"]) if (a[k] !== undefined && typeof a[k] !== "boolean") e.push(`«audio.${k}» tiene que ser true o false.`);
}

/** Las claves de réplica: un error que empieza por una de ellas se puede arreglar quitando esa clave. */
const PREFIJOS_REPLICA = ["look", "transitions", "hook", "graficos", "broll", "presenter.auto", "presenter.camara", ...AUDIO_REPLICA.map((k) => `audio.${k}`)];

export function esErrorDeReplica(error: string): boolean {
  const m = /^«([^»]+)»/.exec(error);
  return !!m && PREFIJOS_REPLICA.some((p) => m[1] === p || m[1].startsWith(`${p}.`));
}

function sanearGrupo(v: unknown, nombre: string, reglas: Record<string, Regla>, quitado: string[]): Obj | undefined {
  if (!objeto(v)) {
    quitado.push(nombre);
    return undefined;
  }
  const r: Obj = {};
  for (const [k, x] of Object.entries(v)) {
    if (reglas[k] && cumple(x, reglas[k])) r[k] = x;
    else quitado.push(`${nombre}.${k}`);
  }
  return r;
}

/** Diseño 2026-12-14 estilo-replica: si tras el reintento solo fallan claves de réplica (opcionales), se quitan las que
 * no valen y el motor usa su valor por defecto, en vez de perder el estilo y el crédito gastado. No cambia el original. */
export function sanearReplica(entrada: Obj): { spec: Obj; quitado: string[] } {
  const spec: Obj = JSON.parse(JSON.stringify(entrada));
  const quitado: string[] = [];
  if (spec.look !== undefined) {
    if (!objeto(spec.look)) {
      quitado.push("look");
      delete spec.look;
    } else {
      const l = spec.look;
      for (const k of Object.keys(l)) if (!["font", "caption", "video", "progress"].includes(k) || (k === "progress" && typeof l[k] !== "boolean")) {
        quitado.push(`look.${k}`);
        delete l[k];
      }
      if (l.font !== undefined && !(FUENTES as readonly unknown[]).includes(l.font)) {
        quitado.push("look.font");
        delete l.font;
      }
      for (const [k, reglas] of [["caption", CAPTION], ["video", VIDEO]] as const) {
        if (l[k] === undefined) continue;
        const g = sanearGrupo(l[k], `look.${k}`, reglas, quitado);
        if (g) l[k] = g;
        else delete l[k];
      }
    }
  }
  if (objeto(spec.presenter) && spec.presenter.auto !== undefined) {
    const g = sanearGrupo(spec.presenter.auto, "presenter.auto", AUTO, quitado);
    if (g && Object.keys(g).length) spec.presenter.auto = g;
    else delete spec.presenter.auto;
  }
  if (objeto(spec.presenter) && spec.presenter.camara !== undefined && !cumple(spec.presenter.camara, CAMARA)) {
    quitado.push("presenter.camara");
    delete spec.presenter.camara;
  }
  if (spec.transitions !== undefined) {
    const t = spec.transitions;
    const kinds = objeto(t) && Array.isArray(t.kinds) ? [...new Set(t.kinds.filter((k) => (TRANSICIONES as readonly unknown[]).includes(k)))].slice(0, 4) : [];
    if (!objeto(t) || !kinds.length) {
      quitado.push("transitions");
      delete spec.transitions;
    } else {
      const limpio: Obj = { kinds };
      if (kinds.length !== (t.kinds as unknown[]).length) quitado.push("transitions.kinds");
      if (t.intro === null || (TRANSICIONES as readonly unknown[]).includes(t.intro)) limpio.intro = t.intro;
      else if (t.intro !== undefined) quitado.push("transitions.intro");
      if (t.every !== undefined) {
        if (cumple(t.every, num(1, 6, true))) limpio.every = t.every;
        else quitado.push("transitions.every");
      }
      for (const k of Object.keys(t)) if (!["kinds", "intro", "every"].includes(k)) quitado.push(`transitions.${k}`);
      spec.transitions = limpio;
    }
  }
  if (spec.hook !== undefined) {
    // Un gancho con algo que no vale se quita entero: «words: 0, style: "none"» quiere decir «sin gancho», y un gancho
    // a medias con valores por defecto sería inventar (prueba real 14-dic).
    const antes = quitado.length;
    sanearGrupo(spec.hook, "hook", HOOK, quitado);
    if (quitado.length > antes) {
      quitado.splice(antes, quitado.length - antes, "hook");
      delete spec.hook;
    }
  }
  if (spec.graficos !== undefined) {
    const e: string[] = [];
    validarGraficosEstilo(spec.graficos, e);
    if (e.length) {
      quitado.push("graficos");
      delete spec.graficos;
    }
  }
  if (spec.broll !== undefined) {
    const e: string[] = [];
    validarBrollEstilo(spec.broll, e);
    if (e.length) {
      quitado.push("broll");
      delete spec.broll;
    }
  }
  if (objeto(spec.audio)) {
    const a = spec.audio;
    if (a.sfx !== undefined && a.sfx !== "propios") {
      quitado.push("audio.sfx");
      delete a.sfx;
    }
    for (const k of ["whoosh", "pop", "riser", "impact"]) if (a[k] !== undefined && typeof a[k] !== "boolean") {
      quitado.push(`audio.${k}`);
      delete a[k];
    }
  }
  return { spec, quitado };
}

/** Ejemplo que va en el prompt: los nombres y valores exactos (Claude se inventaba claves sin él, prueba real 14-dic). */
export const EJEMPLO_REPLICA = {
  look: {
    progress: false,
    font: "Montserrat",
    caption: { size: 80, weight: 900, upper: true, color: "white", hl: "text", stroke: 6, shadow: "hard", y: 1000, lines: 1, anim: "pop" },
    video: { contrast: 1.1, saturation: 1.1, brightness: 1, gradient: 0.5, vignette: 0.2, grain: 0 },
  },
  presenter: { auto: { every: 2, zoom: 1.15 } },
  transitions: { kinds: ["whip", "flash"], intro: "zoom_blur", every: 2 },
  hook: { words: 5, dur: 2, style: "caption", y: 300 },
  audio: { sfx_gain: 0.7, sfx: "propios", whoosh: true, pop: true, impact: true, riser: false },
  graficos: { cada_s: 6, tipos: ["icono", "nota", "versus"] },
  broll: { cada_s: 5, fuentes: ["stock", "bruto", "captura"] },
} as const;
