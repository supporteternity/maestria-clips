// Fase 7 · R8 «Afinar» (diseño docs/superpowers/specs/2026-12-20-replica-fiel-design.md): con la nota de parecido ya
// calculada, vuelve a pedir a Claude SOLO los aspectos afinables (los de nota baja), con las medidas del reel original y
// las del render de prueba; cambia esos campos del spec.json y vuelve a probar el estilo (la prueba recalcula el parecido).
// No vuelve a descargar nada (0 créditos de ScrapeCreators) pero usa 1 llamada a la suscripción de Claude, que cuenta en
// el tope diario. Vista previa + confirmación con token (POST /api/estilos/:id/afinar/vista-previa y /afinar).
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { emitirToken, consumirToken } from "./confirmacion";
import { pedirJsonAClaude, respuestaInvalida } from "./ia";
import { ajustesGanchos, contarLlamada, descontarSiNoLlego, llamadasClaudeHoy } from "./ganchos-aprenden";
import { llamadasApartadas } from "./jugo";
import { carpetaDeEstilo, encolarValidacion, faltanParaValidar } from "./estilos";
import { validarSpecCopiado } from "./spec-reelkit";
import { CAMARAS, EJEMPLO_REPLICA, ENERGIAS, MOMENTOS_SFX, TIPOS_CORTE, TIPOS_SFX } from "./replica";
import { leerParecido, olvidarParecido, type Aspecto, type Parecido } from "./parecido";

export const SITIO_AFINAR = "estilos.afinar";
const ACCION = "estilo_afinar";
const TIEMPO_CLAUDE_MS = 5 * 60_000;

/** Las rutas del spec que Claude puede tocar para cada aspecto (y nada más): solo lo que el render lee. De `ritmo`, el
 * motor usa cortes_al_ritmo (cortes al pulso), plano_medio_s (cada cuánto corta), zoom_cada_s (cada cuánto hace zoom el
 * presentador) y tipos_corte (con mayoría de cortes secos, menos transiciones). */
export const RUTAS_POR_ASPECTO: Record<Aspecto, readonly string[]> = {
  ritmo: ["ritmo.cortes_al_ritmo", "ritmo.plano_medio_s", "ritmo.zoom_cada_s", "ritmo.tipos_corte", "transitions"],
  subtitulos: ["look.caption", "look.font", "captions.max_words"],
  color: ["look.video", "look.caption.color"],
  sonidos: ["audio"],
  zooms: ["presenter.auto", "presenter.camara"],
};

const NOMBRES: Record<Aspecto, string> = { ritmo: "ritmo de cortes", subtitulos: "subtítulos", color: "color", sonidos: "sonidos", zooms: "zooms" };
const NOMBRES_EN: Record<Aspecto, string> = { ritmo: "cut rhythm", subtitulos: "captions", color: "colour", sonidos: "sounds", zooms: "zooms" };

type Obj = Record<string, unknown>;
const objeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const SEGMENTO = /^[a-z][a-z_]*$/; // sin __proto__ (ni nada que empiece por _)
const PROHIBIDOS = new Set(["constructor", "prototype"]);

function leerRuta(o: Obj, ruta: string): unknown {
  return ruta.split(".").reduce<unknown>((v, k) => (objeto(v) ? v[k] : undefined), o);
}

function ponerRuta(o: Obj, ruta: string, valor: unknown): void {
  const partes = ruta.split(".");
  let v = o;
  for (const k of partes.slice(0, -1)) {
    if (!objeto(v[k])) v[k] = {};
    v = v[k] as Obj;
  }
  v[partes[partes.length - 1]] = valor;
}

/** ¿Puede Claude cambiar esta ruta con estos aspectos? Exacta o dentro de una de sus rutas; solo letras y _. */
export function rutaPermitida(ruta: string, aspectos: readonly Aspecto[]): boolean {
  if (!ruta.split(".").every((k) => SEGMENTO.test(k) && !PROHIBIDOS.has(k))) return false;
  return aspectos.some((a) => RUTAS_POR_ASPECTO[a].some((r) => ruta === r || ruta.startsWith(`${r}.`)));
}

const errores = (spec: Obj): string[] => {
  const r = validarSpecCopiado(spec);
  return r.ok ? [] : r.errores;
};

/** ¿El error del validador («ruta» …) es de esta ruta, de algo dentro de ella o de lo que la contiene? */
const tocaRuta = (error: string, ruta: string): boolean => {
  const k = /^«([^»]+)»/.exec(error)?.[1];
  return !!k && (k === ruta || k.startsWith(`${ruta}.`) || ruta.startsWith(`${k}.`));
};

