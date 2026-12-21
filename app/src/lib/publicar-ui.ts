// Lógica pura de las pantallas Publicar y Métricas (zona C). Sin navegador, para poder probarla en entorno node.
import { minutosSegundos } from "./pantallas-b";
import { localDe } from "./formato-graficos";

/** Número de una métrica para mostrar; null (Zernio no lo da) → null, para que la pantalla ponga «no disponible».
 *  Miles también en 4 cifras («9.477»), como la regla común de lib/formato-graficos (en es-ES, toLocaleString no agrupa 4 cifras). */
export function formatoMetrica(n: number | null | undefined, idioma: string): string | null {
  if (n === null || n === undefined || !Number.isFinite(n)) return null;
  return n.toLocaleString(localDe(idioma), { useGrouping: "always" } as Intl.NumberFormatOptions);
}

/** La retención llega como fracción (0–1) o porcentaje; se muestra siempre en %. null = no disponible. */
export function formatoRetencion(r: number | null | undefined, idioma: string): string | null {
  if (r === null || r === undefined || !Number.isFinite(r)) return null;
  const pct = r <= 1 ? r * 100 : r;
  return `${pct.toLocaleString(idioma === "en" ? "en-GB" : "es-ES", { maximumFractionDigits: 1 })} %`;
}

/** ¿Sigue valiendo el token de la vista previa? (caduca a los 10 min; el servidor es quien manda, esto solo evita un clic inútil). */
export function vistaVigente(caduca_en: string, ahora: number = Date.now()): boolean {
  const t = new Date(caduca_en).getTime();
  return Number.isFinite(t) && t > ahora;
}

/** El botón de confirmar solo existe si hay vista previa vigente y nada ha cambiado desde que se pidió. */
export function puedeConfirmar(vista: { caduca_en: string } | null, pedidoVista: string | null, pedidoActual: string, ahora: number = Date.now()): boolean {
  return !!vista && pedidoVista === pedidoActual && vistaVigente(vista.caduca_en, ahora);
}

/** Lo que pide la pantalla Publicar. `carrusel_id` (C7): si lo hay, se publica ese carrusel y no la versión. */
export interface PedidoPantalla { version_id: string; carrusel_id?: string; cuenta_social_id: string; tipo: string; texto: string; programada_para: string; usar_jugo?: boolean }

/** Clave estable del pedido: si cambia la cuenta, la versión (o el carrusel), el texto, el tipo o la fecha, la vista previa ya no vale. */
export function clavePedido(p: PedidoPantalla): string {
  const k: unknown[] = [p.version_id.trim(), p.cuenta_social_id, p.tipo, p.texto.trim(), p.programada_para];
  if (p.usar_jugo) k.push("jugo");
  return JSON.stringify(p.carrusel_id?.trim() ? [...k, p.carrusel_id.trim()] : k);
}

/** Cuerpo de POST /api/publicaciones/vista-previa: el tipo elegido; texto y hora solo si hay (R3-11: Reel normal).
 *  C7: con carrusel va `carrusel_id` y nunca `version_id` (los dos a la vez son 400). */
export function cuerpoVistaPrevia(p: PedidoPantalla): Record<string, string> {
  const carrusel = p.carrusel_id?.trim();
  const cuerpo: Record<string, string> = carrusel
    ? { carrusel_id: carrusel, cuenta_social_id: p.cuenta_social_id, tipo: p.tipo }
    : { version_id: p.version_id.trim(), cuenta_social_id: p.cuenta_social_id, tipo: p.tipo };
  if (p.texto.trim()) cuerpo.texto = p.texto.trim();
  if (p.programada_para) cuerpo.programada_para = p.programada_para;
  // Tanda 3 §16: el texto del jugo solo si no hay texto escrito (el escrito manda) y es un vídeo.
  if (p.usar_jugo && !carrusel && !p.texto.trim()) cuerpo.usar_jugo = "1";
  return cuerpo;
}

/** Estado que se enseña en «Publicaciones recientes»: un Reel borrado en Instagram (retirada_en) manda sobre «publicada». */
export function estadoVisible(p: { estado: string; retirada_en?: string | null }): { clave: string; chip: "ok" | "mal" | "aviso" | "gris" } {
  if (p.retirada_en) return { clave: "c.pub_estado_retirada", chip: "gris" };
  return { clave: `c.pub_estado_${p.estado}`, chip: p.estado === "publicada" ? "ok" : p.estado === "fallida" ? "mal" : "aviso" };
}

