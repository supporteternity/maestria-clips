import { describe, expect, it } from 'vitest';
import { crearClienteScrapeCreators, type Gasto } from './cliente';
import { ErrorIntegracion, type Grabada } from '../comun/http';
import { fetchFalso } from '../comun/fetch-falso';
import reels from './grabadas/reels.json';
import post from './grabadas/post.json';
import transcripcion from './grabadas/transcripcion.json';
import tiktokVideos from './grabadas/tiktok-videos.json';
import tiktokVideo from './grabadas/tiktok-video.json';
import error401 from './grabadas/error-401.json';
import error402 from './grabadas/error-402.json';
import error403Edad from './grabadas/error-403-edad.json';

const CLAVE = 'clave-de-prueba-no-real-1111';

function cliente(responder: (metodo: string, url: URL) => Grabada, antesDeGastar?: (g: Gasto) => void | (() => void)) {
  const f = fetchFalso(responder);
  const c = crearClienteScrapeCreators({ fetch: f.fetch, simular: false, clave: () => CLAVE, antesDeGastar });
  return { c, llamadas: f.llamadas };
}

describe('ScrapeCreators · reels de un usuario de Instagram', () => {
  it('llama a GET /v1/instagram/user/reels con handle (sin @) y x-api-key', async () => {
    const { c, llamadas } = cliente(() => reels);
    const r = await c.reelsDeUsuario({ usuario: '@jane' });
    expect(llamadas[0].url.origin + llamadas[0].url.pathname).toBe('https://api.scrapecreators.com/v1/instagram/user/reels');
    expect(llamadas[0].url.searchParams.get('handle')).toBe('jane');
    expect(llamadas[0].cabeceras['x-api-key']).toBe(CLAVE);
    expect(llamadas[0].cabeceras.authorization).toBeUndefined();
    expect(r.siguiente).toBe(reels.cuerpo.max_id);
    expect(r.creditos).toBe(1);
    expect(r.reels[0]).toEqual({
      id: '3641924023820356866_21393171',
      codigo: 'DKKtpqaxg0C',
      url: 'https://www.instagram.com/reel/DKKtpqaxg0C/',
      vistas: 1685367,
      likes: 71768,
      comentarios: 1096,
      texto: 'Texto del reel de ejemplo',
      publicado_en: '2025-05-27T18:41:50.000Z',
      duracion_s: null,
      id_externo: 'DKKtpqaxg0C',
      video_url: 'https://scontent.cdninstagram.com/o1/v/ejemplo/DKKtpqaxg0C.mp4',
      imagen_url: 'https://scontent.cdninstagram.com/v/ejemplo/DKKtpqaxg0C-primer.jpg',
    });
    expect(r.reels[1].texto).toBeNull();
    expect(r.reels[1]).toMatchObject({ id_externo: 'DKAAAAAAAAA', video_url: null, imagen_url: null });
  });

  it('pasa max_id para la página siguiente', async () => {
    const { c, llamadas } = cliente(() => reels);
    await c.reelsDeUsuario({ usuario: 'jane', siguiente: 'abc' });
    expect(llamadas[0].url.searchParams.get('max_id')).toBe('abc');
  });
});

