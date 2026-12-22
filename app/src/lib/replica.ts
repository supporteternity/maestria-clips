// Diseño 2026-12-14 estilo-replica: vocabulario para replicar la edición de un Reel copiado (letra y subtítulo, aspecto
// del vídeo, ritmo, transiciones, gancho y efectos de sonido propios). Los mismos límites que el motor
// (motores/reelkit/kit/engine/estilo.py y spec.md, «Replicating a copied style»), para que Claude reintente con el
// motivo en vez de que el motor ignore el valor sin avisar.

import { validarGraficosEstilo } from "./graficos-reglas";
import { validarBrollEstilo } from "./broll-reglas";
/** Letras OFL guardadas en el repo (motores/comun/letras, letras.json): el render no abre red. Mismo orden que
 * estilo.FUENTES y letras.json (test_letras); las de R5 (Fase 7, 20-dic) van detrás de las 13 de antes. */
export const FUENTES = ["Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "Poppins", "Roboto", "Open Sans", "Source Sans 3", "Playfair Display", "EB Garamond", "Bebas Neue", "Anton", "Archivo", "Barlow", "Barlow Condensed", "Kanit", "Bangers", "Titan One", "Rubik", "Space Grotesk", "DM Sans", "Manrope", "Sora", "Work Sans", "Raleway", "Fjalla One", "Teko", "Jost", "Plus Jakarta Sans", "Figtree", "TikTok Sans", "Bricolage Grotesque", "Lexend"] as const;
/** R5: letra de pago (o de sistema) que sale en reels → la libre de FUENTES más parecida. Claves en minúsculas. Espejo de
 * estilo.PARECIDAS (test_estilo_replica lo comprueba). La usa el análisis (estilo-enlace) para elegir y avisar. */
export const LETRAS_PARECIDAS: Readonly<Record<string, (typeof FUENTES)[number]>> = {
  "proxima nova": "Montserrat", gotham: "Montserrat", mont: "Montserrat", "helvetica": "Inter", "helvetica neue": "Inter",
  "neue haas grotesk": "Inter", arial: "Inter", "sf pro": "Inter", "sf pro display": "Inter", "san francisco": "Inter", graphik: "Inter",
  coolvetica: "Inter", "instagram sans": "Figtree", avenir: "Figtree", "avenir next": "Figtree", gilroy: "Plus Jakarta Sans",
  circular: "DM Sans", "product sans": "DM Sans", "google sans": "DM Sans", futura: "Jost", impact: "Anton", "the bold font": "Anton",
  druk: "Anton", "druk wide": "Archivo Black", "akira expanded": "Archivo Black", "arial black": "Archivo Black", bebas: "Bebas Neue",
  "komika axis": "Bangers", komika: "Bangers", "luckiest guy": "Bangers", "cooper black": "Titan One", "franklin gothic": "Archivo",
  din: "Barlow", "din condensed": "Barlow Condensed", "trade gothic": "Fjalla One", knockout: "Oswald", eurostile: "Teko",
  lato: "Source Sans 3", garamond: "EB Garamond", "times new roman": "EB Garamond", georgia: "Playfair Display",
};
/** R5: la letra de la lista tal cual (sin mirar mayúsculas), o la libre más parecida, o null si no se conoce. */
export function letraParecida(nombre: string): (typeof FUENTES)[number] | null {
  const n = nombre.trim().toLowerCase();
  return FUENTES.find((f) => f.toLowerCase() === n) ?? LETRAS_PARECIDAS[n] ?? null;
}
// T7d (18-dic) y R6 (20-dic): wipe, whip_pan, zoom_through, zoom_punch, flash_blanco, desenfoque_mov, las anim de
// subtítulo de barrido en adelante, hook.anim y presenter.camara son piezas de hyperframes-registry copiadas en
// motores/reelkit/kit/assets/hyperframes/ (estilo.PIEZAS dice cuál; el render no abre red).
export const TRANSICIONES = ["zoom_blur", "flash", "whip", "glitch", "shake", "wipe", "whip_pan", "zoom_through", "zoom_punch", "flash_blanco", "desenfoque_mov"] as const;
export const ANIM_SUBTITULO = ["pop", "rise", "type", "none", "barrido", "golpe", "pildora", "resalte", "maquina", "crece", "rebote", "enfoque"] as const;
export const CAMARAS = ["punch_in", "paneo", "inclinacion"] as const;
/** hook.anim: blur-out-up y (A4, 21-dic) yt-prism-title. Espejo de estilo.ANIM_GANCHO. */
export const ANIM_GANCHO = ["desenfoque", "prisma"] as const;
/** cta.style: caja, texto y (A4) el texto con la entrada de logo-sting. */
export const ESTILOS_CIERRE = ["box", "texto", "sting"] as const;
export const AUDIO_REPLICA = ["sfx", "whoosh", "pop", "riser", "impact", "sfx_eventos", "musica", "musica_desde", "voz"] as const;
/** D8: desde dónde suena la pista (por defecto «fuerte»: la ventana de 4 compases más fuerte; «inicio»: desde 0). */
export const MUSICA_DESDE = ["fuerte", "inicio"] as const;
/** Contrato de la Fase 7 (docs/superpowers/specs/2026-12-20-replica-fiel-design.md): lo escriben el análisis (ritmo,
 * audio.musica) y los sonidos (audio.sfx_eventos). Espejo en estilo.ritmo / sfx_eventos / musica. */
export const TIPOS_SFX = ["whoosh", "pop", "impact", "riser", "click"] as const;
export const MOMENTOS_SFX = ["corte", "palabra_resaltada", "gancho", "cierre", "zoom"] as const;
export const ENERGIAS = ["baja", "media", "alta"] as const;
export const TIPOS_CORTE = ["duro", "zoom", "barrido", "fundido"] as const;
/** Front fácil R4 (decisión del dueño 20-dic): «Idéntico al reel» deja los colores y la letra del estilo; «Con mi marca»
 * pone los de Mi marca (lib/branding.ts). Logo y cierre de la marca van en los dos. */
export const MODOS = ["identico", "marca"] as const;
export type ModoEstilo = (typeof MODOS)[number];
/** El modo del spec. Sin él (estilos de antes del interruptor), «marca»: así su resultado no cambia. */
export const modoDeSpec = (spec: Obj): ModoEstilo => ((MODOS as readonly unknown[]).includes(spec.modo) ? (spec.modo as ModoEstilo) : "marca");

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

type Regla = { tipo: "num"; min: number; max: number; entero?: boolean; o?: readonly unknown[] } | { tipo: "uno"; de: readonly unknown[] } | { tipo: "bool" } | { tipo: "hex"; o: readonly unknown[] };
const HEX = /^#[0-9A-Fa-f]{6}$/;
/** R4: un color #RRGGBB (solo hex de 6: va tal cual al CSS del render) o uno de `o`. */
const hex = (...o: unknown[]): Regla => ({ tipo: "hex", o });
const num = (min: number, max: number, entero = false): Regla => ({ tipo: "num", min, max, entero });
const uno = (...de: unknown[]): Regla => ({ tipo: "uno", de });
const BOOL: Regla = { tipo: "bool" };

const CAPTION: Record<string, Regla> = {
  size: num(40, 140, true), weight: uno(700, 800, 900), upper: BOOL, color: hex("ink", "white"), resaltado_color: hex(), resaltado_frecuencia: num(0, 1), hl: uno("box", "text"),
  stroke: num(0, 12, true), shadow: uno("none", "soft", "hard"), y: num(300, 1650, true), lines: uno(1, 2), anim: uno(...ANIM_SUBTITULO),
  activa: BOOL, // palabra activa por estilo (reelkit): encendida por defecto, false la apaga
};
const VIDEO: Record<string, Regla> = { contrast: num(0.8, 1.4), saturation: num(0, 1.6), brightness: num(0.8, 1.2), gradient: num(0, 1), vignette: num(0, 1), grain: num(0, 1) };
const AUTO: Record<string, Regla> = { every: num(1, 6, true), zoom: num(1, 1.35) };
const HOOK: Record<string, Regla> = { words: num(2, 8, true), dur: num(0.8, 4), style: uno("caption", "box", "plain"), y: num(250, 900, true), anim: uno(...ANIM_GANCHO) };
const CAMARA = uno(...CAMARAS);
const RITMO: Record<string, Regla> = { plano_medio_s: num(0.2, 30), zoom_cada_s: num(0.5, 60), cortes_al_ritmo: BOOL };
// fase_s y claridad (0–1) las mide el análisis con el pulso (motores/analisis_reel); opcionales.
const MUSICA: Record<string, Regla> = { bpm: num(40, 240), energia: uno(...ENERGIAS), claridad: num(0, 1), fase_s: num(0, 10) };
const EVENTO: Record<string, Regla> = { tipo: uno(...TIPOS_SFX), en: uno(...MOMENTOS_SFX), frecuencia: num(0, 1), ganancia_db: num(-40, 6) };
const MAX_EVENTOS = 20;

/** Réplica idéntica (diseño 2026-12-22): rótulo fijo (P1), marco con franjas (P3) y formato «texto y música» (P5).
 * Espejo de estilo.leer_replica_identica (motor): mismas listas y rangos. */
export const TEXTOS_ROTULO = ["gancho", "primera_frase"] as const;
export const FORMATOS = ["texto_musica"] as const;
export const VOCES = ["silenciar", "mantener"] as const;
const ROTULO: Record<string, Regla> = {
  texto: uno(...TEXTOS_ROTULO), desde_s: num(0, 30), hasta: { tipo: "num", min: 0.5, max: 60, o: ["final", "cierre"] }, y: num(120, 1650, true),
  size: num(36, 120, true), lineas: num(1, 4, true), color: hex(), fondo: uno("ninguno", "caja", "franja"), sombra: uno("ninguna", "suave", "dura"),
  upper: BOOL, italic: BOOL, salida_s: num(0, 2),
};
const MARCO: Record<string, Regla> = { tipo: uno("franjas"), alto: num(0.4, 0.9), color: hex() };
const TEXTO_EVENTO = `una lista de hasta ${MAX_EVENTOS} { tipo: ${TIPOS_SFX.join("|")}, en: ${MOMENTOS_SFX.join("|")}, frecuencia de 0 a 1, ganancia_db de -40 a 6 (opcional) }`;
/** Un evento de sonido válido: solo esas claves, tipo, en y frecuencia obligatorias. */
const eventoValido = (v: unknown): boolean =>
  objeto(v) && ["tipo", "en", "frecuencia"].every((k) => k in v) && Object.entries(v).every(([k, x]) => !!EVENTO[k] && cumple(x, EVENTO[k]));
/** tipos_corte: reparto { duro, zoom, barrido, fundido } con valores de 0 a 1 (al menos uno). */
const tiposCorteValidos = (v: unknown): boolean =>
  objeto(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => (TIPOS_CORTE as readonly string[]).includes(k) && cumple(x, num(0, 1)));

function texto(r: Regla): string {
  if (r.tipo === "num") return `${r.o?.length ? `uno de: ${r.o.map((x) => JSON.stringify(x)).join(", ")} o ` : ""}${r.entero ? "un entero" : "un número"} de ${r.min} a ${r.max}`;
  if (r.tipo === "bool") return "true o false";
  if (r.tipo === "hex") return `${r.o.length ? `uno de: ${r.o.map((x) => JSON.stringify(x)).join(", ")} o ` : ""}un color #RRGGBB`;
  return `uno de: ${r.de.map((x) => JSON.stringify(x)).join(", ")}`;
}

function cumple(v: unknown, r: Regla): boolean {
  if (r.tipo === "bool") return typeof v === "boolean";
  if (r.tipo === "uno") return r.de.includes(v);
  if (r.tipo === "hex") return r.o.includes(v) || (typeof v === "string" && HEX.test(v));
  if (r.o?.includes(v)) return true;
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
  if (spec.modo !== undefined && !(MODOS as readonly unknown[]).includes(spec.modo)) e.push(`«modo» tiene que ser ${MODOS.join(" o ")}.`);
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
  if (spec.ritmo !== undefined) {
    if (!objeto(spec.ritmo)) e.push("«ritmo» tiene que ser un objeto.");
    else {
      const { tipos_corte, ...resto } = spec.ritmo;
      grupo(resto, "ritmo", { ...RITMO, tipos_corte: BOOL }, e);
      if (tipos_corte !== undefined && !tiposCorteValidos(tipos_corte)) e.push(`«ritmo.tipos_corte» tiene que ser un objeto con alguna de ${TIPOS_CORTE.join(", ")} y valores de 0 a 1.`);
    }
  }
  if (objeto(spec.audio)) validarAudioReplica(spec.audio, e, false);
  if (spec.rotulo !== undefined) grupo(spec.rotulo, "rotulo", ROTULO, e);
  if (spec.marco !== undefined) {
    grupo(spec.marco, "marco", MARCO, e);
    if (objeto(spec.marco) && spec.marco.tipo === undefined) e.push('«marco.tipo» hace falta ("franjas").');
  }
  if (spec.formato !== undefined && !(FORMATOS as readonly unknown[]).includes(spec.formato)) e.push('«formato» tiene que ser "texto_musica" (o no ponerlo).');
}

/** Las claves de audio que admite un estilo copiado, con su comprobación. */
export function validarAudioReplica(a: Obj, e: string[], basicas = true): void {
  if (basicas) {
    if (a.sfx !== undefined && a.sfx !== "propios") e.push('«audio.sfx» solo puede ser "propios" (nuestros efectos de sonido).');
    for (const k of ["whoosh", "pop", "riser", "impact"]) if (a[k] !== undefined && typeof a[k] !== "boolean") e.push(`«audio.${k}» tiene que ser true o false.`);
    return;
  }
  // Las del contrato de la Fase 7 (validarReplica las mira; validarSpecCopiado ya llama aquí con basicas).
  if (a.sfx_eventos !== undefined && !(Array.isArray(a.sfx_eventos) && a.sfx_eventos.length <= MAX_EVENTOS && a.sfx_eventos.every(eventoValido))) e.push(`«audio.sfx_eventos» tiene que ser ${TEXTO_EVENTO}.`);
  if (a.musica_desde !== undefined && !(MUSICA_DESDE as readonly unknown[]).includes(a.musica_desde)) e.push('«audio.musica_desde» tiene que ser "fuerte" o "inicio".');
  if (a.voz !== undefined && !(VOCES as readonly unknown[]).includes(a.voz)) e.push('«audio.voz» tiene que ser "silenciar" o "mantener".');
  if (a.musica !== undefined) {
    grupo(a.musica, "audio.musica", MUSICA, e);
    if (objeto(a.musica)) for (const k of ["bpm", "energia"]) if (a.musica[k] === undefined) e.push(`«audio.musica.${k}» hace falta.`);
  }
}

/** Las claves de réplica: un error que empieza por una de ellas se puede arreglar quitando esa clave. */
const PREFIJOS_REPLICA = ["look", "transitions", "hook", "graficos", "broll", "ritmo", "rotulo", "marco", "formato", "presenter.auto", "presenter.camara", ...AUDIO_REPLICA.map((k) => `audio.${k}`)];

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
  if (spec.ritmo !== undefined) {
    if (!objeto(spec.ritmo)) {
      quitado.push("ritmo");
      delete spec.ritmo;
    } else {
      const { tipos_corte, ...resto } = spec.ritmo;
      const g = sanearGrupo(resto, "ritmo", RITMO, quitado) ?? {};
      if (tipos_corte !== undefined) {
        if (tiposCorteValidos(tipos_corte)) g.tipos_corte = tipos_corte;
        else quitado.push("ritmo.tipos_corte");
      }
      if (Object.keys(g).length) spec.ritmo = g;
      else delete spec.ritmo;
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
    if (a.sfx_eventos !== undefined) {
      const buenos = Array.isArray(a.sfx_eventos) ? a.sfx_eventos.filter(eventoValido).slice(0, MAX_EVENTOS) : [];
      if (!Array.isArray(a.sfx_eventos) || buenos.length !== a.sfx_eventos.length) quitado.push("audio.sfx_eventos");
      if (buenos.length) a.sfx_eventos = buenos;
      else delete a.sfx_eventos;
    }
    if (a.musica !== undefined) {
      const e: string[] = [];
      validarAudioReplica({ musica: a.musica }, e, false);
      if (e.length) {
        quitado.push("audio.musica"); // bpm y energía van juntos: a medias no sirven para elegir la pista
        delete a.musica;
      }
    }
    if (a.musica_desde !== undefined && !(MUSICA_DESDE as readonly unknown[]).includes(a.musica_desde)) {
      quitado.push("audio.musica_desde");
      delete a.musica_desde;
    }
    if (a.voz !== undefined && !(VOCES as readonly unknown[]).includes(a.voz)) {
      quitado.push("audio.voz");
      delete a.voz;
    }
  }
  if (spec.rotulo !== undefined) {
    const g = sanearGrupo(spec.rotulo, "rotulo", ROTULO, quitado);
    if (g) spec.rotulo = g;
    else delete spec.rotulo;
  }
  if (spec.marco !== undefined) {
    // Sin tipo «franjas» no hay marco que dibujar: se va entero.
    const g = objeto(spec.marco) && spec.marco.tipo === "franjas" ? sanearGrupo(spec.marco, "marco", MARCO, quitado) : undefined;
    if (g) spec.marco = g;
    else {
      quitado.push("marco");
      delete spec.marco;
    }
  }
  if (spec.formato !== undefined && !(FORMATOS as readonly unknown[]).includes(spec.formato)) {
    quitado.push("formato");
    delete spec.formato;
  }
  return { spec, quitado };
}

/** Ejemplo que va en el prompt: los nombres y valores exactos (Claude se inventaba claves sin él, prueba real 14-dic). */
export const EJEMPLO_REPLICA = {
  look: {
    progress: false,
    font: "Montserrat",
    caption: { size: 80, weight: 900, upper: true, color: "#FFFFFF", resaltado_color: "#FFD400", hl: "text", stroke: 6, shadow: "hard", y: 1000, lines: 1, anim: "pop" },
    video: { contrast: 1.1, saturation: 1.1, brightness: 1, gradient: 0.5, vignette: 0.2, grain: 0 },
  },
  presenter: { auto: { every: 2, zoom: 1.15 } },
  transitions: { kinds: ["whip", "flash"], intro: "zoom_blur", every: 2 },
  hook: { words: 5, dur: 2, style: "caption", y: 300 },
  audio: { sfx_gain: 0.7, sfx: "propios", whoosh: true, pop: true, impact: true, riser: false, voz: "silenciar" },
  graficos: { cada_s: 6, tipos: ["icono", "nota", "versus"] },
  broll: { cada_s: 5, fuentes: ["stock", "bruto", "captura"] },
  rotulo: { texto: "gancho", desde_s: 0, hasta: "final", y: 300, size: 64, lineas: 2, color: "#FFFFFF", fondo: "ninguno", sombra: "suave", upper: false, italic: false, salida_s: 0 },
  marco: { tipo: "franjas", alto: 0.5625, color: "#000000" },
  formato: "texto_musica",
} as const;

// ── B2 · CLIP-17 (21-dic): estilo desde un vídeo mío, sin créditos ──

/** `datos` del motor estilo_local (contracts/motores.md, «Motor estilo_local»). */
export interface FichaLocal {
  duracion_s: number;
  fps: number;
  cortes: { t: number; tipo: string; dur_s: number; flash: boolean }[];
  zooms: { t: number; escala: number }[];
  flashes: number[];
  ritmo: { plano_medio_s: number; zoom_cada_s?: number; cortes_al_ritmo: boolean; tipos_corte?: Record<string, number> };
  color: { brillo: number; saturacion: number; contraste: number; calidez: number };
  encuadre: { ancho: number; alto: number; vertical: boolean };
}

/** Tipo de corte medido → la transición de reelkit más parecida (orden de preferencia con el mismo reparto). Los
 * fundidos no tienen pieza propia: el desenfoque en movimiento es lo más cercano. */
const TRANSICION_DE_CORTE: Record<string, (typeof TRANSICIONES)[number]> = { barrido: "whip_pan", zoom: "zoom_through", fundido: "desenfoque_mov" };
/** Valores de un vídeo «normal» (ni graduado ni apagado): a esa altura look.video queda en 1. */
const COLOR_NEUTRO = { saturacion: 0.35, contraste: 0.22, brillo: 0.45 };
const acotar = (x: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, x)) * 100) / 100;