/**
 * Mejoras 19-dic: el tipo con el que arranca Publicar. Manda ?tipo= (trial|normal); si no, el último que usó la cuenta;
 * si no, normal cuando se sabe que tiene menos de 200 seguidores (Instagram no deja Trial Reels) y trial en otro caso.
 */
export function tipoInicial(o: { url: string | null; ultimo?: string | null; seguidores?: number | null }): "trial" | "normal" {
  for (const v of [o.url, o.ultimo]) if (v === "trial" || v === "normal") return v;
  return o.seguidores != null && o.seguidores < 200 ? "normal" : "trial";
}

/** Instagram admite hasta 30 hashtags en el caption; con más, avisamos. */
export const MAX_HASHTAGS = 30;
export const contarHashtags = (texto: string): number => texto.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;

/** La hora de una programada (pendiente con hora y sin error: no dudosa); null si no lo es. */
export function programadaPara(p: { estado: string; publicada_en: string | null; reintentable: boolean }): string | null {
  return p.estado === "pendiente" && p.publicada_en && !p.reintentable ? p.publicada_en : null;
}

/** Enlace de Versiones a Publicar: lleva la versión y su clip, para que Publicar arranque con los dos elegidos. */
export function enlacePublicar(versionId: string, clipId: string): string {
  return `/publicar?version=${encodeURIComponent(versionId)}&clip=${encodeURIComponent(clipId)}`;
}

/** C7: enlace de Carruseles a Publicar con ese carrusel cerrado elegido. */
export function enlacePublicarCarrusel(carruselId: string): string {
  return `/publicar?carrusel=${encodeURIComponent(carruselId)}`;
}

/** Lo que Publicar tiene elegido al entrar, sacado de ?version=, ?clip= y (C7) ?carrusel=. */
export function seleccionInicial(params: { get(clave: string): string | null }): { versionId: string; clipId: string; carruselId: string } {
  return { versionId: params.get("version") ?? "", clipId: params.get("clip") ?? "", carruselId: params.get("carrusel") ?? "" };
}

const FORMATOS_CONOCIDOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];

/** Cómo se nombra una versión en Publicar: «2 · Vertical completo», con el mismo número y nombre que en Versiones. */
export function etiquetaVersion(formato: string, indice: number, traducir: (clave: string) => string): string {
  const nombre = FORMATOS_CONOCIDOS.includes(formato) ? traducir(`b.ver.formato_${formato}`) : formato || "—";
  return `${indice + 1} · ${nombre}`;
}

/** Cómo se nombra un clip en Publicar: «Clip 1 · 0:00–0:30» (número de orden y tiempos, como en Vídeos). */
export function etiquetaClip(clip: { inicio_s: number; fin_s: number; puntuacion?: number | null }, indice: number, palabraEditado?: string, numeroEdicion?: number): string {
  const base = `Clip ${indice + 1} · ${minutosSegundos(clip.inicio_s)}–${minutosSegundos(clip.fin_s)}`;
  // El clip que sale de editar con un estilo no tiene puntuación (pipeline.ts): se marca para no confundirlo con el original;
  // si su tramo tiene varias ediciones, con su número (numerosDeEdicion).
  if (!palabraEditado || clip.puntuacion !== null) return base;
  return `${base} · ${numeroEdicion ? `${palabraEditado} ${numeroEdicion}` : palabraEditado}`;
}

/** La cuenta con la que se publica: la elegida si sigue activa; si no hay ninguna elegida y solo hay una activa, esa
 *  (hallazgo 8 del recorrido del 12-dic). */
export function cuentaElegida(cuentaId: string, activas: { id: string }[]): string {
  if (cuentaId && activas.some((c) => c.id === cuentaId)) return cuentaId;
  return activas.length === 1 ? activas[0].id : "";
}

/** Dirección del mp4 de una versión (GET /api/versiones/:id/video, regla 18), para verlo en la vista previa. */
export function urlVideoVersion(versionId: string): string {
  return `/api/versiones/${encodeURIComponent(versionId.trim())}/video`;
}

/**
 * Enlace antiguo con solo ?version=: busca su clip mirando las versiones de cada clip (GET /api/clips/:id/versiones, regla 17).
 * `leerVersiones` da los ids de las versiones del clip, o null si falla (ese clip se salta). Para en cuanto lo encuentra.
 */
export async function buscarClipDeVersion(
  versionId: string,
  clips: { id: string }[],
  leerVersiones: (clipId: string) => Promise<string[] | null>,
): Promise<string | null> {
  const v = versionId.trim();
  if (!v) return null;
  for (const c of clips) {
    const ids = await leerVersiones(c.id);
    if (ids?.includes(v)) return c.id;
  }
  return null;
}

