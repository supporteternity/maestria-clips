// Pide a Claude (la sesión del propio usuario, `claude -p`) una respuesta en JSON. No gasta créditos de la app.
// El ejecutor se puede cambiar en las pruebas (fijarEjecutorIA), como el proveedor de clave en cifrado.ts.
import type Database from "better-sqlite3";
import { ErrorApiLocal } from "./api";
import { registrarError } from "./registro";
import { comprobarClaude } from "@/integraciones/claude/cliente";
import { simulandoPorEntorno } from "@/integraciones/comun/http";
import { ejecutorReal, type Ejecutor } from "@/integraciones/comun/ejecutor";
import { SITIO_APOYO, SITIO_CHAT, respuestaSimuladaApoyo, respuestaSimuladaChat } from "./edicion-chat";
import { tipoSimulado } from "./ganchos-calculos";

const TIEMPO_MAXIMO_MS = 180_000;
let ejecutorInyectado: Ejecutor | null = null;

// ── Simulación (MCLIPS_SIMULAR=1): respuestas por sitio. Las de descripciones y rehacer LEEN el prompt para pasar las
// mismas comprobaciones que una respuesta de verdad (reglas 24 y 25); no se llama a Claude.

/** Texto entre `"""` que sigue a una etiqueta del prompt (p. ej. «Guion actual:»). */
function bloqueTrasEtiqueta(prompt: string, etiqueta: string): string {
  const inicio = prompt.indexOf(`${etiqueta}\n"""\n`);
  if (inicio < 0) return "";
  const desde = inicio + etiqueta.length + 5;
  const fin = prompt.indexOf('\n"""', desde);
  return prompt.slice(desde, fin < 0 ? undefined : fin).trim();
}

const GANCHOS_SIMULADOS = [
  "Esto cambia cómo grabas tus vídeos.",
  "Nadie te cuenta este truco tan simple.",
  "El error que te cuesta seguidores cada día.",
  "Prueba esto antes de tu próximo vídeo.",
];
const GANCHOS_SIMULADOS_EN = [
  "This changes how you film your videos.",
  "Nobody tells you this simple trick.",
  "The mistake that costs you followers daily.",
  "Try this before you film your next video.",
];

/** Decisión 3.6: 5 ganchos simulados distintos de hasta 44 letras (caben en 2 líneas de 22 de Classic), sin signos raros. */
const GANCHOS_VERSIONES = ["Esto cambia cómo grabas", "Nadie te cuenta este truco", "El error que te cuesta", "Prueba esto antes de grabar", "Así dupliqué mis ventas"];
const GANCHOS_VERSIONES_EN = ["This changes how you film", "Nobody tells you this trick", "The mistake that costs you", "Try this before you film", "How I doubled my sales"];

/** FR-009: la simulación escribe en inglés si el prompt lo pide (las líneas «Escribe … en inglés.» de guiones.ts y descripciones.ts). */
const pideIngles = (prompt: string) => /^Escribe .*en inglés\.$/m.test(prompt);

function primeraFraseSimulada(texto: string): { primera: string; resto: string } {
  const t = texto.trim();
  const m = /^(.*?[.!?…])(\s+|$)/s.exec(t);
  const corte = t.search(/\n/);
  if (m && (corte < 0 || m[1].length <= corte)) return { primera: m[1].trim(), resto: t.slice(m[0].length).trim() };
  if (corte >= 0) return { primera: t.slice(0, corte).trim(), resto: t.slice(corte).trim() };
  return { primera: t, resto: "" };
}