describe('ScrapeCreators · reels que no se pueden leer (R3-11: 2 búsquedas reales, 0 reels y sin aviso)', () => {
  const conCuerpo = (cuerpo: unknown): Grabada => ({ status: 200, cuerpo } as Grabada);

  it('si llegan reels con otra forma, falla con respuesta_inesperada y el detalle solo lleva nombres de campos', async () => {
    const otraForma = { success: true, items: [{ node: { code: 'SECRETO123', play_count: 999 } }], paging_info: { max_id: 'x' } };
    const { c } = cliente(() => conCuerpo(otraForma));
    const e = await c.reelsDeUsuario({ usuario: 'jane' }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorIntegracion);
    expect(e.codigo).toBe('respuesta_inesperada');
    expect(e.detalle).toContain('items: 1');
    expect(e.detalle).toContain('items[0]: node');
    expect(e.detalle).toContain('items[0].node: code, play_count');
    expect(e.detalle).toContain('paging_info');
    expect(e.detalle).not.toContain('SECRETO123');
    expect(e.detalle).not.toContain('999');
  });

  it('lee la forma real de R3-11: cada reel dentro de items[].media, fecha en taken_at y página en paging_info', async () => {
    const real = {
      success: true,
      credits_charged: 1,
      items: [{ media: { pk: '111', id: '111_9', code: 'ABC123', taken_at: 1765497600, play_count: 5000, ig_play_count: 4000, like_count: 70, comment_count: 8, caption: { text: 'hola' }, video_duration: 41.5 } }],
      paging_info: { max_id: 'pagina2', more_available: true },
    };
    const { c } = cliente(() => conCuerpo(real));
    const r = await c.reelsDeUsuario({ usuario: 'jane' });
    expect(r.reels).toEqual([{
      id: '111_9', codigo: 'ABC123', url: 'https://www.instagram.com/reel/ABC123/', vistas: 5000, likes: 70, comentarios: 8,
      texto: 'hola', publicado_en: '2025-12-12T00:00:00.000Z', duracion_s: 41.5,
      id_externo: 'ABC123', video_url: null, imagen_url: null,
    }]);
    expect(r.siguiente).toBe('pagina2');
  });

  it('el detalle dice qué campos clave hay en el reel, aunque la lista de campos sea larga', async () => {
    const muchos = Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`campo_largo_numero_${n}`, n]));
    const { c } = cliente(() => conCuerpo({ items: [{ media: { ...muchos, play_count: 1 } }] }));
    const e = await c.reelsDeUsuario({ usuario: 'jane' }).catch((x) => x);
    expect(e.codigo).toBe('respuesta_inesperada');
    expect(e.detalle).toMatch(/^clave: code=no, url=no, play_count=sí/);
  });

  it('si no llega ningún reel, también lo dice (no se queda en «ok» sin nada)', async () => {
    const { c } = cliente(() => conCuerpo({ success: true, items: [] }));
    const e = await c.reelsDeUsuario({ usuario: 'jane' }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorIntegracion);
    expect(e.codigo).toBe('respuesta_inesperada');
    expect(e.detalle).toContain('items: 0');
  });
});

describe('ScrapeCreators · post con video_url', () => {
  it('llama a GET /v1/instagram/post?url= y devuelve el vídeo y sus cifras', async () => {
    const { c, llamadas } = cliente(() => post);
    const url = 'https://www.instagram.com/reel/DLDXI0fylTC/';
    const r = await c.post({ url });
    expect(llamadas[0].url.pathname).toBe('/v1/instagram/post');
    expect(llamadas[0].url.searchParams.get('url')).toBe(url);
    expect(llamadas[0].url.searchParams.get('download_media')).toBeNull(); // cuesta 10 créditos: nunca
    expect(r).toEqual({
      id: '3657869083548472514',
      codigo: 'DLDXI0fylTC',
      videoUrl: 'https://scontent.cdninstagram.com/o1/v/ejemplo/DLDXI0fylTC.mp4',
      vistas: 425901,
      likes: 22926,
      comentarios: 300,
      duracion_s: 84.666,
      texto: 'Texto del post de ejemplo',
      publicado_en: '2025-06-18T18:42:31.000Z',
      cancion: 'Canción de ejemplo — Artista de ejemplo',
    });
  });

  it('cancion: null con el audio original del creador o sin datos de música', async () => {
    const d = structuredClone(post) as { cuerpo: Record<string, any> };
    d.cuerpo.data.xdt_shortcode_media.clips_music_attribution_info = { artist_name: 'jane', song_name: 'Original audio', uses_original_audio: true };
    expect((await cliente(() => d as unknown as Grabada).c.post({ url: 'https://www.instagram.com/reel/X/' })).cancion).toBeNull();
    delete d.cuerpo.data.xdt_shortcode_media.clips_music_attribution_info;
    expect((await cliente(() => d as unknown as Grabada).c.post({ url: 'https://www.instagram.com/reel/X/' })).cancion).toBeNull();
  });

  it('solo acepta URLs de Instagram (el resto se baja con yt-dlp)', async () => {
    const { c, llamadas } = cliente(() => post);
    await expect(c.post({ url: 'https://www.youtube.com/watch?v=x' })).rejects.toMatchObject({ codigo: 'url_no_instagram' });
    expect(llamadas).toHaveLength(0);
  });
});

