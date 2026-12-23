// Plan Versiones v2 F5 (carril D), diseño 2026-12-13 versiones-chat §5.3: validador del spec.json de una EDICIÓN (lo
// que sale de aplicarCambios antes de encolar el render). Función pura.
//
// Reutiliza `validarSpecCopiado` (lib/spec-reelkit.ts, de la otra sesión; no se toca) sobre una COPIA normalizada, así
// que si ese validador se endurece, este lo hereda. La normalización solo quita lo que en una edición es legítimo y el
// validador de estilos copiados no admite:
// - `cta.keyword` → «PALABRA» (el copiado exige el relleno; la edición, la palabra real: regla propia).
// - Si el estilo TIENE escenas (plantillas como kit/examples/spec.template.json): `scenes` → [], sin `music`,
//   `presenter` solo con `face`, sin `captions.force_times`, sin los tiempos absolutos del cierre (> 15 s) y con un
//   `cta.desde_el_final` provisional si falta. Todo eso es del estilo, el chat no lo toca, y con `specBase` se exige que
//   siga igual que en la edición base.
// - Si el estilo NO tiene escenas, nada de lo anterior se normaliza: un spec con escenas no vale.
// - Sin `cta` en el spec ni en la base (estilos sin cierre): la palabra no se exige y la copia lleva un cierre de relleno
//   para el validador de los copiados. Si la base tenía `cta`, o el lote la crea al tocar `cta.*`, se exige.
// F11 (diseño 2026-12-14 f11-chat-y-musica, parte A): `presenter` y `audio` ya no son intocables enteros. El chat toca
// `presenter.face` y `presenter.auto`, y en `audio` las claves de réplica (sfx, whoosh, pop, riser, impact); eso lo valida
// validarSpecCopiado (validarReplica y las reglas de audio). Lo demás de los dos grupos (sfx_gain, cuts…) sigue igual que
// en la base. Con escenas, la copia normalizada conserva face y auto (antes solo face) y, en audio, sfx_gain y las de réplica.
// Reglas propias: palabra real del cierre (las reglas de ponerPalabra y distinta de «PALABRA»), `teaser.html` con la
// forma que arma la app (texto escapado y solo <b>…</b>, sin el relleno), `footage`/`segments`/`transcript` los de prep.
import { AUDIO_REPLICA, CLAVES_PROPIAS, leerPropio, ponerPropio, PROPIOS, valePropio } from "./replica";
import { ARCHIVO_GANCHO_3D, OBJETOS_3D } from "./graficos-reglas";
import { ARCHIVOS_DE_PREP, validarSpecCopiado } from "./spec-reelkit";

export interface OpcionesSpecEdicion {
  estiloTieneEscenas: boolean;
  /** Spec de la edición base: si se da, lo que el chat no puede tocar tiene que seguir igual. */
  specBase?: Record<string, unknown>;
}