/** Rehacer (regla 25): la acción sale de la instrucción del prompt y el texto, del bloque «Guion actual:». */
function rehacerSimulado(prompt: string): Record<string, unknown> {
  const original = bloqueTrasEtiqueta(prompt, "Guion actual:");
  const en = pideIngles(prompt);
  if (prompt.includes("Cambia solo el gancho")) {
    const { primera, resto } = primeraFraseSimulada(original);
    const norma = (x: string) => x.trim().split(/\s+/).join(" ");
    const ganchos = en ? GANCHOS_SIMULADOS_EN : GANCHOS_SIMULADOS;
    const gancho = ganchos.find((g) => norma(g) !== norma(primera)) ?? ganchos[0];
    return { texto: [gancho, resto].filter(Boolean).join(" ") };
  }
  if (prompt.includes("Acorta el guion")) {
    // Con 3 frases o más, se queda con la primera y la última (gancho y CTA); si no, recorta palabras.
    const frases = original.split(/(?<=[.!?…])\s+/).filter(Boolean);
    if (frases.length >= 3) return { texto: `${frases[0]} ${frases[frases.length - 1]}` };
    const palabras = original.split(/\s+/).filter(Boolean);
    const quedan = Math.max(1, Math.min(palabras.length - 1, Math.ceil(palabras.length * 0.7)));
    const texto = palabras.slice(0, quedan).join(" ").replace(/[,;:]$/, "");
    return { texto: /[.!?…»]$/.test(texto) ? texto : `${texto}.` };
  }
  // Reforzar la llamada a la acción: se añade una frase nueva al final, así el texto siempre cambia.
  const [cta1, cta2] = en
    ? ["Comment WANT now and I will send you the free guide today.", "Message me GUIDE today and I will send it for free."]
    : ["Comenta «quiero» ahora y te envío la guía gratis hoy mismo.", "Escríbeme «guía» hoy y te la mando gratis."];
  const cta = original.includes(cta1) ? cta2 : cta1;
  return { texto: `${original} ${cta}`.trim() };
}

/** Descripciones (regla 24): una entrada por cada versión de la lista «Versiones (id: formato):» del prompt. */
function descripcionesSimuladas(prompt: string): Record<string, unknown> {
  const desde = prompt.indexOf("Versiones (id: formato):\n");
  const lineas = desde < 0 ? [] : prompt.slice(desde).split("\n").slice(1);
  const versiones: { id: string; formato: string }[] = [];
  for (const l of lineas) {
    const m = /^- (\S+): (\S+)$/.exec(l.trim());
    if (!m) break;
    versiones.push({ id: m[1], formato: m[2] });
  }
  const tema = /^Tema: (.*)$/m.exec(prompt)?.[1]?.trim();
  const en = pideIngles(prompt);
  const sobre = tema && !tema.startsWith("(") ? (en ? ` about ${tema}` : ` sobre ${tema}`) : "";
  const ganchos = en ? GANCHOS_SIMULADOS_EN : GANCHOS_SIMULADOS;
  // Informe 32 §9, hallazgo 1: si el prompt impone la palabra del cierre, la simulación la pide tal cual.
  const palabra = /palabra exacta «([^»]+)»/.exec(prompt)?.[1];
  return {
    hashtags: ["#maestria", "#reels", "#contenido", "#marca_personal", "#simulacion"],
    versiones: versiones.map((v, i) => ({
      id: v.id,
      gancho: `${ganchos[i % ganchos.length].replace(/[.!?…]$/, "")}`,
      descripcion: en
        ? `Simulated caption for version ${i + 1}${sobre}. Comment ${palabra ?? "WANT"} and I will send you the guide.`
        : `Descripción simulada de la versión ${i + 1}${sobre}. Comenta «${palabra ?? "quiero"}» y te envío la guía.`,
    })),
  };
}