describe('ScrapeCreators · transcripción v2', () => {
  it('llama a GET /v2/instagram/media/transcript sin el modo de pago largo', async () => {
    const { c, llamadas } = cliente(() => transcripcion);
    const r = await c.transcribir({ url: 'https://www.instagram.com/reel/DHsD6HGqJhp/', duracion_s: 60 });
    expect(llamadas[0].url.pathname).toBe('/v2/instagram/media/transcript');
    expect(llamadas[0].url.searchParams.get('allow_long_transcription')).toBeNull();
    expect(r.texto).toBe('Texto transcrito de ejemplo.');
    expect(r.tramos).toEqual([{ inicio: 0, fin: 2.5, texto: 'Texto transcrito de ejemplo.' }]);
  });

  it('un vídeo de más de 2 min no se manda (fallaría o costaría 10 créditos por minuto)', async () => {
    const { c, llamadas } = cliente(() => transcripcion);
    await expect(c.transcribir({ url: 'https://www.instagram.com/reel/X/', duracion_s: 121 })).rejects.toMatchObject({ codigo: 'video_largo' });
    expect(llamadas).toHaveLength(0);
  });
});

describe('ScrapeCreators · créditos y errores', () => {
  it('avisa del gasto ANTES de llamar, y si el tope lo impide no llama', async () => {
    const orden: string[] = [];
    const f = fetchFalso(() => {
      orden.push('llamada');
      return reels;
    });
    const c = crearClienteScrapeCreators({
      fetch: f.fetch,
      simular: false,
      clave: () => CLAVE,
      antesDeGastar: (g) => {
        orden.push(`gasto ${g.servicio} ${g.creditos} ${g.referencia}`);
      },
    });
    await c.reelsDeUsuario({ usuario: 'jane' });
    expect(orden).toEqual(['gasto scrapecreators 1 instagram/user/reels jane', 'llamada']);

    const bloqueado = cliente(() => reels, () => {
      throw new ErrorIntegracion('scrapecreators', 'tope_creditos', 'Has llegado al tope de créditos del mes.');
    });
    await expect(bloqueado.c.reelsDeUsuario({ usuario: 'jane' })).rejects.toMatchObject({ codigo: 'tope_creditos' });
    expect(bloqueado.llamadas).toHaveLength(0);
  });

  it('sin créditos (402) se detiene con «sin_creditos» y una sola llamada', async () => {
    const { c, llamadas } = cliente(() => error402);
    const e = await c.reelsDeUsuario({ usuario: 'jane' }).catch((x) => x);
    expect(e.codigo).toBe('sin_creditos');
    expect(e.message).toMatch(/créditos/);
    expect(llamadas).toHaveLength(1);
  });

  it('403 «age restricted»: dice que la cuenta tiene restricción de edad (es y en), no que falle la clave', async () => {
    const { c } = cliente(() => error403Edad);
    const e = await c.reelsDeUsuario({ usuario: 'fernandoews.ai' }).catch((x) => x);
    expect(e.codigo).toBe('cuenta_restringida');
    expect(e.message).toMatch(/restricción de edad en Instagram/);
    expect(e.message).not.toMatch(/clave/);
    expect(e.mensaje_en).toMatch(/age restriction on Instagram/);
  });

  it('otro 403 se queda como sin_permiso', async () => {
    const { c } = cliente(() => ({ _origen: 'prueba', status: 403, cuerpo: { message: 'Forbidden' } }));
    const e = await c.reelsDeUsuario({ usuario: 'jane' }).catch((x) => x);
    expect(e.codigo).toBe('sin_permiso');
    expect(e.mensaje_en).toBeUndefined();
  });

  it('si el error trae credits_charged 0, deshace el gasto apuntado; si no lo trae, no', async () => {
    let deshechos = 0;
    const antesDeGastar = () => () => void deshechos++;
    await cliente(() => error403Edad, antesDeGastar).c.post({ url: 'https://www.instagram.com/reel/X/' }).catch(() => {});
    expect(deshechos).toBe(1);
    await cliente(() => error402, antesDeGastar).c.post({ url: 'https://www.instagram.com/reel/X/' }).catch(() => {});
    await cliente(() => ({ _origen: 'prueba', status: 500, cuerpo: { credits_charged: 1 } }), antesDeGastar).c.post({ url: 'https://www.instagram.com/reel/X/' }).catch(() => {});
    expect(deshechos).toBe(1);
  });

  it('clave mala (401): error en español y sin la clave dentro', async () => {
    const { c } = cliente(() => error401);
    const e = await c.post({ url: 'https://www.instagram.com/reel/X/' }).catch((x) => x);
    expect(e.codigo).toBe('clave_invalida');
    expect(JSON.stringify({ m: e.message, d: e.detalle })).not.toContain(CLAVE);
  });

  it('modo simulado: responde con las grabadas sin red', async () => {
    const c = crearClienteScrapeCreators();
    expect((await c.reelsDeUsuario({ usuario: 'jane' })).reels).toHaveLength(2);
    expect((await c.post({ url: 'https://www.instagram.com/reel/DLDXI0fylTC/' })).videoUrl).toContain('.mp4');
    expect((await c.transcribir({ url: 'https://www.instagram.com/reel/DHsD6HGqJhp/' })).texto).toBeTruthy();
  });
});