/** Texto de la opción de reserva del selector de versión (una ?version= cuyo clip no está elegido): nunca el id. */
export function etiquetaVersionReserva(buscando: boolean, traducir: (clave: string) => string): string {
  return traducir(buscando ? "p.pub_version_enlace_buscando" : "p.pub_version_enlace");
}

/** Respuesta de GET /api/ganadores (calcularGanadores en lib/metricas.ts). */
export interface DatosGanadores {
  /** `publicaciones` (regla 44, FR-032): todas las del mismo vídeo; puede faltar en datos viejos. */
  ganadores: { publicacion_id: string | null; huella_dhash: string; motivo: "p80" | "manual"; vistas: number | null; pegando: boolean; publicaciones?: string[] }[];
  p80: Record<string, number>;
  aviso: string | null;
  /** Regla 32: el mismo aviso en inglés (null cuando aviso es null). */
  aviso_en?: string | null;
  pegando: string[];
  /** Regla 31: más de este número de vistas en sus primeras 24 h = «pegando». */
  umbral_pegando?: number;
}

/** ¿Es ganadora esta publicación (y por qué) y va «pegando»? Sin datos de ganadores, ni una cosa ni otra. */
export function marcasPublicacion(publicacionId: string, datos: DatosGanadores | null): { ganador: "p80" | "manual" | null; pegando: boolean } {
  if (!datos) return { ganador: null, pegando: false };
  const propios = datos.ganadores.filter((g) => g.publicacion_id === publicacionId || g.publicaciones?.includes(publicacionId));
  const ganador = propios.some((g) => g.motivo === "p80") ? "p80" : propios.length > 0 ? "manual" : null;
  return { ganador, pegando: datos.pegando.includes(publicacionId) || propios.some((g) => g.pegando) };
}

/** Lecturas que llevan el botón «Marcar como ganador»: la primera (la más reciente) de cada publicación que aún no gana. */
export function filasConBotonGanador(filas: { id: string; publicacion_id: string }[], datos: DatosGanadores | null): Set<string> {
  const vistas = new Set<string>();
  const conBoton = new Set<string>();
  for (const f of filas) {
    if (vistas.has(f.publicacion_id)) continue;
    vistas.add(f.publicacion_id);
    if (marcasPublicacion(f.publicacion_id, datos).ganador === null) conBoton.add(f.id);
  }
  return conBoton;
}

// ── P3: reintento (FR-028b), textos en inglés (regla 32), umbral de «pegando» (regla 31) y enlace a una versión que no existe ──

/** El texto del servidor en el idioma de la interfaz: el `…_en` en inglés si llega; si no, el de siempre (regla 32). */
export function textoIdioma(es: string | null, en: string | null | undefined, idioma: string): string | null {
  return idioma === "en" && typeof en === "string" && en ? en : es;
}

/** Clave del pedido de un reintento: la vista previa de un reintento solo vale para ese reintento, nunca para el formulario. */
export function claveReintento(publicacionId: string): string {
  return JSON.stringify(["reintento", publicacionId]);
}

/** ¿Lleva botón de reintento? Solo fallidas o dudosas que el servidor da por reintentables (no las que se están enviando). */
export function ofreceReintento(p: { estado: string; reintentable: boolean }): boolean {
  return p.reintentable && (p.estado === "fallida" || p.estado === "pendiente");
}

export const UMBRAL_MINIMO = 100;
export const UMBRAL_MAXIMO = 10_000_000;

/** Umbral escrito por la persona: entero de 100 a 10.000.000; admite puntos o espacios de miles. Cualquier otra cosa, null. */
export function leerUmbral(texto: string): number | null {
  const limpio = texto.trim().replace(/[.\s\u00a0\u202f]/g, "");
  if (!/^\d+$/.test(limpio)) return null;
  const n = Number(limpio);
  return Number.isSafeInteger(n) && n >= UMBRAL_MINIMO && n <= UMBRAL_MAXIMO ? n : null;
}

/**
 * ¿La versión del enlace (?version=) no existe? Solo se sabe cuando ya están los clips y, o bien se buscó su clip y no apareció,
 * o bien el clip elegido ya tiene sus versiones cargadas y no la incluye. Si la persona ya eligió otra versión, no aplica.
 */