/** Lo que una edición nunca cambia respecto a su base (diseño §4: «Lo que no puede tocar nunca»). */
const INTOCABLES = ["brand", "scenes", "footage", "segments", "transcript"] as const;
// Música de la marca (diseño 2026-12-14, parte B): solo la forma que arma aplicarCambios (musica.pista / musica.volumen).
const CLAVES_MUSIC = ["pista", "src", "bed", "intro", "media_start"];
function musicaValida(m: unknown): boolean {
  if (!objeto(m)) return false;
  const vol = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0.05 && v <= 0.5;
  return Object.keys(m).every((k) => CLAVES_MUSIC.includes(k)) && typeof m.pista === "string" && m.pista.length > 0 && m.src === "assets/music.m4a" && vol(m.bed) && vol(m.intro) && m.media_start === 0;
}
/** De estos grupos, el chat solo toca unas claves (F11); el resto tiene que seguir como en la base. */
const TOCABLES_EN: Record<"presenter" | "audio", readonly string[]> = { presenter: ["face", "auto", "camara", "alejar"], audio: AUDIO_REPLICA };
const TIEMPOS_CTA = ["t", "box_at", "type_at", "punch_at", "dm_at"];
const ENTIDADES = /&(?!(amp|lt|gt|quot|#39);)/;

const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function canonico(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  if (objeto(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "undefined";
}

/** El grupo sin las claves que el chat puede tocar (sin grupo = {}: crearlo con solo esas claves no cambia el resto). */
function resto(v: unknown, tocables: readonly string[]): unknown {
  if (v === undefined) return {};
  if (!objeto(v)) return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !tocables.includes(k)));
}
/** Solo las claves dadas del grupo. */
function solo(v: Record<string, unknown>, claves: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(v).filter(([k]) => claves.includes(k)));
}

/** `errores` en español y `errores_en` en inglés, en el mismo orden (la pantalla enseña el del idioma activo). */
export function validarSpecEdicion(spec: unknown, opciones: OpcionesSpecEdicion): { ok: boolean; errores: string[]; errores_en: string[] } {
  if (!objeto(spec)) return { ok: false, errores: ["El spec tiene que ser un objeto JSON ({ … })."], errores_en: ["The spec must be a JSON object ({ … })."] };
  const e: string[] = [];
  const en: string[] = [];
  const mal = (es: string, ingles: string) => {
    e.push(es);
    en.push(ingles);
  };

  // Reglas propias.
  const cta = objeto(spec.cta) ? spec.cta : null;
  const ctaBase = objeto(opciones.specBase?.cta) ? opciones.specBase.cta : null;
  // Con cta.activo false (P6) no hay cierre: ni palabra que exigir ni «PALABRA» que quitar del teaser.
  const conCierre = (cta !== null || spec.cta !== undefined || ctaBase !== null) && (cta ?? ctaBase)?.activo !== false;
  const kw = cta?.keyword;
  if (!conCierre) {
    // Estilo sin cierre: no hay palabra que exigir.
  } else if (typeof kw !== "string" || /[\r\n]/.test(kw) || !kw.trim() || kw.trim().length > 30) mal("«cta.keyword» tiene que ser la palabra del cierre: una línea de 1 a 30 caracteres.", '"cta.keyword" must be the ending word: one line of 1 to 30 characters.');
  else if (kw.trim() === "PALABRA") mal("«cta.keyword» todavía es el relleno «PALABRA»: falta la palabra que la gente comentará.", '"cta.keyword" is still the placeholder "PALABRA": the word people will comment is missing.');

  if (objeto(spec.teaser) && typeof spec.teaser.html === "string") {
    const html = spec.teaser.html;
    if (/[<>]/.test(html.replace(/<\/?b>/g, "")) || ENTIDADES.test(html)) mal("«teaser.html» no es el que arma la app: solo texto escapado y <b>…</b>.", '"teaser.html" is not the one the app builds: only escaped text and <b>…</b>.');
    if (conCierre && /(?<![\p{L}\p{N}_])PALABRA(?![\p{L}\p{N}_])/u.test(html)) mal("«teaser.html» todavía lleva el relleno «PALABRA».", '"teaser.html" still has the placeholder "PALABRA".');
  }

  for (const [k, v] of Object.entries(ARCHIVOS_DE_PREP)) if (spec[k] !== undefined && spec[k] !== v) mal(`«${k}» solo puede ser «${v}» (lo pone reelkit prep).`, `"${k}" can only be "${v}" (reelkit prep sets it).`);

  if (opciones.specBase) {
    for (const k of INTOCABLES) if (canonico(spec[k]) !== canonico(opciones.specBase[k])) mal(`«${k}» no se puede cambiar en una edición: tiene que seguir como en la edición base.`, `"${k}" cannot be changed in an edit: it must stay as in the base edit.`);
    for (const [k, tocables] of Object.entries(TOCABLES_EN)) {
      if (canonico(resto(spec[k], tocables)) !== canonico(resto(opciones.specBase[k], tocables))) {
        mal(`«${k}» no se puede cambiar en una edición salvo ${tocables.join(", ")}: lo demás tiene que seguir como en la edición base.`, `"${k}" cannot be changed in an edit except ${tocables.join(", ")}: the rest must stay as in the base edit.`);
      }
    }
  }

  // La música de una plantilla con escenas (la del ejemplo del kit) no es de la marca: el motor la quita sin pista. Esa tiene
  // que seguir como en la base, salvo que el chat la quite o ponga una pista de la marca en su lugar.
  const base = opciones.specBase;
  const deLaPlantilla = (m: unknown) => m !== undefined && !musicaValida(m);
  if (base && deLaPlantilla(base.music)) {
    if (spec.music !== undefined && !musicaValida(spec.music) && canonico(spec.music) !== canonico(base.music)) mal("«music» no se puede cambiar en una edición: tiene que seguir como en la edición base.", '"music" cannot be changed in an edit: it must stay as in the base edit.');
  } else if (spec.music !== undefined && !musicaValida(spec.music) && !(opciones.estiloTieneEscenas && !base)) mal("«music» solo puede ser la pista de la marca que pone el chat: { pista, src: \"assets/music.m4a\", bed y intro de 0,05 a 0,5, media_start: 0 }.", '"music" can only be the brand track the chat sets: { pista, src: "assets/music.m4a", bed and intro from 0.05 to 0.5, media_start: 0 }.');

  // Copia normalizada para el validador de los estilos copiados (que no admite música: aquí ya se ha comprobado).
  const copia = structuredClone(spec) as Record<string, unknown>;
  delete copia.music;
  if (objeto(copia.cta)) copia.cta.keyword = "PALABRA";
  else if (!conCierre) copia.cta = { keyword: "PALABRA", desde_el_final: 5 };
  if (opciones.estiloTieneEscenas) {
    copia.scenes = [];
    delete copia.music;
    if (objeto(copia.presenter)) copia.presenter = solo(copia.presenter, TOCABLES_EN.presenter);
    if (objeto(copia.audio)) copia.audio = solo(copia.audio, ["sfx_gain", ...TOCABLES_EN.audio]);
    if (objeto(copia.captions)) delete copia.captions.force_times;
    if (objeto(copia.cta)) {
      const c = copia.cta;
      for (const k of TIEMPOS_CTA) if (typeof c[k] === "number" && c[k] > 15) delete c[k];
      if (c.desde_el_final === undefined) c.desde_el_final = 5;
    }
  }
  // Objeto 3D del gancho (diseño 2026-12-14 gancho-3d): se comprueba aquí y no pasa al validador de los estilos copiados.
  if (objeto(copia.hook)) {
    const h = copia.hook;
    if (h.objeto !== undefined && !(OBJETOS_3D as readonly unknown[]).includes(h.objeto)) mal(`«hook.objeto» tiene que ser uno de: ${OBJETOS_3D.join(", ")}.`, `"hook.objeto" must be one of: ${OBJETOS_3D.join(", ")}.`);
    const conVideo = h.archivo !== undefined || h.origen !== undefined;
    if (conVideo && (h.objeto === undefined || h.archivo !== ARCHIVO_GANCHO_3D || typeof h.origen !== "string")) mal(`«hook.archivo» solo puede ser «${ARCHIVO_GANCHO_3D}», con «hook.objeto» y «hook.origen» (lo pone la app).`, `"hook.archivo" can only be "${ARCHIVO_GANCHO_3D}", with "hook.objeto" and "hook.origen" (the app sets it).`);
    delete h.objeto;
    delete h.archivo;
    delete h.origen;
  }
  // 22-dic: el título fijo y el logo del cierre que toca el chat; un estilo copiado no los puede traer (se validan aquí).
  if (objeto(copia.rotulo)) {
    const p = copia.rotulo.propio;
    if (p !== undefined && (typeof p !== "string" || !p.trim() || p.length > 80 || /[\u0000-\u001f\u007f]/.test(p))) mal("«rotulo.propio» tiene que ser un texto de una línea de 1 a 80 caracteres.", '"rotulo.propio" must be one line of text of 1 to 80 characters.');
    delete copia.rotulo.propio;
  }
  if (objeto(copia.cta)) {
    if (copia.cta.logo !== undefined && copia.cta.logo !== false) mal("«cta.logo» solo puede ser false (sin logo en el cierre).", '"cta.logo" can only be false (no logo in the ending).');
    delete copia.cta.logo;
  }
  // 23-dic: color, letra y alejar propios de la edición; tampoco los puede traer un estilo copiado.
  for (const k of CLAVES_PROPIAS) {
    const v = leerPropio(copia, k);
    if (v === undefined) continue;
    const campo = PROPIOS[k].ruta.join(".");
    if (!valePropio(k, v)) mal(`«${campo}» tiene que ser ${PROPIOS[k].es}.`, `"${campo}" must be ${PROPIOS[k].en}.`);
    ponerPropio(copia, k, null);
  }
  // 23-dic: los gráficos que añade el chat (objetos 3D e imágenes); un estilo copiado no los puede traer (se validan aquí).
  if (Array.isArray(copia.graficos_clip)) {
    for (const g of copia.graficos_clip as unknown[]) {
      if (!objeto(g)) continue;
      if (g.tipo === "objeto3d" && !(OBJETOS_3D as readonly unknown[]).includes(g.objeto)) mal(`El objeto 3D de «graficos_clip» tiene que ser uno de: ${OBJETOS_3D.join(", ")}.`, `The 3D object in "graficos_clip" must be one of: ${OBJETOS_3D.join(", ")}.`);
      if (g.tipo !== "imagen") continue;
      const conCopia = g.archivo !== undefined || g.origen !== undefined;
      if (typeof g.imagen !== "string" || !/^[A-Za-z0-9_]{1,40}$/.test(g.imagen) || (conCopia && (typeof g.origen !== "string" || !/^assets\/imagenes\/imagen_\d{1,2}\.png$/.test(String(g.archivo))))) {
        mal("La imagen de «graficos_clip» tiene que ser una de la lista de la app (nunca una ruta ni un enlace).", 'The image in "graficos_clip" must be one from the app\'s list (never a path or a link).');
      }
    }
  }
  delete copia.graficos_por_elegir;
  const r = validarSpecCopiado(copia);
  // El validador de los estilos copiados solo habla español: en inglés, un motivo general con la clave que falla.
  if (!r.ok) for (const x of r.errores) mal(x, `The engine would not accept the resulting spec (${(/«([^»]+)»/.exec(x)?.[1] ?? "spec")}).`);

  return { ok: e.length === 0, errores: e, errores_en: en };
}
