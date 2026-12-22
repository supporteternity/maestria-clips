// Diseño 2026-12-13 estilo-desde-enlace §3: validador del spec.json que escribe Claude al copiar un Reel.
// crearEstilo solo mira que el spec sea un objeto y sus huecos de captura; esto mira el vocabulario de reelkit
// (motores/reelkit/kit/skill/reel-maestria/references/spec.md) y que el estilo sirva para CUALQUIER clip: nada con
// tiempos fijos del vídeo original (escenas, cortes, música, force_times). No toca reelkit.
import { huecosDeSpec } from "./capturas";
import { AUDIO_REPLICA, ESTILOS_CIERRE, validarAudioReplica, validarReplica } from "./replica";
import { validarGraficosEstilo } from "./graficos-reglas";
import { validarBrollEstilo } from "./broll-reglas";
import { ADELANTOS_MS, EFECTOS_CORTES, TRAZOS } from "./ajustes-estilo";

export type ResultadoSpec = { ok: true; spec: Record<string, unknown> } | { ok: false; errores: string[] };

/** Lo que escribe `reelkit prep`: la app lo pone siempre, no Claude. */
export const ARCHIVOS_DE_PREP = { footage: "assets/talk_tight.mp4", segments: "segments.json", transcript: "transcript.json" } as const;

// look, transitions y hook: vocabulario de réplica (diseño 2026-12-14 estilo-replica, lib/replica.ts).
const ARRIBA = new Set(["_nota", "brand", "captions", "teaser", "presenter", "scenes", "cta", "audio", "look", "transitions", "hook", "graficos", "graficos_clip", "broll", "broll_clip", "loop", "modo", "ritmo", "limpiar_audio", "montaje", "trazo", "rotulo", "marco", "formato", ...Object.keys(ARCHIVOS_DE_PREP)]);
const LISTAS_CAPTIONS = ["highlight", "green", "join_next", "no_break_after", "break_before"];
const CAPTIONS = new Set(["max_words", "fix", "replace", "fix_after", "upper_clave", ...LISTAS_CAPTIONS]); // upper_clave: P7, lo mira validarReplica
const TIEMPOS_CTA = ["t", "box_at", "type_at", "punch_at", "dm_at"];
const CTA = new Set(["keyword", "label", "dm_text", "desde_el_final", "style", "activo", ...TIEMPOS_CTA]); // activo: P6, lo mira validarReplica
const HEX = /^#[0-9a-fA-F]{6}$/;
const CIERRE_DE_SERIE = { t: 0, box_at: 0.4, type_at: 1.0, dm_at: 1.6 } as const;

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const textoCorto = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const palabras = (v: unknown) => Array.isArray(v) && v.length <= 50 && v.every((x) => textoCorto(x, 40));