/**
 * Aplica los cambios uno a uno: entra el que está en una ruta permitida, no añade errores nuevos al validador del spec
 * y no deja ninguno en esa ruta (un valor roto que ya traía el spec no da paso a otro roto con el mismo mensaje). Los
 * errores de otras rutas que ya tuviera el spec no cuentan. Devuelve el spec nuevo, lo cambiado y lo descartado.
 */
export function aplicarCambios(spec: Obj, cambios: unknown, aspectos: readonly Aspecto[]): { spec: Obj; cambiados: string[]; descartados: string[] } {
  let actual: Obj = JSON.parse(JSON.stringify(spec));
  const antes = new Set(errores(actual));
  const cambiados: string[] = [];
  const descartados: string[] = [];
  for (const [ruta, valor] of Object.entries(objeto(cambios) ? cambios : {})) {
    if (!rutaPermitida(ruta, aspectos)) {
      descartados.push(ruta);
      continue;
    }
    const candidato: Obj = JSON.parse(JSON.stringify(actual));
    ponerRuta(candidato, ruta, valor);
    if (errores(candidato).some((e) => !antes.has(e) || tocaRuta(e, ruta))) descartados.push(ruta);
    else {
      actual = candidato;
      cambiados.push(ruta);
    }
  }
  return { spec: actual, cambiados, descartados };
}

/** Las claves de la Fase 7 que no salen en EJEMPLO_REPLICA (contrato de lib/replica.ts), por aspecto. */
const VOCABULARIO: Partial<Record<Aspecto, string>> = {
  ritmo:
    "ritmo.cortes_al_ritmo: true/false (true = los cortes de imagen caen en el pulso de la música); " +
    "ritmo.plano_medio_s (0,2–30: segundos por plano); ritmo.zoom_cada_s (0,5–60: cada cuántos segundos hace zoom el presentador); " +
    `ritmo.tipos_corte: { ${TIPOS_CORTE.join(", ")} } con la parte de 0 a 1 de cada tipo de corte (si los duros son mayoría, menos transiciones).`,
  sonidos:
    `audio.sfx_eventos: lista de hasta 20 { tipo: ${TIPOS_SFX.join("|")}, en: ${MOMENTOS_SFX.join("|")}, frecuencia (0–1, de esos momentos cuántos llevan el sonido), ganancia_db (-40 a 6, opcional) }; ` +
    `audio.musica: { bpm (40–240), energia: ${ENERGIAS.join("|")} }.`,
  zooms: `presenter.camara: ${CAMARAS.join("|")}.`,
};

/** Lo que Claude recibe: lo que menos se parece, las medidas de los dos vídeos y los campos que puede cambiar. */
export function promptAfinar(spec: Obj, parecido: Parecido): string {
  const aspectos = parecido.afinable;
  const rutas = aspectos.flatMap((a) => RUTAS_POR_ASPECTO[a]);
  const actuales = Object.fromEntries(rutas.map((r) => [r, leerRuta(spec, r) ?? null]));
  const medidas = (m: unknown) => (objeto(m) ? Object.fromEntries(Object.entries(m).filter(([k]) => k === "duracion_s" || (aspectos as string[]).includes(k))) : null);
  return [
    "Eres editor de vídeo. Un estilo de edición (spec.json del editor reelkit) copia un reel. Se midió el reel original y",
    "un vídeo de prueba editado con el estilo; estos aspectos se parecen poco (nota de 0 a 100):",
    ...aspectos.map((a) => `- ${a}: ${parecido.por_aspecto[a]}`),
    "",
    `Medidas del reel original: ${JSON.stringify(medidas(parecido.medidas.referencia))}`,
    `Medidas del vídeo de prueba: ${JSON.stringify(medidas(parecido.medidas.render))}`,
    "(ritmo.plano_medio_s = segundos por plano; subtitulos.y = centro del texto de 0 arriba a 1 abajo; subtitulos.alto =",
    "alto de la letra sobre el alto del vídeo; palabras = palabras por pantalla; zooms_min y golpes_min = por minuto.)",
    "",
    `Valores actuales de lo que puedes cambiar: ${JSON.stringify(actuales)}`,
    `Ejemplo de nombres y valores que acepta el editor: ${JSON.stringify(EJEMPLO_REPLICA)}`,
    ...aspectos.flatMap((a) => VOCABULARIO[a] ?? []),
    "look.caption.y va en píxeles de un vídeo de 1080×1920 (centro del subtítulo); look.caption.size, en píxeles.",
    "",
    `Cambia SOLO estas rutas (o claves dentro de ellas): ${rutas.join(", ")}.`,
    "Acerca el vídeo de prueba al original. No inventes claves. Devuelve SOLO este JSON, sin texto alrededor:",
    '{"cambios": {"<ruta.con.puntos>": <valor>, …}, "por_que": "<una frase>"}',
  ].join("\n");
}