/**
 * La ficha medida de un vídeo propio → spec de reelkit sobre el estilo de serie (sin Claude): ritmo tal cual, transiciones
 * por el reparto de tipos de corte y color en look.video (rangos suaves dentro de los del editor). `aproximado`: lo que
 * se suple o no se puede copiar. Idea de clipmint `style_match.py` (medidas → ajustes que ya existen); código propio.
 */
export function fichaAEstilo(serie: Obj, f: FichaLocal): { spec: Obj; aproximado: string[] } {
  const spec: Obj = JSON.parse(JSON.stringify(serie));
  const aproximado: string[] = [];
  spec.ritmo = { ...f.ritmo };
  const tipos = f.ritmo.tipos_corte ?? {};
  const kinds = Object.keys(TRANSICION_DE_CORTE)
    .filter((k) => (tipos[k] ?? 0) >= 0.05)
    .sort((a, b) => (tipos[b] ?? 0) - (tipos[a] ?? 0))
    .map((k) => TRANSICION_DE_CORTE[k]);
  if (kinds.length) {
    const secos = tipos.duro ?? 0;
    spec.transitions = { kinds, intro: null, every: Math.min(6, Math.max(1, Math.round(1 / Math.max(1e-6, 1 - secos)))) };
    if (kinds.length > 1) spec.montaje = { ...(objeto(spec.montaje) ? spec.montaje : {}), variar: true };
    if (tipos.fundido) aproximado.push("Fundidos: se hacen con un desenfoque en movimiento (el editor no tiene fundido)");
  }
  const c = f.color;
  const look = objeto(spec.look) ? spec.look : (spec.look = {});
  look.video = {
    ...(objeto(look.video) ? look.video : {}),
    contrast: acotar(c.contraste / COLOR_NEUTRO.contraste, 0.85, 1.25),
    saturation: acotar(c.saturacion / COLOR_NEUTRO.saturacion, 0.7, 1.3),
    brightness: acotar(c.brillo / COLOR_NEUTRO.brillo, 0.9, 1.1),
  };
  if (Math.abs(c.calidez) > 0.05) aproximado.push(`Tono ${c.calidez > 0 ? "cálido" : "frío"}: el editor no cambia la temperatura del color; se copian contraste, saturación y brillo`);
  if (!f.encuadre.vertical) aproximado.push(`Vídeo horizontal (${f.encuadre.ancho}×${f.encuadre.alto}): el reel sale vertical 9:16 con tu cara centrada`);
  return { spec, aproximado };
}