describe('ScrapeCreators · vídeo y foto del gancho en el listado de reels (T1)', () => {
  const conCuerpo = (cuerpo: unknown): Grabada => ({ status: 200, cuerpo } as Grabada);
  const media = {
    pk: '111', id: '111_9', code: 'ABC123', taken_at: 1765497600, play_count: 5000,
    video_versions: [{ url: 'https://scontent.cdninstagram.com/v.mp4' }, { url: 'https://scontent.cdninstagram.com/otra.mp4' }],
    image_versions2: { additional_candidates: { first_frame: { url: 'https://scontent.cdninstagram.com/primer.jpg' } }, candidates: [{ url: 'https://scontent.cdninstagram.com/portada.jpg' }] },
  };

  it('forma real (items[].media) con video_versions y first_frame', async () => {
    const { c } = cliente(() => conCuerpo({ items: [{ media }] }));
    const [r] = (await c.reelsDeUsuario({ usuario: 'jane' })).reels;
    expect(r).toMatchObject({ id_externo: 'ABC123', video_url: 'https://scontent.cdninstagram.com/v.mp4', imagen_url: 'https://scontent.cdninstagram.com/primer.jpg' });
  });

  it('forma real sin video_versions ni first_frame: vídeo null, imagen de candidates[0] e id del pk si no hay code', async () => {
    const { code: _c, video_versions: _v, ...sin } = media;
    const m = { ...sin, url: 'https://www.instagram.com/reel/X/', image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/portada.jpg' }] } };
    const { c } = cliente(() => conCuerpo({ items: [{ media: m }] }));
    const [r] = (await c.reelsDeUsuario({ usuario: 'jane' })).reels;
    expect(r).toMatchObject({ id_externo: '111', video_url: null, imagen_url: 'https://scontent.cdninstagram.com/portada.jpg' });
  });

  it('forma de las docs (items[] directo) con y sin video_versions', async () => {
    const { pk: _p, ...plano } = media;
    const { c } = cliente(() => conCuerpo({ items: [plano, { code: 'SIN', url: 'https://www.instagram.com/reel/SIN/' }] }));
    const [con, sin] = (await c.reelsDeUsuario({ usuario: 'jane' })).reels;
    expect(con).toMatchObject({ id_externo: 'ABC123', video_url: 'https://scontent.cdninstagram.com/v.mp4', imagen_url: 'https://scontent.cdninstagram.com/primer.jpg' });
    expect(sin).toMatchObject({ id_externo: 'SIN', video_url: null, imagen_url: null });
  });
});

describe('ScrapeCreators · vídeos de un perfil de TikTok (T1)', () => {
  const conCuerpo = (cuerpo: unknown): Grabada => ({ status: 200, cuerpo } as Grabada);

  it('llama a GET /v3/tiktok/profile/videos con handle (sin @, nunca en la ruta) y sort_by', async () => {
    const { c, llamadas } = cliente(() => tiktokVideos);
    await c.videosDeTikTok({ usuario: '@jane', orden: 'latest' });
    await c.videosDeTikTok({ usuario: 'jane', orden: 'popular', siguiente: '1748286476000' });
    expect(llamadas[0].url.origin + llamadas[0].url.pathname).toBe('https://api.scrapecreators.com/v3/tiktok/profile/videos');
    expect(llamadas[0].url.pathname).not.toContain('jane');
    expect(llamadas[0].url.searchParams.get('handle')).toBe('jane');
    expect(llamadas[0].url.searchParams.get('sort_by')).toBe('latest');
    expect(llamadas[0].url.searchParams.get('max_cursor')).toBeNull();
    expect(llamadas[1].url.searchParams.get('sort_by')).toBe('popular');
    expect(llamadas[1].url.searchParams.get('max_cursor')).toBe('1748286476000');
    expect(llamadas[0].cabeceras['x-api-key']).toBe(CLAVE);
  });

  it('mapea cada vídeo a la forma de un reel (url construida, ms → s, create_time → ISO)', async () => {
    const { c } = cliente(() => tiktokVideos);
    const r = await c.videosDeTikTok({ usuario: 'jane', orden: 'latest' });
    expect(r.reels[0]).toEqual({
      id: '7517114944362499342',
      codigo: null,
      url: 'https://www.tiktok.com/@jane/video/7517114944362499342',
      vistas: 559925,
      likes: 59605,
      comentarios: 587,
      texto: 'Texto del TikTok de ejemplo',
      publicado_en: '2025-06-18T02:45:25.000Z',
      duracion_s: 173.675,
      id_externo: '7517114944362499342',
      video_url: 'https://v16-webapp.tiktokcdn-us.com/ejemplo/7517114944362499342.mp4',
      imagen_url: 'https://p16-sign.tiktokcdn-us.com/ejemplo/7517114944362499342~tplv-360p.jpeg',
    });
    expect(r.reels[2].texto).toBeNull();
    expect(r.creditos).toBe(1);
  });

  it('paginación: has_more 0, ausente o max_cursor 0 paran (no gastar créditos en páginas vacías)', async () => {
    const pagina = (extra: Record<string, unknown>) => () => conCuerpo({ aweme_list: tiktokVideos.cuerpo.aweme_list, ...extra });
    const sig = async (extra: Record<string, unknown>) => (await cliente(pagina(extra)).c.videosDeTikTok({ usuario: 'jane', orden: 'popular' })).siguiente;
    expect(await sig({ max_cursor: 123, has_more: 1 })).toBe('123');
    expect(await sig({ max_cursor: 123, has_more: 0 })).toBeNull();
    expect(await sig({ max_cursor: 123 })).toBeNull();
    expect(await sig({ max_cursor: 0, has_more: true })).toBeNull();
  });

  it('descarta los vídeos sin aweme_id; si ninguno se puede leer, respuesta_inesperada', async () => {
    const lista = [{ desc: 'sin id' }, ...tiktokVideos.cuerpo.aweme_list];
    const r = await cliente(() => conCuerpo({ aweme_list: lista, has_more: false })).c.videosDeTikTok({ usuario: 'jane', orden: 'latest' });
    expect(r.reels).toHaveLength(tiktokVideos.cuerpo.aweme_list.length);
    expect(r.reels.every((v) => v.id !== '' && v.url)).toBe(true);
    await expect(
      cliente(() => conCuerpo({ aweme_list: [{ desc: 'sin id' }], has_more: false })).c.videosDeTikTok({ usuario: 'jane', orden: 'latest' }),
    ).rejects.toMatchObject({ codigo: 'respuesta_inesperada' });
  });

  it('paginación: con has_more true devuelve max_cursor; con has_more false, null', async () => {
    const pagina = (has_more: boolean) => conCuerpo({ aweme_list: tiktokVideos.cuerpo.aweme_list, max_cursor: 123, has_more });
    expect((await cliente(() => pagina(true)).c.videosDeTikTok({ usuario: 'jane', orden: 'popular' })).siguiente).toBe('123');
    expect((await cliente(() => pagina(false)).c.videosDeTikTok({ usuario: 'jane', orden: 'popular' })).siguiente).toBeNull();
  });

  it('sin aweme_list legible falla con respuesta_inesperada', async () => {
    const { c } = cliente(() => conCuerpo({ success: true, itemList: [] }));
    await expect(c.videosDeTikTok({ usuario: 'jane', orden: 'latest' })).rejects.toMatchObject({ codigo: 'respuesta_inesperada' });
  });

  it('sin usuario no llama', async () => {
    const { c, llamadas } = cliente(() => tiktokVideos);
    await expect(c.videosDeTikTok({ usuario: ' @ ', orden: 'latest' })).rejects.toMatchObject({ codigo: 'falta_usuario' });
    expect(llamadas).toHaveLength(0);
  });

  it('anota 1 crédito antes de cada llamada', async () => {
    const orden: string[] = [];
    const f = fetchFalso(() => (orden.push('llamada'), tiktokVideos));
    const c = crearClienteScrapeCreators({ fetch: f.fetch, simular: false, clave: () => CLAVE, antesDeGastar: (g) => void orden.push(`gasto ${g.creditos}`) });
    await c.videosDeTikTok({ usuario: 'jane', orden: 'latest' });
    await c.videosDeTikTok({ usuario: 'jane', orden: 'popular' });
    expect(orden).toEqual(['gasto 1', 'llamada', 'gasto 1', 'llamada']);
  });
});

describe('ScrapeCreators · un vídeo de TikTok (T1)', () => {
  const url = 'https://www.tiktok.com/@jane/video/7517114944362499342';

  it('llama a GET /v2/tiktok/video con url y get_transcript=true, y devuelve vídeo sin marca, texto y duración', async () => {
    const { c, llamadas } = cliente(() => tiktokVideo);
    const r = await c.videoDeTikTok({ url });
    expect(llamadas[0].url.pathname).toBe('/v2/tiktok/video');
    expect(llamadas[0].url.searchParams.get('url')).toBe(url);
    expect(llamadas[0].url.searchParams.get('get_transcript')).toBe('true');
    expect(llamadas[0].url.searchParams.get('download_media')).toBeNull();
    expect(r).toEqual({
      videoUrl: 'https://v16-webapp.tiktokcdn-us.com/ejemplo/7517114944362499342-sin-marca.mp4',
      transcripcion: 'Texto transcrito de ejemplo.',
      duracion_s: 173.675,
      cancion: 'Canción TikTok — Artista TikTok',
    });
  });

  it('sin download_no_watermark_addr usa play_addr; sin transcript, null', async () => {
    const d = structuredClone(tiktokVideo) as { cuerpo: Record<string, any> };
    delete d.cuerpo.aweme_detail.video.download_no_watermark_addr;
    delete d.cuerpo.transcript;
    const r = await cliente(() => d as unknown as Grabada).c.videoDeTikTok({ url });
    expect(r.videoUrl).toBe('https://v16-webapp.tiktokcdn-us.com/ejemplo/7517114944362499342.mp4');
    expect(r.transcripcion).toBeNull();
  });

  it('solo acepta enlaces de tiktok.com, y Instagram solo los suyos', async () => {
    const { c, llamadas } = cliente(() => tiktokVideo);
    await expect(c.videoDeTikTok({ url: 'https://www.instagram.com/reel/X/' })).rejects.toMatchObject({ codigo: 'url_no_tiktok' });
    await expect(c.videoDeTikTok({ url: 'https://tiktok.com.evil.io/@a/video/1' })).rejects.toMatchObject({ codigo: 'url_no_tiktok' });
    await expect(c.post({ url })).rejects.toMatchObject({ codigo: 'url_no_instagram' });
    await expect(c.transcribir({ url })).rejects.toMatchObject({ codigo: 'url_no_instagram' });
    expect(llamadas).toHaveLength(0);
  });

  it('anota 1 crédito antes de llamar', async () => {
    const gastos: Gasto[] = [];
    const { c } = cliente(() => tiktokVideo, (g) => void gastos.push(g));
    await c.videoDeTikTok({ url });
    expect(gastos).toEqual([{ servicio: 'scrapecreators', creditos: 1, referencia: `tiktok/video ${url}`, simulado: false }]);
  });
});

describe('ScrapeCreators · TikTok en simulación (T1)', () => {
  it('cada orden lee su grabada y videoDeTikTok la suya, sin red', async () => {
    const c = crearClienteScrapeCreators({ simular: true });
    const latest = await c.videosDeTikTok({ usuario: 'jane', orden: 'latest' });
    const popular = await c.videosDeTikTok({ usuario: 'jane', orden: 'popular' });
    expect(latest.reels).toHaveLength(3);
    expect(latest.siguiente).toBe('1748286476000');
    expect(popular.reels[0].vistas).toBeGreaterThan(10 * (latest.reels[0].vistas ?? 0));
    expect(popular.siguiente).toBeNull();
    expect((await c.videoDeTikTok({ url: 'https://www.tiktok.com/@jane/video/1' })).videoUrl).toContain('.mp4');
  });
});