const RESPUESTAS_SIMULADAS: Record<string, (prompt: string) => Record<string, unknown>> = {
  // Estilo desde un enlace (diseño 2026-12-13): un spec válido para reelkit y un análisis de ejemplo (no mira el Reel).
  "estilos.enlace": () => ({
    spec: {
      _nota: "Estilo simulado (MCLIPS_SIMULAR=1): no se ha mirado ningún Reel.",
      brand: { accent: "#F5A524", good: "#16A34A", bad: "#E5322D", ink: "#111111" },
      captions: { max_words: 2, highlight: [], green: [], join_next: [], no_break_after: ["comenta"], break_before: [] },
      presenter: { auto: { every: 2, zoom: 1.15 } },
      scenes: [],
      cta: { desde_el_final: 4, t: 0, keyword: "PALABRA", label: "Comenta:", box_at: 0.4, type_at: 1.0, dm_at: 1.6, dm_text: "y te mando el link por DM" },
      audio: { sfx_gain: 0.6, sfx: "propios", whoosh: true, pop: true, impact: true, riser: false },
      look: {
        font: "Montserrat",
        caption: { size: 80, weight: 900, upper: true, color: "white", hl: "text", stroke: 6, shadow: "hard", y: 1000, lines: 1, anim: "pop" },
        video: { contrast: 1.1, saturation: 1.1, brightness: 1, gradient: 0.5, vignette: 0.2, grain: 0 },
      },
      transitions: { kinds: ["whip", "flash"], intro: "zoom_blur", every: 2 },
      hook: { words: 5, dur: 2, style: "box", y: 420 },
      graficos: { cada_s: 6, tipos: ["icono", "nota", "versus"] },
      broll: { cada_s: 5, fuentes: ["stock", "bruto"] },
    },
    analisis: {
      copiado: [
        { que: "Subtítulos de 2 palabras en mayúsculas, blancos con borde negro (simulado)", tiempo_s: 0.5 },
        { que: "Palabras clave en el color de acento (simulado)", tiempo_s: 1.2 },
        { que: "Barrido y fogonazo de luz entre planos, con whoosh (simulado)", tiempo_s: 3.0 },
        { que: "Título de gancho con las primeras palabras (simulado)", tiempo_s: 0.2 },
        { que: "Cierre «Comenta: PALABRA» en los últimos 4 s (simulado)", tiempo_s: null },
      ],
      aproximado: [{ que: "Letra gruesa de palo (simulado)", como: "Montserrat 900, la más parecida de las que trae el editor", tiempo_s: 0.5 }],
      no_copiado: [{ que: "B-roll de la ciudad (simulado)", por_que: "es material del vídeo original", tiempo_s: 6.0 }],
    },
  }),
  // Fase 7 · R8 «Afinar»: un cambio pequeño por cada ruta que el prompt deja tocar (aplicarCambios descarta los que no valgan).
  "estilos.afinar": (prompt) => {
    const rutas = (prompt.match(/Cambia SOLO estas rutas \(o claves dentro de ellas\): ([^\n]+)\./)?.[1] ?? "").split(", ");
    const propuestos: Record<string, unknown> = {
      transitions: { kinds: ["whip", "flash"], every: 2 },
      "ritmo.plano_medio_s": 1.5,
      "captions.max_words": 2,
      "look.video.contrast": 1.05,
      "audio.sfx_gain": 0.5,
      "presenter.auto": { every: 2, zoom: 1.12 },
    };
    const cambios = Object.fromEntries(Object.entries(propuestos).filter(([r]) => rutas.some((p) => r === p || r.startsWith(`${p}.`))));
    return { cambios, por_que: "Simulación (MCLIPS_SIMULAR=1): cambios de ejemplo, no se ha llamado a Claude." };
  },
  // Diseño 2026-12-14 graficos-animados: un icono y una nota sobre palabras reales de la transcripción del prompt.
  "estilos.graficos": (prompt) => {
    const palabras = [...prompt.matchAll(/\[(\d+(?:\.\d+)?)\] (\S+)/g)].map((m) => ({ t: Number(m[1]), texto: m[2].replace(/[.,;:¿?¡!]/g, "") }));
    const tipos = new Set([...prompt.matchAll(/^- (\w+): /gm)].map((m) => m[1]));
    const fin = palabras.length ? palabras[palabras.length - 1].t : 0;
    const en = (t: number) => palabras.find((p) => p.t >= t && p.texto) ?? null;
    const graficos: Record<string, unknown>[] = [];
    const a = en(2.5);
    if (a && tipos.has("icono") && a.t < fin - 5) graficos.push({ tipo: "icono", t: a.t, dur: 2, emoji: "🔥", texto: a.texto.slice(0, 24) });
    const b = en(Math.max(6, fin / 2));
    if (b && tipos.has("nota") && b.t < fin - 5) graficos.push({ tipo: "nota", t: b.t, dur: 3, titulo: "La clave (simulado)", texto: palabras.filter((p) => p.t >= b.t).slice(0, 6).map((p) => p.texto).join(" ").slice(0, 90) });
    return { graficos };
  },
  // Diseño 2026-12-14 broll: un plano de stock sobre una palabra real de la transcripción del prompt.
  "estilos.broll": (prompt) => {
    const palabras = [...prompt.matchAll(/\[(\d+(?:\.\d+)?)\] (\S+)/g)].map((m) => Number(m[1]));
    const fin = palabras.length ? palabras[palabras.length - 1] : 0;
    const t = palabras.find((x) => x >= Math.max(4, fin / 3));
    return { broll: t !== undefined && t < fin - 5 && /- stock:/.test(prompt) ? [{ t, dur: 1.5, fuente: "stock", buscar: "city night skyline" }] : [] };
  },
  "POST /api/estructuras": (prompt) =>
    pideIngles(prompt)
      ? {
          nombre: "Common mistake hook (simulated)",
          pasos: [
            { tipo: "gancho", resumen: "Claims that almost everyone makes a mistake." },
            { tipo: "desarrollo", resumen: "Explains the mistake with an example." },
            { tipo: "cta", resumen: "Asks viewers to comment a word." },
          ],
          tema_sugerido: "The mistake your clients make (simulated)",
        }
      : {
          nombre: "Gancho de error común (simulada)",
          pasos: [
            { tipo: "gancho", resumen: "Afirma que casi todos cometen un error." },
            { tipo: "desarrollo", resumen: "Explica el error con un ejemplo." },
            { tipo: "cta", resumen: "Invita a comentar una palabra." },
          ],
          tema_sugerido: "El error que cometen tus clientes (simulado)",
        },
  "POST /api/guiones": (prompt) => {
    const texto = pideIngles(prompt)
      ? "Simulated script: most people film badly without noticing. Here are three tips to film better. Comment BETTER and I will send it to you."
      : "Guion simulado: casi todos graban mal sin darse cuenta. Aquí tienes tres consejos para grabar mejor. Comenta «mejor» y te lo envío.";
    // Competencia (diseño 2026-12-18 §7.3): con un gancho fijado, el guion empieza por él, como pide el prompt.
    const gancho = /^Usa como primera frase del paso gancho, tal cual: «(.+)»$/m.exec(prompt)?.[1];
    return { texto: gancho ? `${gancho} ${texto}` : texto };
  },
  // Gancho adaptado desde la competencia (diseño 2026-12-18 §7.2; SITIO_GANCHO_ADAPTADO): sin cifras, 4–9 palabras.
  "competencia.gancho_adaptado": (prompt) => ({
    gancho: pideIngles(prompt) ? "Nobody tells you this simple trick" : "Nadie te cuenta este truco tan simple",
    tipo: tipoSimulado(prompt).tipo,
  }),
  "POST /api/guiones/:id/rehacer": rehacerSimulado,
  "POST /api/clips/:id/descripciones": descripcionesSimuladas,
  // «Sacar todo el jugo» (tanda 3 §16; SITIO_JUGO de jugo.ts): respuestas que pasan la validación de cada parte.
  "jugo.textos": (prompt) => ({
    textos: Object.fromEntries(
      (["instagram", "tiktok", "youtube", "facebook"] as const)
        .filter((red) => prompt.includes(`Redes: `) && prompt.split("Redes: ")[1].split("\n")[0].includes(red))
        .map((red) => [red, red === "instagram"
          ? { gancho: "Texto simulado para vender más", texto: "Texto simulado para Instagram.\n\n#ventas #tiendas #negocio #clientes #mentoria" }
          : red === "youtube" ? { titulo: "Título simulado", texto: "Descripción simulada para YouTube." } : { texto: `Texto simulado para ${red}.` }]),
    ),
  }),
  "jugo.guiones": () => ({
    guiones: [
      { angulo: "parte 2", texto: "Guion simulado: la segunda parte de lo que contaste." },
      { angulo: "lo contrario", texto: "Guion simulado: qué pasa si haces justo lo contrario." },
      { angulo: "el error común", texto: "Guion simulado: el error que casi todos cometen." },
    ],
  }),
  "jugo.carrusel": (prompt) => {
    const palabra = /dice exactamente la palabra «([^»]+)»/.exec(prompt)?.[1] ?? "GUIA";
    return { titulo: "Carrusel simulado", guion: [1, 2, 3, 4, 5].map((n) => `SLIDE ${n}\n${n === 5 ? `Comenta ${palabra}` : `Idea simulada ${n}.`}`).join("\n\n") };
  },
  // FR-043 (regla 46): páginas oficiales de ejemplo (no se abre nada: el navegador tampoco se usa en simulación).
  "POST /api/clips/:id/paginas": () => ({
    menciones: [
      { nombre: "Producto de ejemplo", url: "https://www.ejemplo.com/precios", frase: "El plan básico cuesta 5 euros al mes." },
      { nombre: "Herramienta de ejemplo", url: "https://www.ejemplo.org/", frase: "Es gratis para siempre." },
    ],
  }),
  "paginas.comparar": (prompt) => ({
    paginas: [
      { id: "p1", contradice: true, explicacion: pideIngles(prompt) ? "Simulated: the page says the basic plan costs 9 euros a month, not 5." : "Simulada: la página dice que el plan básico cuesta 9 euros al mes, no 5." },
      { id: "p2", contradice: false, explicacion: pideIngles(prompt) ? "Simulated: it matches the page." : "Simulada: coincide con la página." },
    ],
  }),
  // Ganchos que aprenden (decisión 3.6; SITIO_GANCHOS_IA de ganchos-aprenden.ts): 5 ganchos cortos que caben en Classic.
  "versiones.ganchos": (prompt) => ({ ganchos: pideIngles(prompt) ? GANCHOS_VERSIONES_EN : GANCHOS_VERSIONES }),
  // Etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho; SITIO_GANCHOS de ganchos.ts): el tipo, por palabras del texto.
  "ganchos.etiquetar": tipoSimulado,
  // Chat de edición (Versiones v2, diseño 2026-12-13 §8): respuestas grabadas por palabras clave del pedido.
  [SITIO_CHAT]: respuestaSimuladaChat,
  [SITIO_APOYO]: respuestaSimuladaApoyo,
};