export function validarSpecCopiado(spec: unknown): ResultadoSpec {
  const e: string[] = [];
  if (!objeto(spec)) return { ok: false, errores: ["El spec tiene que ser un objeto JSON ({ … })."] };

  for (const k of Object.keys(spec)) if (!ARRIBA.has(k)) e.push(`La clave «${k}» no existe en reelkit (spec.md). Si el Reel lo hace, va a no_copiado.`);
  if (spec.music !== undefined) e.push("«music» no se admite: no hay archivo de música. Va a no_copiado.");
  if (spec.loop !== undefined && typeof spec.loop !== "boolean") e.push("«loop» tiene que ser true o false (cierre en bucle).");
  if (spec.trazo !== undefined && !(TRAZOS as readonly unknown[]).includes(spec.trazo)) e.push(`«trazo» tiene que ser ${TRAZOS.join(" o ")} (gráficos limpios o a mano).`);
  if (spec.limpiar_audio !== undefined && typeof spec.limpiar_audio !== "boolean") e.push("«limpiar_audio» tiene que ser true o false (quitar el ruido de fondo).");
  if (spec.montaje !== undefined) {
    const m = spec.montaje;
    const bien = objeto(m) && Object.keys(m).every((k) => ["variar", "efectos_cortes", "adelanto_ms"].includes(k)) &&
      (m.variar === undefined || typeof m.variar === "boolean") &&
      (m.efectos_cortes === undefined || (EFECTOS_CORTES as readonly unknown[]).includes(m.efectos_cortes)) &&
      (m.adelanto_ms === undefined || (ADELANTOS_MS as readonly unknown[]).includes(m.adelanto_ms));
    if (!bien) e.push(`«montaje» tiene que ser { variar: true/false, efectos_cortes: ${EFECTOS_CORTES.join(" | ")}, adelanto_ms: ${ADELANTOS_MS.join(" | ")} }.`);
  }

  // brand
  if (!objeto(spec.brand)) e.push("Falta «brand» con accent, good, bad e ink (#rrggbb).");
  else for (const c of ["accent", "good", "bad", "ink"]) {
    // P8 (22-dic): accent null = el Reel no tiene color de acento (no se inventa uno de la escena).
    if (c === "accent" && spec.brand[c] === null) continue;
    if (typeof spec.brand[c] !== "string" || !HEX.test(spec.brand[c] as string)) e.push(`«brand.${c}» tiene que ser un color #rrggbb${c === "accent" ? " (o null si el Reel no tiene color de acento)" : ""}.`);
  }

  // captions
  if (!objeto(spec.captions)) e.push("Falta «captions».");
  else {
    const c = spec.captions;
    for (const k of Object.keys(c)) if (!CAPTIONS.has(k)) e.push(`«captions.${k}» no existe en reelkit (force_times lleva tiempos de otro vídeo).`);
    if (!Number.isInteger(c.max_words) || (c.max_words as number) < 1 || (c.max_words as number) > 6) e.push("«captions.max_words» tiene que ser un entero de 1 a 6.");
    for (const k of LISTAS_CAPTIONS) if (c[k] !== undefined && !palabras(c[k])) e.push(`«captions.${k}» tiene que ser una lista de palabras.`);
    if (c.fix !== undefined && !(objeto(c.fix) && Object.values(c.fix).every((x) => textoCorto(x, 40)))) e.push("«captions.fix» tiene que ser { palabra: palabra }.");
    if (c.replace !== undefined && !(Array.isArray(c.replace) && c.replace.every((p) => Array.isArray(p) && p.length === 2 && p.every((x) => textoCorto(x, 40))))) e.push("«captions.replace» tiene que ser [[a, b], …].");
    if (c.fix_after !== undefined && !(Array.isArray(c.fix_after) && c.fix_after.every((p) => Array.isArray(p) && p.length === 3 && p.every((x) => textoCorto(x, 40))))) e.push("«captions.fix_after» tiene que ser [[antes, palabra, nueva], …].");
  }

  // presenter
  if (spec.presenter !== undefined) {
    if (!objeto(spec.presenter)) e.push("«presenter» tiene que ser un objeto.");
    else {
      const p = spec.presenter;
      for (const k of Object.keys(p)) if (!["face", "auto", "camara", "zooms"].includes(k)) e.push(`«presenter.${k}» no se admite${k === "cuts" ? ": los cuts llevan tiempos de otro vídeo; sin cuts hay zooms automáticos" : ""}.`);
      const f = p.face;
      if (f !== undefined && !(Array.isArray(f) && f.length === 2 && numero(f[0]) && numero(f[1]) && f[0] >= 0 && f[0] <= 1080 && f[1] >= 0 && f[1] <= 1920)) e.push("«presenter.face» tiene que ser [x, y] dentro de 1080×1920.");
    }
  }

  // scenes
  if (spec.scenes !== undefined && !(Array.isArray(spec.scenes) && spec.scenes.length === 0)) {
    e.push("«scenes» tiene que ir vacío: las escenas llevan tiempos y textos del vídeo original y no sirven para otro clip. Van a no_copiado o aproximado.");
  }
  if (huecosDeSpec(spec).length) e.push("El spec no puede pedir capturas (capas window).");

  // teaser
  if (spec.teaser !== undefined) {
    const t = spec.teaser;
    if (!objeto(t) || !textoCorto(t.html, 300) || !numero(t.from) || t.from < 0 || Object.keys(t).some((k) => k !== "html" && k !== "from")) e.push("«teaser» tiene que ser { html (hasta 300 caracteres), from (segundos ≥ 0) }.");
  }

  // cta
  if (!objeto(spec.cta)) e.push("Falta «cta» (el cierre «Comenta: PALABRA»).");
  else {
    const c = spec.cta;
    for (const k of Object.keys(c)) if (!CTA.has(k)) e.push(`«cta.${k}» no existe en reelkit.`);
    if (c.keyword !== "PALABRA") e.push("«cta.keyword» tiene que ser «PALABRA»: la palabra la pone la persona al editar.");
    if (!numero(c.desde_el_final) || c.desde_el_final < 1 || c.desde_el_final > 15) e.push("«cta.desde_el_final» tiene que ser un número de 1 a 15 (segundos antes del final).");
    for (const k of TIEMPOS_CTA) if (c[k] !== undefined && (!numero(c[k]) || (c[k] as number) < 0 || (c[k] as number) > 15)) e.push(`«cta.${k}» tiene que ser un número de 0 a 15.`);
    for (const k of ["label", "dm_text"]) if (c[k] !== undefined && !textoCorto(c[k], 80)) e.push(`«cta.${k}» tiene que ser un texto de hasta 80 caracteres.`);
    if (c.style !== undefined && !(ESTILOS_CIERRE as readonly unknown[]).includes(c.style)) e.push('«cta.style» tiene que ser "box" (caja de comentario), "texto" (sin caja, con la letra del estilo) o "sting" (como texto, con la palabra que cae y un destello).');
  }

  // audio
  if (spec.audio !== undefined) {
    const a = spec.audio;
    if (!objeto(a)) e.push("«audio» tiene que ser un objeto.");
    else {
      for (const k of Object.keys(a)) if (k !== "sfx_gain" && !(AUDIO_REPLICA as readonly string[]).includes(k)) e.push(`«audio.${k}» no se admite (sin música ni archivos de fuera; los efectos propios van con sfx: "propios").`);
      validarAudioReplica(a, e);
      if (a.sfx_gain !== undefined && (!numero(a.sfx_gain) || a.sfx_gain < 0 || a.sfx_gain > 1.5)) e.push("«audio.sfx_gain» tiene que ser un número de 0 a 1,5.");
    }
  }

  validarReplica(spec, e);
  if (spec.graficos !== undefined) validarGraficosEstilo(spec.graficos, e);
  if (spec.broll !== undefined) validarBrollEstilo(spec.broll, e);

  if (e.length) return { ok: false, errores: e };
  // La cara del Reel original no dice dónde está la cara de otro clip: sin face, el motor encuadra al centro.
  // Front fácil R4: un estilo copiado nace «Idéntico al reel» (decisión del dueño 20-dic).
  const limpio: Record<string, unknown> = { ...spec, ...ARCHIVOS_DE_PREP, scenes: [], modo: spec.modo ?? "identico" };
  // El aviso de antes del cierre es de la plantilla de serie; en un estilo copiado traía frases del Reel original
  // («Hay dos maneras de jugar…», prueba real 14-dic): fuera.
  delete limpio.teaser;
  delete limpio.graficos_clip; // los gráficos de un clip los elige Claude al editar ese clip, nunca el estilo
  delete limpio.broll_clip; // igual con los planos de B-roll
  // reelkit lee cta.t, box_at, type_at y dm_at sin valor por defecto: los que falten salen del cierre de serie (relativos a
  // t = 0; ejecutar.py los lleva al final con desde_el_final). Sin esto, un estilo copiado sin «t» rompía el render.
  limpio.cta = { ...(spec.cta as Record<string, unknown>) };
  for (const [k, v] of Object.entries(CIERRE_DE_SERIE)) if ((limpio.cta as Record<string, unknown>)[k] === undefined) (limpio.cta as Record<string, unknown>)[k] = v;
  if (objeto(spec.presenter)) {
    const { face: _cara, ...resto } = spec.presenter;
    if (Object.keys(resto).length) limpio.presenter = resto;
    else delete limpio.presenter;
  }
  return { ok: true, spec: limpio };
}
