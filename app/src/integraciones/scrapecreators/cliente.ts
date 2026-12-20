// Cliente de ScrapeCreators: reels de un usuario de Instagram, post con video_url y transcripción v2.
// Fuente: OpenAPI por endpoint de docs.scrapecreators.com (8 dic 2026); ver grabadas/*.json → _origen.
// Instagram y TikTok (Competencia); YouTube y otros sitios se bajan con yt-dlp (research.md §2).
// A confirmar en T15 con respuestas reales: video_versions, first_frame, aweme_list[].video.play_addr,
// download_no_watermark_addr, transcript de /v2/tiktok/video, has_more y que sort_by=popular pagina con max_cursor
// (el OpenAPI público, leído sin clave el 18-dic, trae todos menos video_versions y has_more).
import { crearTransporte, ErrorIntegracion, errorComun, simulandoPorEntorno, type Fetch, type Grabada } from '../comun/http';
import reels from './grabadas/reels.json';
import post from './grabadas/post.json';
import transcripcion from './grabadas/transcripcion.json';
import tiktokVideos from './grabadas/tiktok-videos.json';
import tiktokVideosPopulares from './grabadas/tiktok-videos-populares.json';
import tiktokVideo from './grabadas/tiktok-video.json';

export const BASE_SCRAPECREATORS = 'https://api.scrapecreators.com';

/** La transcripción por defecto solo cubre vídeos de hasta 120 s (1 crédito). */
export const MAX_SEGUNDOS_TRANSCRIPCION = 120;

const GRABADAS: Record<string, Grabada> = {
  'GET /v1/instagram/user/reels': reels,
  'GET /v1/instagram/post': post,
  'GET /v2/instagram/media/transcript': transcripcion,
  'GET /v3/tiktok/profile/videos': tiktokVideos,
  'GET /v3/tiktok/profile/videos?sort_by=popular': tiktokVideosPopulares,
  'GET /v2/tiktok/video': tiktokVideo,
};

export interface Gasto {
  servicio: 'scrapecreators';
  /** Créditos que se espera gastar (según la documentación: 1 por petición en estos endpoints). */
  creditos: number;
  referencia: string;
  simulado: boolean;
}

export interface OpcionesScrapeCreators {
  fetch?: Fetch;
  simular?: boolean;
  clave?: () => string | undefined;
  /**
   * Se llama ANTES de cada petición que gasta (contracts/integraciones.md: credito_gasto se apunta antes).
   * Si lanza (p. ej. tope del mes alcanzado), no se hace la petición.
   * Puede devolver cómo deshacer el apunte: se llama si ScrapeCreators responde con error y credits_charged 0.
   */
  antesDeGastar?: (g: Gasto) => void | (() => void) | Promise<void | (() => void)>;
}

export interface ReelCompetencia {
  id: string;
  codigo: string | null;
  url: string | null;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  texto: string | null;
  publicado_en: string | null;
  duracion_s: number | null;
  /** Código del reel (IG, o su pk) o aweme_id (TikTok). */
  id_externo: string | null;
  /** Vídeo del listado (URL del CDN, caduca): para sacar la foto del gancho sin gastar. */
  video_url: string | null;
  /** Primer fotograma o portada del listado: reserva si el vídeo no se puede bajar. */
  imagen_url: string | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const primeraUrl = (v: any): string | null => txt(v?.url_list?.[0]);
const segundos = (ms: unknown): number | null => (num(ms) === null ? null : (ms as number) / 1000);

/** WEBVTT → texto plano (sin cabecera, números ni marcas de tiempo). */
function textoDeVtt(vtt: unknown): string | null {
  if (typeof vtt !== 'string') return null;
  const lineas = vtt.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l !== 'WEBVTT' && !l.includes('-->') && !/^\d+$/.test(l));
  return lineas.join(' ') || null;
}

const CAMPOS_CLAVE = ['code', 'url', 'play_count', 'ig_play_count', 'video_duration', 'taken_at'];

/** El reel de un elemento de items[]: dentro de `media` si viene así (respuesta real), o el propio elemento. */
function reelDe(item: Record<string, unknown>): Record<string, unknown> {
  const m = item.media;
  return m && typeof m === 'object' && !Array.isArray(m) ? (m as Record<string, unknown>) : item;
}