/** Solo para pruebas: cambia el ejecutor de `claude`. `null` lo devuelve al real. */
export function fijarEjecutorIA(e: Ejecutor | null): void {
  ejecutorInyectado = e;
}

/** Saca un objeto JSON de la salida de Claude: tal cual, dentro de un bloque ``` o entre la primera { y la última }. */
function extraerJson(salida: string): Record<string, unknown> | null {
  const candidatos: string[] = [salida.trim()];
  const bloque = /```(?:json)?\s*([\s\S]*?)```/i.exec(salida);
  if (bloque) candidatos.push(bloque[1].trim());
  const a = salida.indexOf("{"), b = salida.lastIndexOf("}");
  if (a >= 0 && b > a) candidatos.push(salida.slice(a, b + 1));
  for (const c of candidatos) {
    try {
      const v = JSON.parse(c);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      /* se prueba con el siguiente */
    }
  }
  return null;
}

// Avisos de `claude -p` que no son una respuesta: cuota agotada y sesión caducada o no válida.
const CUOTA_AGOTADA = /usage limit|limit reached|rate limit|quota|hit your (?:\w+ )?limit|out of (extra )?usage|credit balance is too low/i;
const SESION_CADUCADA = /invalid api key|please run \/login|oauth token (has )?expired|token (has )?expired|not logged in|authentication[_ ]error|unauthorized|401/i;
const COMO_CONECTAR = "claude auth login --claudeai";
// FR-045 (regla 22): avisos de `claude -p` sin red. Sacados de claude CLI 2.1.x («API Error: Connection error.», «Unable to
// connect to API (ECONNREFUSED)», «… Check your internet connection», «This appears to be a network issue…») y de los
// errores de Node (getaddrinfo ENOTFOUND / EAI_AGAIN, connect ECONNREFUSED / ETIMEDOUT, ENETUNREACH).
const SIN_RED = /connection error|unable to connect to api|internet connection|network (?:error|issue)|network is unreachable|getaddrinfo|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENETUNREACH/i;

