// Diseño 2026-12-14 estilo-replica: vocabulario para replicar la edición de un Reel copiado (letra y subtítulo, aspecto
// del vídeo, ritmo, transiciones, gancho y efectos de sonido propios). Los mismos límites que el motor
// (motores/reelkit/kit/engine/estilo.py y spec.md, «Replicating a copied style»), para que Claude reintente con el
// motivo en vez de que el motor ignore el valor sin avisar.

import { validarGraficosEstilo } from "./graficos-reglas";
import { validarBrollEstilo } from "./broll-reglas";
/** Letras OFL guardadas en el repo (motores/comun/letras, letras.json): el render no abre red. Mismo orden que
 * estilo.FUENTES y letras.json (test_letras); las de R5 (Fase 7, 20-dic) van detrás de las 13 de antes. */
export const FUENTES = ["Inter", "Montserrat", "Outfit", "Nunito", "Oswald", "League Gothic", "Archivo Black", "Poppins", "Roboto", "Open Sans", "Source Sans 3", "Playfair Display", "EB Garamond", "Bebas Neue", "Anton", "Archivo", "Barlow", "Barlow Condensed", "Kanit", "Bangers", "Titan One", "Rubik", "Space Grotesk", "DM Sans", "Manrope", "Sora", "Work Sans", "Raleway", "Fjalla One", "Teko", "Jost", "Plus Jakarta Sans", "Figtree", "TikTok Sans", "Bricolage Grotesque", "Lexend", "Tinos", "Crimson Pro", "Inter Tight"] as const; // P8 (22-dic): Times, Crimson, SF Pro Display
/** R5: letra de pago (o de sistema) que sale en reels → la libre de FUENTES más parecida. Claves en minúsculas. Espejo de
 * estilo.PARECIDAS (test_estilo_replica lo comprueba). La usa el análisis (estilo-enlace) para elegir y avisar. */
export const LETRAS_PARECIDAS: Readonly<Record<string, (typeof FUENTES)[number]>> = {
  "proxima nova": "Montserrat", gotham: "Montserrat", mont: "Montserrat", "helvetica": "Inter",
  "neue haas grotesk": "Inter", arial: "Inter", "sf pro": "Inter", "sf pro display": "Inter Tight", "san francisco": "Inter", graphik: "Inter",
  coolvetica: "Inter Tight", "instagram sans": "Figtree", avenir: "Figtree", "avenir next": "Figtree", gilroy: "Plus Jakarta Sans",
  circular: "DM Sans", "product sans": "DM Sans", "google sans": "DM Sans", futura: "Jost", impact: "Anton", "the bold font": "Anton",
  druk: "Anton", "druk wide": "Archivo Black", "akira expanded": "Archivo Black", "arial black": "Archivo Black", bebas: "Bebas Neue",
  "komika axis": "Bangers", komika: "Bangers", "luckiest guy": "Bangers", "cooper black": "Titan One", "franklin gothic": "Archivo",
  din: "Barlow", "din condensed": "Barlow Condensed", "trade gothic": "Fjalla One", knockout: "Oswald", eurostile: "Teko",
  lato: "Source Sans 3", garamond: "EB Garamond", "times new roman": "Tinos", georgia: "Playfair Display",
  // P8 (22-dic): Times y Crimson tienen libre propia; Helvetica Neue y SF Pro Display, la apretada de Inter.
  times: "Tinos", crimson: "Crimson Pro", "crimson text": "Crimson Pro", "helvetica neue": "Inter Tight",
};
/** R5: la letra de la lista tal cual (sin mirar mayúsculas), o la libre más parecida, o null si no se conoce. */
export function letraParecida(nombre: string): (typeof FUENTES)[number] | null {
  const n = nombre.trim().toLowerCase();
  return FUENTES.find((f) => f.toLowerCase() === n) ?? LETRAS_PARECIDAS[n] ?? null;
}
// T7d (18-dic) y R6 (20-dic): wipe, whip_pan, zoom_through, zoom_punch, flash_blanco, desenfoque_mov, las anim de
// subtítulo de barrido en adelante, hook.anim y presenter.camara son piezas de hyperframes-registry copiadas en
// motores/reelkit/kit/assets/hyperframes/ (estilo.PIEZAS dice cuál; el render no abre red).
export const TRANSICIONES = ["zoom_blur", "flash", "whip", "glitch", "shake", "wipe", "whip_pan", "zoom_through", "zoom_punch", "flash_blanco", "desenfoque_mov", "fundido_negro"] as const;
export const ANIM_SUBTITULO = ["pop", "rise", "type", "none", "barrido", "golpe", "pildora", "resalte", "maquina", "crece", "rebote", "enfoque", "fundido"] as const;
/** Las que pintan su propia palabra dicha (color o caja): con la mezcla «diferencia» salen invertidas. Espejo de
 * estilo.KARAOKE_PROPIO (revisión H1). */