/** Forma de la respuesta de reels, solo con nombres de campos (para diagnosticar sin guardar datos). */
function estructura(cuerpo: unknown): string {
  const claves = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).join(', ') : typeof v);
  const c = (cuerpo ?? {}) as Record<string, unknown>;
  const partes = [`campos: ${claves(c)}`];
  const items = c.items;
  partes.push(`items: ${Array.isArray(items) ? items.length : typeof items}`);
  const primero = Array.isArray(items) ? items[0] : undefined;
  if (primero && typeof primero === 'object') {
    // Primero, si están los campos que se leen (la lista completa puede cortarse).
    const reel = reelDe(primero as Record<string, unknown>);
    partes.unshift(`clave: ${CAMPOS_CLAVE.map((k) => `${k}=${k in reel ? 'sí' : 'no'}`).join(', ')}`);
    partes.push(`items[0]: ${claves(primero)}`);
    for (const [k, v] of Object.entries(primero as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) partes.push(`items[0].${k}: ${claves(v)}`);
    }
  }
  return partes.join(' · ').slice(0, 1800);
}

function traducirError(status: number, cuerpo: unknown) {
  if (status === 403 && /age restricted/i.test(String((cuerpo as { message?: unknown } | null)?.message ?? ''))) {
    return {
      codigo: 'cuenta_restringida',
      mensaje: 'Esa cuenta tiene restricción de edad en Instagram y no se puede leer.',
      mensaje_en: 'That account has an age restriction on Instagram and cannot be read.',
    };
  }
  // NO VERIFICADO: que ScrapeCreators use 402 al quedarse sin créditos.
  if (status === 402) return { codigo: 'sin_creditos', mensaje: 'ScrapeCreators no tiene créditos. Recarga la cuenta o espera al mes siguiente.' };
  return errorComun('ScrapeCreators', status);
}

/** «Canción — Artista» del reel (solo el nombre: el audio ajeno no se copia). Null con el audio original del creador. */
function cancionDe(titulo: unknown, artista: unknown, original: boolean): string | null {
  const t = txt(titulo);
  if (!t || original) return null;
  const a = txt(artista);
  return (a ? `${t} — ${a}` : t).slice(0, 200);
}

function esDe(url: string, dominio: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === dominio || h.endsWith(`.${dominio}`);
  } catch {
    return false;
  }
}