function exigirTope(db: Database.Database, marca_id: string): void {
  const { claude_tope_dia } = ajustesGanchos(db, marca_id);
  const hoy = llamadasClaudeHoy(db, marca_id) + llamadasApartadas(db, marca_id);
  if (hoy + 1 > claude_tope_dia) {
    throw new ErrorApiLocal("tope_claude", `No cabe 1 llamada a Claude: hoy llevas ${hoy} de ${claude_tope_dia}. Espera a mañana.`, 429, {
      mensaje_en: `1 Claude call doesn't fit: today you have used ${hoy} of ${claude_tope_dia}. Wait until tomorrow.`,
    });
  }
}

/** El estilo, su spec y su parecido con algo que afinar; si no, el error que toca. */
function preparar(db: Database.Database, marca_id: string, estilo_id: string): { carpeta: string; spec: Obj; parecido: Parecido } {
  const carpeta = carpetaDeEstilo(db, marca_id, estilo_id);
  if (!carpeta) throw new ErrorApiLocal("no_encontrado", "No existe ese estilo.", 404, { mensaje_en: "That style doesn't exist." });
  const parecido = leerParecido(carpeta);
  if (!parecido || !parecido.afinable.length) {
    throw new ErrorApiLocal("nada_que_afinar", "Este estilo no tiene nada que afinar: o aún no hay nota de parecido o todo se parece bastante.", 409, {
      mensaje_en: "There's nothing to fine-tune in this style: there's no likeness score yet or everything is close enough.",
    });
  }
  const faltan = faltanParaValidar(carpeta);
  if (faltan.length) throw new ErrorApiLocal("estilo_incompleto", `A la carpeta del estilo le falta: ${faltan.join(", ")}.`, 409);
  let spec: unknown;
  try {
    spec = JSON.parse(fs.readFileSync(path.join(carpeta, "spec.json"), "utf8"));
  } catch {
    spec = null;
  }
  if (!objeto(spec)) throw new ErrorApiLocal("spec_ilegible", "La receta del estilo (spec.json) está dañada.", 409, { mensaje_en: "The style's recipe (spec.json) is damaged." });
  return { carpeta, spec, parecido };
}

export interface VistaAfinar {
  que_pasara: string;
  que_pasara_en: string;
  aspectos: Aspecto[];
  llamadas_claude: 1;
  coste_creditos: 0;
  avisos: string[];
  avisos_en: string[];
  token_confirmacion: string;
  caduca_en: string;
  requiere_confirmacion_extra: false;
}

/** Paso 1 de 2: qué se afinará y lo que cuesta (1 llamada a tu Claude · 0 créditos). No llama a Claude. */
export function vistaPreviaAfinar(db: Database.Database, marca_id: string, estilo_id: string): VistaAfinar {
  const { parecido } = preparar(db, marca_id, estilo_id);
  exigirTope(db, marca_id);
  const aspectos = parecido.afinable;
  const { claude_tope_dia } = ajustesGanchos(db, marca_id);
  const hoy = llamadasClaudeHoy(db, marca_id);
  const { token, caduca_en } = emitirToken(ACCION, marca_id, { estilo_id, aspectos });
  return {
    que_pasara: `1 llamada a tu Claude · 0 créditos. Claude vuelve a mirar solo ${aspectos.map((a) => NOMBRES[a]).join(", ")} con lo medido en el reel original y en tu prueba, cambia esos ajustes del estilo y se prueba otra vez. No se vuelve a descargar el reel. Cuenta en tu tope diario de Claude (hoy llevas ${hoy} de ${claude_tope_dia}).`,
    que_pasara_en: `1 call to your Claude · 0 credits. Claude looks again only at ${aspectos.map((a) => NOMBRES_EN[a]).join(", ")} with what was measured in the original reel and in your test, changes those style settings and the style is tested again. The reel isn't downloaded again. It counts towards your daily Claude limit (today you have used ${hoy} of ${claude_tope_dia}).`,
    aspectos,
    llamadas_claude: 1,
    coste_creditos: 0,
    avisos: [],
    avisos_en: [],
    token_confirmacion: token,
    caduca_en,
    requiere_confirmacion_extra: false,
  };
}