export function enlaceVersionRoto(a: {
  versionEnlace: string;
  versionId: string;
  buscando: boolean;
  clips: { id: string }[] | "cargando" | "fallo";
  clipId: string;
  versiones: { id: string }[] | "cargando" | "fallo" | null;
}): boolean {
  if (!a.versionEnlace || a.versionId !== a.versionEnlace || a.buscando || !Array.isArray(a.clips)) return false;
  if (!a.clipId || !a.clips.some((c) => c.id === a.clipId)) return true; // sin clip, o con un ?clip= que tampoco existe
  return Array.isArray(a.versiones) && !a.versiones.some((v) => v.id === a.versionEnlace);
}

// ── N6: «Programar a esa hora» (FR-031, Historia 3 esc. 3) y avisos en inglés (regla 36) ──

const MINUTOS_ENTRE_SUBIDAS = 30;

/**
 * Primera hora válida para la cuenta cuando la vista previa da 409 `regla_30_minutos`: a partir de `desde` (ahora o la hora
 * pedida), la subida que choca + 30 min, saltando las que vengan detrás, redondeada al minuto siguiente (el campo no lleva
 * segundos). Cuenta lo mismo que el servidor: publicadas y pendientes de esa cuenta, con `publicada_en` o, si no, `creado_en`.
 * Sin conflicto, null. Las otras reglas (4 días, 10 al día) las vuelve a mirar la vista previa.
 */
export function primeraHoraValida(
  subidas: { estado: string; cuenta_social_id: string; publicada_en: string | null; creado_en: string }[],
  cuentaId: string,
  desde: Date,
): Date | null {
  const hueco = MINUTOS_ENTRE_SUBIDAS * 60_000;
  const momentos = subidas
    .filter((s) => s.cuenta_social_id === cuentaId && (s.estado === "publicada" || s.estado === "pendiente"))
    .map((s) => new Date(s.publicada_en ?? s.creado_en).getTime())
    .filter(Number.isFinite);
  let t = desde.getTime();
  let movida = false;
  for (let i = 0; i <= momentos.length; i++) {
    const choca = momentos.filter((d) => Math.abs(t - d) < hueco);
    if (!choca.length) return movida ? new Date(t) : null;
    t = Math.ceil((Math.max(...choca) + hueco) / 60_000) * 60_000;
    movida = true;
  }
  return new Date(t);
}

/** Valor de un `<input type="datetime-local">` (AAAA-MM-DDTHH:MM) en la hora local del Mac. */
export function valorFechaLocal(d: Date): string {
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}T${dos(d.getHours())}:${dos(d.getMinutes())}`;
}

/** Regla 36: con la interfaz en inglés, `avisos_en` (si llega y casa uno a uno); si no, los avisos de siempre. */
export function avisosIdioma(avisos: string[], avisos_en: string[] | undefined, idioma: string): string[] {
  return idioma === "en" && Array.isArray(avisos_en) && avisos_en.length === avisos.length ? avisos_en : avisos;
}

/** R3-11, hallazgo 4: ¿lleva «Marcar como borrada»? Solo las publicadas que aún no constan como borradas en Instagram. */
export function ofreceMarcarBorrada(p: { estado: string; retirada_en?: string | null }): boolean {
  return p.estado === "publicada" && !p.retirada_en;
}

/** Front fácil: el paso de Publicar en curso (1 elige el clip, 2 cuenta y texto, 3 publicar). Un carrusel cuenta como vídeo. */
export function pasoPublicar(s: { versionId: string; carruselId: string; cuenta: string }): 1 | 2 | 3 {
  if (!s.versionId && !s.carruselId) return 1;
  return s.cuenta ? 3 : 2;
}

/**
 * Front fácil: los clips de la rejilla. «listos» = con versiones y sin publicar (estado de GET /api/clips), más el elegido;
 * si no hay ninguno listo, todos (para no dejar la rejilla vacía).
 */
export function clipsVisibles<T extends { id: string; estado?: string }>(clips: T[], filtro: "listos" | "todos", elegido: string): T[] {
  const listos = clips.filter((c) => c.estado === "con_versiones");
  if (filtro === "todos" || listos.length === 0) return clips;
  return clips.filter((c) => c.estado === "con_versiones" || c.id === elegido);
}

/** A2: adónde lleva el botón de la acción de un error de Zernio; null = no hay pantalla que lo arregle (esperar, cambiar el texto). */
export function destinoAccionZernio(accion: string | undefined): string | null {
  if (accion === "reconectar_cuenta") return "/cuentas";
  if (accion === "revisar_clave") return "/ajustes";
  return null;
}