/** Primera línea del aviso de Claude, corta, para enseñarla tal cual. */
const avisoCorto = (texto: string) => (texto.split("\n").map((l) => l.trim()).find(Boolean) ?? "").slice(0, 200);

/** 409 `claude_no_conectado` si Claude no está instalado o sin sesión (no llama al modelo). En simulación no mira nada. */
export async function exigirClaude(): Promise<void> {
  if (!ejecutorInyectado && simulandoPorEntorno()) return;
  const estado = await comprobarClaude({ ejecutor: ejecutorInyectado ?? ejecutorReal, simular: false });
  if (!estado.conectado) {
    const m = estado.instalado ? estado.mensaje : `${estado.mensaje} Después conéctalo con: ${estado.como_conectar}`;
    throw new ErrorApiLocal("claude_no_conectado", m, 409, { mensaje_en: `Claude is not ready (not installed or not signed in). Connect it with: ${estado.como_conectar}` });
  }
}

const lineaJson = (l: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(l);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const textoDelDelta = (o: Record<string, unknown> | null): string => {
  const ev = o?.type === "stream_event" ? (o.event as { type?: string; delta?: { type?: string; text?: unknown } } | undefined) : undefined;
  return ev?.type === "content_block_delta" && ev.delta?.type === "text_delta" && typeof ev.delta.text === "string" ? ev.delta.text : "";
};

/** Lee la salida stream-json de `claude -p` por trozos (cortados donde sea) y avisa con el texto acumulado. */
function lectorStreamJson(alTexto: (acumulado: string) => void): (trozo: string) => void {
  let resto = "";
  let texto = "";
  return (trozo) => {
    const lineas = (resto + trozo).split("\n");
    resto = lineas.pop() ?? "";
    for (const l of lineas) {
      const t = textoDelDelta(lineaJson(l));
      if (t) alTexto((texto += t));
    }
  };
}

/** El texto final de una salida stream-json: el de la línea `result` (y si es un error) o, sin ella, el de los trozos. */
function resultadoStreamJson(salida: string): { texto: string; error: boolean } {
  let trozos = "";
  for (const l of salida.split("\n")) {
    const o = lineaJson(l);
    if (o?.type === "result") return { texto: typeof o.result === "string" ? o.result : "", error: o.is_error === true };
    trozos += textoDelDelta(o);
  }
  return { texto: trozos, error: false };
}

/** Herramientas de Claude que se pueden pedir. FR-043 (regla 46): WebSearch, para buscar páginas oficiales. Estilo desde un
 *  enlace (diseño 2026-12-13): Read, para mirar los fotogramas del Reel, solo dentro de las `carpetas` que se le abren. */
export type HerramientaClaude = "WebSearch" | "Read";

/**
 * Comprueba que Claude tiene sesión, le pasa el prompt (sin herramientas salvo las pedidas, sin guardar sesión) y devuelve
 * el JSON que contesta. 409 `claude_no_conectado` si no está listo; 502 `respuesta_invalida` (y error en Logs) si falla o
 * no devuelve un JSON.
 */
export async function pedirJsonAClaude(
  db: Database.Database,
  ids: { marca_id: string; persona_id: string },
  sitio: string,
  prompt: string,
  opciones: { herramientas?: HerramientaClaude[]; timeoutMs?: number; carpetas?: string[]; alTexto?: (acumulado: string) => void } = {},
): Promise<Record<string, unknown>> {
  if (!ejecutorInyectado && simulandoPorEntorno()) {
    // Simulación: respuestas grabadas por sitio, como las demás integraciones; no se llama a Claude de verdad.
    const simulada = RESPUESTAS_SIMULADAS[sitio];
    if (!simulada) throw new ErrorApiLocal("claude_no_conectado", "Estás en modo simulación: no se llama a Claude de verdad.", 409);
    const r = simulada(prompt);
    opciones.alTexto?.(JSON.stringify(r));
    return r;
  }
  const ejecutor = ejecutorInyectado ?? ejecutorReal;
  await exigirClaude();
  const herramientas = (opciones.herramientas ?? []).join(",");
  // Con herramientas: solo esas (--tools) y permitidas sin preguntar (--allowedTools), porque -p no puede preguntar.
  // Con carpetas: --add-dir para cada una (Read solo puede leer ahí y en la carpeta de trabajo).
  const carpetas = (opciones.carpetas ?? []).flatMap((c) => ["--add-dir", c]);
  // En vivo (alTexto): stream-json con mensajes parciales; con --print, la CLI exige --verbose para stream-json (2.1.353).
  const alTexto = opciones.alTexto;
  const enVivo = alTexto ? ["--output-format", "stream-json", "--verbose", "--include-partial-messages"] : [];
  const args = ["-p", prompt, "--tools", herramientas, ...(herramientas ? ["--allowedTools", herramientas] : []), ...carpetas, "--no-session-persistence", ...enVivo];
  const lector = alTexto ? lectorStreamJson(alTexto) : null;
  const r = await ejecutor("claude", args, { timeoutMs: opciones.timeoutMs ?? TIEMPO_MAXIMO_MS, ...(lector ? { maxBuffer: 16 * 1024 * 1024, alStdout: lector } : {}) });
  // `causa`: la cuota y el tiempo agotado siguen siendo `respuesta_invalida` para las pantallas, pero el jugo no los reintenta.
  const invalida = (mensaje: string, detalle: string, causa?: "cuota_claude" | "tiempo_agotado"): never => {
    registrarError(db, { ...ids, sitio, texto: `respuesta_invalida: ${detalle}`.slice(0, 2000) });
    throw Object.assign(new ErrorApiLocal("respuesta_invalida", mensaje, 502), causa ? { causa } : {});
  };
  if (r.fallo === "tiempo") return invalida("Claude tardó demasiado en responder. Inténtalo otra vez.", "tiempo agotado", "tiempo_agotado");
  // La respuesta va en stdout; stderr solo trae avisos (con un ejecutor sin separar, se usa la salida entera).
  const crudo = r.stdout ?? r.salida;
  const final = lector ? resultadoStreamJson(crudo) : { texto: crudo, error: false };
  const stdout = final.texto;
  const json = !r.fallo && r.codigo === 0 && !final.error ? extraerJson(stdout) : null;
  if (json) return json;
  // Sin JSON: ¿es un aviso de cuota o de sesión? Puede llegar por stdout o stderr y con código 0 o distinto de 0.
  const todo = [lector ? stdout : r.stdout, r.stderr].filter((x) => x !== undefined).join("\n").trim() || r.salida;
  if (SESION_CADUCADA.test(todo)) {
    throw new ErrorApiLocal("claude_no_conectado", `La sesión de Claude ha caducado o no es válida. Vuelve a conectarlo con: ${COMO_CONECTAR}`, 409);
  }
  if (SIN_RED.test(todo)) {
    registrarError(db, { ...ids, sitio, texto: `sin_conexion: ${todo.slice(0, 300)}` });
    throw new ErrorApiLocal("sin_conexion", "Sin conexión a internet: no se pudo conectar con Claude. Revisa la conexión y pulsa Reintentar.", 503, {
      mensaje_en: "No internet connection: could not connect to Claude. Check your connection and press Try again.",
    });
  }
  if (CUOTA_AGOTADA.test(todo)) {
    const aviso = avisoCorto(todo);
    return invalida(
      `Has agotado la cuota de uso de tu cuenta de Claude por ahora. Espera a que se renueve y vuelve a intentarlo${aviso ? ` (Claude dice: «${aviso}»)` : ""}.`,
      `cuota agotada: ${todo.slice(0, 300)}`,
      "cuota_claude",
    );
  }
  if (r.fallo || r.codigo !== 0 || final.error) return invalida("Claude no pudo responder. Inténtalo otra vez.", `código ${r.codigo ?? r.fallo}: ${todo.slice(0, 300)}`);
  // Con el final y la longitud se distingue una respuesta cortada de una mal formada (T15).
  return invalida("Claude no devolvió una respuesta que se pueda usar. Inténtalo otra vez.", `no es JSON (${stdout.length} caracteres): ${stdout.slice(0, 300)} … ${stdout.slice(-600)}`);
}

/** Para las rutas: error 502 con el mismo formato cuando el JSON llega pero no tiene la forma pedida. */
export function respuestaInvalida(db: Database.Database, ids: { marca_id: string; persona_id: string }, sitio: string, detalle: string): never {
  registrarError(db, { ...ids, sitio, texto: `respuesta_invalida: ${detalle}` });
  throw new ErrorApiLocal("respuesta_invalida", "Claude no devolvió una respuesta que se pueda usar. Inténtalo otra vez.", 502);
}