export const TIPO_AFINAR = "estilo_afinar";
export interface EntradaAfinar {
  estilo_id: string;
  aspectos: Aspecto[];
  /** La llamada ya apuntada en el tope al confirmar (se quita si no llega a Claude). */
  gasto: string;
  dominio: { afinar_estilo_id: string };
}

/** ¿Hay un «Afinar» de este estilo en cola o en curso? */
export function afinandoEstilo(db: Database.Database, marca_id: string, estilo_id: string): boolean {
  return !!db
    .prepare(`SELECT 1 FROM trabajo WHERE marca_id = ? AND tipo = '${TIPO_AFINAR}' AND estado IN ('en_cola','en_curso') AND eliminado_en IS NULL AND json_extract(entrada_json, '$.estilo_id') = ? LIMIT 1`)
    .get(marca_id, estilo_id);
}

/**
 * Paso 2 de 2 (regla 2: la ruta no espera a Claude): gasta el token, mira otra vez el tope, apunta la llamada y devuelve
 * la entrada del trabajo `estilo_afinar` que la ruta encola. 409 afinando si ya hay uno de este estilo en marcha.
 */
export function pedidoAfinar(db: Database.Database, ids: { marca_id: string; persona_id: string }, estilo_id: string, token: unknown): EntradaAfinar {
  const carga = consumirToken<{ estilo_id: string; aspectos: Aspecto[] }>(ACCION, ids.marca_id, token);
  if (carga.estilo_id !== estilo_id) throw new ErrorApiLocal("token_invalido", "El token de confirmación no es válido. Pide otra vista previa.", 400);
  if (afinandoEstilo(db, ids.marca_id, estilo_id)) throw new ErrorApiLocal("afinando", "Ya se está afinando este estilo. Espera a que acabe.", 409, { mensaje_en: "This style is already being fine-tuned. Wait for it to finish." });
  preparar(db, ids.marca_id, estilo_id);
  exigirTope(db, ids.marca_id);
  // Se apunta ya, en el mismo tramo síncrono que la comprobación del tope (como los ganchos y el jugo).
  const gasto = contarLlamada(db, ids, `afinar ${estilo_id}`, "claude_afinar");
  return { estilo_id, aspectos: carga.aspectos, gasto, dominio: { afinar_estilo_id: estilo_id } };
}

/** El trabajo `estilo_afinar`: pide los cambios a Claude, guarda el spec y encola la prueba nueva (que recalcula el parecido). */
export async function ejecutarAfinar(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  e: EntradaAfinar,
): Promise<{ datos: { estilo_id: string; cambiados: string[]; descartados: string[]; prueba_trabajo_id: string } }> {
  let preparado: ReturnType<typeof preparar>;
  try {
    preparado = preparar(db, ids.marca_id, e.estilo_id); // el estilo pudo borrarse mientras esperaba en la cola
  } catch (err) {
    db.prepare("DELETE FROM credito_gasto WHERE id = ?").run(e.gasto); // no llegó a Claude
    throw err;
  }
  let respuesta: Obj;
  try {
    respuesta = await pedirJsonAClaude(db, ids, SITIO_AFINAR, promptAfinar(preparado.spec, { ...preparado.parecido, afinable: e.aspectos }), { timeoutMs: TIEMPO_CLAUDE_MS });
  } catch (err) {
    descontarSiNoLlego(db, e.gasto, err);
    throw err;
  }
  const { carpeta, spec } = preparado;
  const r = aplicarCambios(spec, respuesta.cambios, e.aspectos);
  if (!r.cambiados.length) respuestaInvalida(db, ids, SITIO_AFINAR, `ningún cambio válido: ${JSON.stringify(respuesta).slice(0, 500)}`);
  const ruta = path.join(carpeta, "spec.json");
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(r.spec, null, 2));
  fs.renameSync(temporal, ruta);
  olvidarParecido(carpeta);
  const t = encolarValidacion(db, ids, e.estilo_id);
  return { datos: { estilo_id: e.estilo_id, cambiados: r.cambiados, descartados: r.descartados, prueba_trabajo_id: t.id } };
}