export function crearClienteScrapeCreators(o: OpcionesScrapeCreators = {}) {
  const simular = o.simular ?? simulandoPorEntorno();
  const peticion = crearTransporte({
    servicio: 'scrapecreators',
    nombre: 'ScrapeCreators',
    base: BASE_SCRAPECREATORS,
    autenticar: (clave) => ({ 'x-api-key': clave }),
    clave: o.clave ?? (() => process.env.SCRAPECREATORS_API_KEY),
    grabadas: GRABADAS,
    fetch: o.fetch,
    simular,
    traducirError,
  });

  async function gastar(ruta: string, query: Record<string, string | undefined>, referencia: string, claveGrabada?: string) {
    const deshacer = await o.antesDeGastar?.({ servicio: 'scrapecreators', creditos: 1, referencia, simulado: simular });
    try {
      return await peticion({ metodo: 'GET', ruta, query, claveGrabada });
    } catch (e) {
      // shortcut: lee credits_charged del detalle (JSON cortado a 300 caracteres); en los errores reales va al principio.
      if (deshacer && e instanceof ErrorIntegracion && /"credits_charged":0[,}]/.test(e.detalle ?? '')) deshacer();
      throw e;
    }
  }

  function exigirInstagram(url: string) {
    if (!esDe(url, 'instagram.com')) {
      throw new ErrorIntegracion('scrapecreators', 'url_no_instagram', 'ScrapeCreators solo se usa con enlaces de Instagram. Para YouTube y otros sitios se usa la descarga local.');
    }
  }

  function exigirTikTok(url: string) {
    if (!esDe(url, 'tiktok.com')) {
      throw new ErrorIntegracion('scrapecreators', 'url_no_tiktok', 'Este enlace no es de TikTok.');
    }
  }

  async function reelsDeUsuario(a: { usuario?: string; idUsuario?: string; siguiente?: string }) {
    const usuario = a.usuario?.trim().replace(/^@/, '');
    if (!usuario && !a.idUsuario) throw new ErrorIntegracion('scrapecreators', 'falta_usuario', 'Falta el usuario de Instagram.');
    const r = await gastar(
      '/v1/instagram/user/reels',
      { handle: a.idUsuario ? undefined : usuario, user_id: a.idUsuario, max_id: a.siguiente },
      `instagram/user/reels ${a.idUsuario ?? usuario}`,
    );
    const c = (r.cuerpo ?? {}) as { items?: Record<string, unknown>[]; max_id?: string; paging_info?: { max_id?: unknown }; credits_charged?: number };
    const lista: ReelCompetencia[] = (c.items ?? []).map((item) => {
      // La respuesta real (R3-11) trae cada reel dentro de items[].media; el ejemplo de la documentación, directo.
      const i = reelDe(item);
      const ts = num(i.taken_at);
      const img = i.image_versions2 as any;
      return {
        id: String(i.id ?? ''),
        codigo: txt(i.code),
        url: txt(i.url) ?? (txt(i.code) ? `https://www.instagram.com/reel/${i.code}/` : null),
        vistas: num(i.play_count) ?? num(i.ig_play_count),
        likes: num(i.like_count),
        comentarios: num(i.comment_count),
        texto: txt((i.caption as { text?: unknown } | null)?.text),
        publicado_en: txt(i.created_at) ?? (ts !== null ? new Date(ts * 1000).toISOString() : null),
        duracion_s: num(i.video_duration),
        id_externo: txt(i.code) ?? (i.pk != null ? String(i.pk) : null),
        video_url: txt((i.video_versions as { url?: unknown }[] | undefined)?.[0]?.url),
        imagen_url: txt(img?.additional_candidates?.first_frame?.url) ?? txt(img?.candidates?.[0]?.url),
      };
    });
    // Sin ningún reel legible (forma distinta o lista vacía) se avisa en vez de seguir en silencio: el detalle
    // (para Logs) lleva solo los NOMBRES de los campos de la respuesta, nunca sus valores.
    if (!lista.some((x) => x.url)) {
      throw new ErrorIntegracion(
        'scrapecreators',
        'respuesta_inesperada',
        `ScrapeCreators no devolvió ningún reel que se pueda leer de @${usuario ?? a.idUsuario}. Revisa que la cuenta exista y sea pública; el detalle queda en Logs.`,
        null,
        estructura(r.cuerpo),
      );
    }
    return { reels: lista, siguiente: txt(c.paging_info?.max_id) ?? txt(c.max_id), creditos: num(c.credits_charged) };
  }

  async function post(a: { url: string }) {
    exigirInstagram(a.url);
    // Nunca download_media=true: cuesta 10 créditos. El vídeo se baja de video_url.
    const r = await gastar('/v1/instagram/post', { url: a.url }, `instagram/post ${a.url}`);
    const m = ((r.cuerpo as { data?: { xdt_shortcode_media?: Record<string, unknown> } })?.data?.xdt_shortcode_media ?? {}) as Record<string, any>;
    const ts = num(m.taken_at_timestamp);
    return {
      id: String(m.id ?? ''),
      codigo: txt(m.shortcode),
      videoUrl: txt(m.video_url),
      vistas: num(m.video_play_count),
      likes: num(m.edge_media_preview_like?.count),
      comentarios: num(m.edge_media_to_parent_comment?.count),
      duracion_s: num(m.video_duration),
      texto: txt(m.edge_media_to_caption?.edges?.[0]?.node?.text),
      publicado_en: txt(m.created_at) ?? (ts !== null ? new Date(ts * 1000).toISOString() : null),
      cancion: cancionDe(m.clips_music_attribution_info?.song_name, m.clips_music_attribution_info?.artist_name, m.clips_music_attribution_info?.uses_original_audio === true),
    };
  }

  async function transcribir(a: { url: string; duracion_s?: number | null }) {
    exigirInstagram(a.url);
    if (a.duracion_s != null && a.duracion_s > MAX_SEGUNDOS_TRANSCRIPCION) {
      throw new ErrorIntegracion('scrapecreators', 'video_largo', 'El vídeo dura más de 2 minutos: ScrapeCreators no lo transcribe en el modo normal. Se transcribe en local con Whisper.');
    }
    // Nunca allow_long_transcription=true (10 créditos por minuto).
    const r = await gastar('/v2/instagram/media/transcript', { url: a.url }, `instagram/transcript ${a.url}`);
    const t = ((r.cuerpo as { transcripts?: Record<string, any>[] })?.transcripts ?? [])[0] ?? {};
    const tramos = Array.isArray(t.transcript_with_timestamp)
      ? t.transcript_with_timestamp.map((x: Record<string, unknown>) => ({ inicio: num(x.start), fin: num(x.end), texto: txt(x.text) ?? '' }))
      : null;
    return { texto: txt(t.text), tramos };
  }

  async function videosDeTikTok(a: { usuario: string; siguiente?: string; orden: 'latest' | 'popular' }) {
    const usuario = a.usuario.trim().replace(/^@/, '').trim();
    if (!usuario) throw new ErrorIntegracion('scrapecreators', 'falta_usuario', 'Falta el usuario de TikTok.');
    const r = await gastar(
      '/v3/tiktok/profile/videos',
      { handle: usuario, max_cursor: a.siguiente, sort_by: a.orden },
      `tiktok/profile/videos ${usuario} ${a.orden}`,
      a.orden === 'popular' ? 'GET /v3/tiktok/profile/videos?sort_by=popular' : undefined,
    );
    const c = (r.cuerpo ?? {}) as { aweme_list?: Record<string, any>[]; max_cursor?: unknown; has_more?: unknown; credits_charged?: number };
    // Sin aweme_id no hay url ni id: se descartan; si la lista traía vídeos y ninguno se lee, es un cambio de forma.
    const legibles = Array.isArray(c.aweme_list) ? c.aweme_list.filter((v) => txt(v?.aweme_id)) : [];
    if (!Array.isArray(c.aweme_list) || (c.aweme_list.length > 0 && legibles.length === 0)) {
      throw new ErrorIntegracion(
        'scrapecreators',
        'respuesta_inesperada',
        `ScrapeCreators no devolvió ningún vídeo que se pueda leer de @${usuario} en TikTok. Revisa que la cuenta exista y sea pública; el detalle queda en Logs.`,
        null,
        estructura(r.cuerpo),
      );
    }
    const lista: ReelCompetencia[] = legibles.map((v) => {
      const id = txt(v.aweme_id);
      const ts = num(v.create_time);
      return {
        id: id ?? '',
        codigo: null,
        url: id ? `https://www.tiktok.com/@${usuario}/video/${id}` : null,
        vistas: num(v.statistics?.play_count),
        likes: num(v.statistics?.digg_count),
        comentarios: num(v.statistics?.comment_count),
        texto: txt(v.desc),
        publicado_en: ts !== null ? new Date(ts * 1000).toISOString() : null,
        duracion_s: segundos(v.video?.duration),
        id_externo: id,
        video_url: primeraUrl(v.video?.play_addr),
        imagen_url: primeraUrl(v.video?.origin_cover),
      };
    });
    // Cada página cuesta 1 crédito: solo se sigue con has_more verdadero (true o 1) y un max_cursor distinto de 0.
    const cursor = num(c.max_cursor) ? String(c.max_cursor) : num(c.max_cursor) === 0 ? null : txt(c.max_cursor);
    return { reels: lista, siguiente: c.has_more ? cursor : null, creditos: num(c.credits_charged) };
  }

  async function videoDeTikTok(a: { url: string }) {
    exigirTikTok(a.url);
    // Nunca download_media=true. La transcripción (get_transcript) va dentro del mismo crédito según el OpenAPI.
    const r = await gastar('/v2/tiktok/video', { url: a.url, get_transcript: 'true' }, `tiktok/video ${a.url}`);
    const c = (r.cuerpo ?? {}) as { aweme_detail?: Record<string, any>; transcript?: unknown };
    const v = c.aweme_detail?.video;
    return {
      videoUrl: primeraUrl(v?.download_no_watermark_addr) ?? primeraUrl(v?.play_addr),
      transcripcion: textoDeVtt(c.transcript),
      duracion_s: segundos(v?.duration),
      cancion: cancionDe(c.aweme_detail?.music?.title, c.aweme_detail?.music?.author, /^(original sound|sonido original)/i.test(String(c.aweme_detail?.music?.title ?? ''))),
    };
  }

  return { reelsDeUsuario, post, transcribir, videosDeTikTok, videoDeTikTok };
}