export const KARAOKE_PROPIO = ["pildora", "resalte"] as const;
const mezclaConKaraoke = (c: unknown): boolean => objeto(c) && c.mezcla !== undefined && (KARAOKE_PROPIO as readonly unknown[]).includes(c.anim);
/** P8 (22-dic): grosores de 400 a 900 (comun/letras trae los que tiene cada letra; el motor usa el más cercano). */
export const PESOS = [400, 500, 600, 700, 800, 900] as const;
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
  size: num(24, 140, true), weight: uno(...PESOS), upper: BOOL, color: hex("ink", "white"), resaltado_color: hex(), resaltado_frecuencia: num(0, 1), hl: uno("box", "text"),
  stroke: num(0, 12, true), shadow: uno("none", "soft", "hard"), y: num(300, 1650, true), lines: uno(1, 2), anim: uno(...ANIM_SUBTITULO),
  activa: BOOL, // palabra activa por estilo (reelkit): encendida por defecto, false la apaga
  italic: BOOL, // P7 (22-dic): subtítulo en cursiva
  // P8 (22-dic): la palabra clave en otro grosor, texto que invierte lo de detrás (caption-blend-difference) y lo que
  // tarda el fundido de anim "fundido" (per-word-crossfade).
  weight_clave: uno(...PESOS), mezcla: uno("diferencia"), fundido_s: num(0.05, 0.4),
};
/** P8: rangos de la imagen medida (estilo.VIDEO). */
const VIDEO: Record<string, Regla> = { contrast: num(0.6, 1.6), saturation: num(0, 1.8), brightness: num(0.5, 1.3), gradient: num(0, 1), vignette: num(0, 1), grain: num(0, 1) };
const AUTO: Record<string, Regla> = { every: num(1, 6, true), zoom: num(1, 1.35) };
/** P8: caja, contorno y sombra del texto de rótulo y gancho (estilo._texto_p8). */
const TEXTO_P8: Record<string, Regla> = { fondo_color: hex(), contorno: num(0, 12, true), contorno_color: hex() };
const SOMBRA_TEXTO = uno("ninguna", "suave", "dura");
const HOOK: Record<string, Regla> = { words: num(2, 8, true), dur: num(0.8, 4), style: uno("caption", "box", "plain"), y: num(250, 900, true), anim: uno(...ANIM_GANCHO), ...TEXTO_P8, sombra: SOMBRA_TEXTO };
const CAMARA = uno(...CAMARAS);
const RITMO: Record<string, Regla> = { plano_medio_s: num(0.2, 30), zoom_cada_s: num(0.5, 60), cortes_al_ritmo: BOOL, acelera_final: num(0, 1) };
// ── Réplica idéntica (diseño 2026-12-22, P2/P4/P6/P7): espejo de estilo.leer_identica y estilo.cierre_activo. ──
/** look: fundidos de entrada y salida a negro (P2) y color por plano (P4). */
const LOOK_IDENTICA: Record<string, Regla> = { entrada_negro_s: num(0, 1.5), salida_negro_s: num(0, 2), planos_bn: num(0, 1), oscurecer_antes_corte: BOOL };
/** captions.upper_clave (P7) y cta.activo (P6): el resto de captions y cta lo mira spec-reelkit. */
const SUELTAS_IDENTICA: [string, string, Regla][] = [["captions", "upper_clave", BOOL], ["cta", "activo", BOOL]];
const LOOK_CLAVES = ["font", "font_titulo", "caption", "video", "progress", ...Object.keys(LOOK_IDENTICA)];
/** P8: presenter.zooms, zooms puntuales (una vez, donde los hace el reel): en_frac del vídeo y zoom 1–1,5. */
const ZOOM: Record<string, Regla> = { en_frac: num(0, 1), zoom: num(1, 1.5) };
const MAX_ZOOMS = 8;
const zoomsValidos = (v: unknown): boolean => Array.isArray(v) && v.length >= 1 && v.length <= MAX_ZOOMS && v.every((z) => objeto(z) && Object.keys(z).length === 2 && Object.entries(z).every(([k, x]) => !!ZOOM[k] && cumple(x, ZOOM[k])));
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
  size: num(24, 120, true), lineas: num(1, 4, true), color: hex(), fondo: uno("ninguno", "caja", "franja"), sombra: SOMBRA_TEXTO,
  upper: BOOL, italic: BOOL, salida_s: num(0, 2), ...TEXTO_P8,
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
      for (const k of Object.keys(l)) if (!LOOK_CLAVES.includes(k)) e.push(`«look.${k}» no existe (se admiten: ${LOOK_CLAVES.join(", ")}).`);
      for (const [k, r] of Object.entries(LOOK_IDENTICA)) if (l[k] !== undefined && !cumple(l[k], r)) e.push(`«look.${k}» tiene que ser ${texto(r)}.`);
      if (l.progress !== undefined && typeof l.progress !== "boolean") e.push("«look.progress» tiene que ser true o false.");
      for (const k of ["font", "font_titulo"]) if (l[k] !== undefined && !(FUENTES as readonly unknown[]).includes(l[k])) e.push(`«look.${k}» tiene que ser una de: ${FUENTES.join(", ")}. Si el Reel usa otra, pon la más parecida y apúntalo en aproximado.`);
      if (l.caption !== undefined) grupo(l.caption, "look.caption", CAPTION, e);
      if (mezclaConKaraoke(l.caption)) e.push(`«look.caption.mezcla» no va con anim ${KARAOKE_PROPIO.join(" ni ")}: pintan su propia palabra y saldría invertida.`);
      if (l.video !== undefined) grupo(l.video, "look.video", VIDEO, e);
    }
  }
  if (objeto(spec.presenter) && spec.presenter.auto !== undefined) grupo(spec.presenter.auto, "presenter.auto", AUTO, e);
  if (objeto(spec.presenter) && spec.presenter.camara !== undefined && !cumple(spec.presenter.camara, CAMARA)) e.push(`«presenter.camara» tiene que ser ${texto(CAMARA)}.`);
  if (objeto(spec.presenter) && spec.presenter.zooms !== undefined && !zoomsValidos(spec.presenter.zooms)) e.push(`«presenter.zooms» tiene que ser una lista de 1 a ${MAX_ZOOMS} de { en_frac: ${texto(ZOOM.en_frac)}, zoom: ${texto(ZOOM.zoom)} }.`);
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
  for (const [g, k, r] of SUELTAS_IDENTICA) {
    const o = spec[g];
    if (objeto(o) && o[k] !== undefined && !cumple(o[k], r)) e.push(`«${g}.${k}» tiene que ser ${texto(r)}.`);
  }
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
const PREFIJOS_REPLICA = ["look", "transitions", "hook", "graficos", "broll", "ritmo", "rotulo", "marco", "formato", "presenter.auto", "presenter.camara", "presenter.zooms", ...AUDIO_REPLICA.map((k) => `audio.${k}`), ...SUELTAS_IDENTICA.map(([g, k]) => `${g}.${k}`)];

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
      for (const k of Object.keys(l)) if (!LOOK_CLAVES.includes(k) || (k === "progress" && typeof l[k] !== "boolean") || (LOOK_IDENTICA[k] && !cumple(l[k], LOOK_IDENTICA[k]))) {
        quitado.push(`look.${k}`);
        delete l[k];
      }
      for (const k of ["font", "font_titulo"]) if (l[k] !== undefined && !(FUENTES as readonly unknown[]).includes(l[k])) {
        quitado.push(`look.${k}`);
        delete l[k];
      }
      if (mezclaConKaraoke(l.caption)) {
        quitado.push("look.caption.mezcla");
        delete (l.caption as Obj).mezcla;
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
  if (objeto(spec.presenter) && spec.presenter.zooms !== undefined && !zoomsValidos(spec.presenter.zooms)) {
    quitado.push("presenter.zooms"); // a medias no dice dónde hace zoom el reel: fuera entera
    delete spec.presenter.zooms;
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
  for (const [g, k, r] of SUELTAS_IDENTICA) {
    const o = spec[g];
    if (objeto(o) && o[k] !== undefined && !cumple(o[k], r)) {
      quitado.push(`${g}.${k}`);
      delete o[k];
    }
  }
  return { spec, quitado };
}

/** P8: la imagen medida de un reel (motor analisis_reel, signalstats 0–1) a su altura en un reel «normal»: la mediana de
 * los 23 reels copiados el 22-dic. Ahí look.video queda en 1. */
export const IMAGEN_NEUTRA = { brillo: 0.33, contraste: 0.45, saturacion: 0.055 } as const;
// shortcut: proporción lineal sobre la mediana de 23 reels; si un reel sale muy lejos de cómo se ve, calibrar con más.
/** brightness, contrast y saturation de look.video con lo medido, dentro de los rangos de VIDEO. */
export function videoMedido(m: { brillo: number; contraste: number; saturacion: number }): { brightness: number; contrast: number; saturation: number } {
  const r = (k: "brightness" | "contrast" | "saturation", medido: number, neutro: number) => {
    const g = VIDEO[k] as { min: number; max: number };
    return acotar(medido / neutro, g.min, g.max);
  };
  return { brightness: r("brightness", m.brillo, IMAGEN_NEUTRA.brillo), contrast: r("contrast", m.contraste, IMAGEN_NEUTRA.contraste), saturation: r("saturation", m.saturacion, IMAGEN_NEUTRA.saturacion) };
}

// ── Campos propios de una edición (diseño 2026-12-23 chat-lo-que-faltaba, trozo 1). Espejo de estilo.separar_propios y
// core.alejar. Los pone el chat y mandan sobre la marca y el estilo; validarReplica no los admite en un estilo copiado. ──
interface Propio {
  ruta: readonly [string, ...string[]];
  regla: Regla;
  es: string;
  en: string;
}
const UN_COLOR = { regla: hex(), es: "un color #RRGGBB, o null (el del estilo)", en: "a #RRGGBB colour, or null (the style's own)" };
const UNA_LETRA = { regla: uno(...FUENTES), es: `una de: ${FUENTES.join(", ")}; o null (la del estilo)`, en: `one of: ${FUENTES.join(", ")}; or null (the style's own)` };
export const PROPIOS = {
  "captions.color": { ruta: ["look", "caption", "color_propio"], ...UN_COLOR },
  "captions.color_resaltado": { ruta: ["look", "caption", "resaltado_propio"], ...UN_COLOR },
  "captions.letra": { ruta: ["look", "font_propia"], ...UNA_LETRA },
  "rotulo.letra": { ruta: ["look", "titular_propia"], ...UNA_LETRA },
  "presenter.alejar": { ruta: ["presenter", "alejar"], regla: num(0.5, 0.95), es: "un número de 0,5 a 0,95 (0,7 = el vídeo al 70 %), o null (a pantalla completa)", en: "a number from 0.5 to 0.95 (0.7 = the video at 70%), or null (full screen)" },
} as const satisfies Record<string, Propio>;
export type ClavePropia = keyof typeof PROPIOS;
export const CLAVES_PROPIAS = Object.keys(PROPIOS) as ClavePropia[];
export const valePropio = (clave: ClavePropia, v: unknown): boolean => cumple(v, PROPIOS[clave].regla);

export function leerPropio(spec: Obj, clave: ClavePropia): unknown {
  return PROPIOS[clave].ruta.reduce<unknown>((o, k) => (objeto(o) ? o[k] : undefined), spec);
}
/** Pone el campo (null lo quita, con los grupos que queden vacíos: un look.caption vacío no es lo mismo que ninguno).
 * Cambia el spec que recibe. */
export function ponerPropio(spec: Obj, clave: ClavePropia, valor: unknown): void {
  const [k, ...resto] = PROPIOS[clave].ruta;
  const poner = (o: Obj, k: string, resto: readonly string[]): void => {
    if (!resto.length) {
      if (valor === null) delete o[k];
      else o[k] = valor;
      return;
    }
    if (!objeto(o[k])) o[k] = {};
    poner(o[k] as Obj, resto[0], resto.slice(1));
    if (valor === null && !Object.keys(o[k] as Obj).length) delete o[k];
  };
  if (valor === null && leerPropio(spec, clave) === undefined) return;
  poner(spec, k, resto);
}

/** Al guardar una edición como estilo, el color y la letra propios pasan a las claves del estilo (ahí la marca vuelve a
 * mandar, como en cualquier estilo). `presenter.alejar` se quita: es del encuadre de ese vídeo. Cambia el spec que recibe. */
export function propiosAEstilo(spec: Obj): void {
  const v = Object.fromEntries(CLAVES_PROPIAS.map((k) => [k, leerPropio(spec, k)]).filter(([k, x]) => valePropio(k as ClavePropia, x))) as Partial<Record<ClavePropia, string>>;
  for (const k of CLAVES_PROPIAS) ponerPropio(spec, k, null);
  const { "captions.color": color, "captions.color_resaltado": resaltado, "captions.letra": letra, "rotulo.letra": titulo } = v;
  if (!color && !resaltado && !letra && !titulo) return;
  // Sin look (o sin look.caption), se escribe lo que el motor hace de serie: si no, cambiarían la barra, la altura y la sombra.
  if (!objeto(spec.look)) spec.look = { progress: true };
  const look = spec.look as Obj;
  if (letra || titulo) {
    const marca = objeto(spec.brand) && (FUENTES as readonly unknown[]).includes(spec.brand.font) ? spec.brand.font : undefined;
    const deTitulo = titulo ?? marca ?? look.font_titulo ?? look.font ?? "Inter";
    const deSubtitulo = letra ?? marca ?? look.font;
    if (marca) delete (spec.brand as Obj).font; // en el motor gana a la del estilo
    if (deSubtitulo) look.font = deSubtitulo;
    look.font_titulo = deTitulo;
  }
  if (color || resaltado) {
    if (!objeto(look.caption)) look.caption = Array.isArray(spec.scenes) && spec.scenes.length ? {} : { shadow: "hard", y: 1227 };
    const c = look.caption as Obj;
    const mezcla = c.mezcla !== undefined;
    delete c.mezcla;
    if (mezcla || (modoDeSpec(spec) === "identico" && resaltado && c.resaltado_color === undefined)) c.activa = false;
    if (mezcla) c.hl = "text";
    if (color || mezcla) c.color = color ?? "#FFFFFF";
    if (resaltado || mezcla) c.resaltado_color = resaltado ?? color;
  }
}

/** Ejemplo que va en el prompt: los nombres y valores exactos (Claude se inventaba claves sin él, prueba real 14-dic). */
export const EJEMPLO_REPLICA = {
  look: {
    progress: false,
    font: "Montserrat",
    font_titulo: "Crimson Pro", // P8
    caption: { size: 80, weight: 500, weight_clave: 900, upper: true, color: "#FFFFFF", resaltado_color: "#FFD400", hl: "text", stroke: 6, shadow: "hard", y: 1000, lines: 1, anim: "fundido", fundido_s: 0.15, italic: false, mezcla: "diferencia" },
    video: { contrast: 1.1, saturation: 1.1, brightness: 1, gradient: 0.5, vignette: 0.2, grain: 0 },
    // P2 y P4 (22-dic)
    entrada_negro_s: 0.5, salida_negro_s: 1, planos_bn: 0, oscurecer_antes_corte: false,
  },
  presenter: { auto: { every: 2, zoom: 1.15 }, zooms: [{ en_frac: 0.6, zoom: 1.25 }] },
  transitions: { kinds: ["whip", "flash", "fundido_negro"], intro: "zoom_blur", every: 2 },
  hook: { words: 5, dur: 2, style: "box", y: 300, fondo_color: "#FF0055", contorno: 0, contorno_color: "#000000", sombra: "ninguna" },
  audio: { sfx_gain: 0.7, sfx: "propios", whoosh: true, pop: true, impact: true, riser: false, voz: "silenciar" },
  graficos: { cada_s: 6, tipos: ["icono", "nota", "versus"] },
  broll: { cada_s: 5, fuentes: ["stock", "bruto", "captura"] },
  rotulo: { texto: "gancho", desde_s: 0, hasta: "final", y: 300, size: 64, lineas: 2, color: "#FFFFFF", fondo: "caja", fondo_color: "#111111", contorno: 2, contorno_color: "#000000", sombra: "suave", upper: false, italic: false, salida_s: 0 },
  marco: { tipo: "franjas", alto: 0.5625, color: "#000000" },
  formato: "texto_musica",
} as const;
/** P6/P7 (22-dic): van en captions y cta, que el ejemplo no lleva (se mezclaría con los de serie); el prompt las enseña así. */
export const EJEMPLO_REPLICA_SUELTAS = { captions: { upper_clave: true }, cta: { activo: false }, ritmo: { acelera_final: 0.4 } } as const;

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
