import { describe, expect, it } from 'vitest';
import { crearClienteZernio } from './cliente';
import { ErrorIntegracion, type Grabada } from '../comun/http';
import { fetchFalso } from '../comun/fetch-falso';
import presign from './grabadas/presign.json';
import subida from './grabadas/subida.json';
import crearPost from './grabadas/crear-post.json';
import crearPostParcial from './grabadas/crear-post-parcial.json';
import crearPost409 from './grabadas/crear-post-409.json';
import crearPostCarrusel from './grabadas/crear-post-carrusel.json';
import crearPostTiktok from './grabadas/crear-post-tiktok.json';
import crearPostYoutube from './grabadas/crear-post-youtube.json';
import crearPostFacebook from './grabadas/crear-post-facebook.json';
import crearPostProgramada from './grabadas/crear-post-programada.json';
import listarPosts from './grabadas/listar-posts.json';
import analiticas from './grabadas/analiticas.json';
import error401 from './grabadas/error-401.json';
import error500 from './grabadas/error-500.json';

// Clave de mentira solo para comprobar que viaja en la cabecera y que nunca aparece en un error.
const CLAVE = 'clave-de-prueba-no-real-0000';

function cliente(responder: (metodo: string, url: URL) => Grabada) {
  const f = fetchFalso(responder);
  const c = crearClienteZernio({ fetch: f.fetch, simular: false, clave: () => CLAVE });
  return { c, llamadas: f.llamadas };
}

describe('Zernio · subida de media', () => {
  it('pide la URL firmada con POST /v1/media/presign y la clave en Authorization', async () => {
    const { c, llamadas } = cliente(() => presign);
    const r = await c.prepararSubida({ nombre: 'clip.mp4', tipo: 'video/mp4' });
    expect(r).toEqual({
      urlSubida: presign.cuerpo.uploadUrl,
      urlPublica: presign.cuerpo.publicUrl,
      caducaEnSegundos: 3600,
    });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].metodo).toBe('POST');
    expect(llamadas[0].url.href).toBe('https://zernio.com/api/v1/media/presign');
    expect(llamadas[0].cabeceras.authorization).toBe(`Bearer ${CLAVE}`);
    expect(llamadas[0].cuerpo).toEqual({ filename: 'clip.mp4', contentType: 'video/mp4' });
  });

  it('sube el archivo con PUT a uploadUrl, con el mismo Content-Type y SIN la clave de Zernio', async () => {
    const { c, llamadas } = cliente((m) => (m === 'PUT' ? subida : presign));
    const url = await c.subirVideo({ nombre: 'clip.mp4', tipo: 'video/mp4', datos: new Uint8Array([1, 2, 3]) });
    expect(url).toBe(presign.cuerpo.publicUrl);
    const put = llamadas[1];
    expect(put.metodo).toBe('PUT');
    expect(put.url.href).toBe(presign.cuerpo.uploadUrl);
    expect(put.cabeceras['content-type']).toBe('video/mp4');
    expect(put.cabeceras.authorization).toBeUndefined();
  });
});

describe('Zernio · crear publicación (Trial Reel)', () => {
  const pedido = {
    cuentaId: '66b2e19d8c3f5a7e9d0b1c2d',
    texto: 'Texto del Trial Reel de prueba',
    videoUrl: presign.cuerpo.publicUrl,
    trial: 'MANUAL' as const,
    claveIdempotencia: '4b4986f4-77b5-4c22-a3a7-2c56f7a657e1',
  };

  it('envía POST /v1/posts con trialParams, el vídeo, publishNow e Idempotency-Key', async () => {
    const { c, llamadas } = cliente(() => crearPost);
    const r = await c.crearPublicacion(pedido);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].url.href).toBe('https://zernio.com/api/v1/posts');
    expect(llamadas[0].cabeceras['idempotency-key']).toBe(pedido.claveIdempotencia);
    expect(llamadas[0].cuerpo).toEqual({
      content: pedido.texto,
      mediaItems: [{ type: 'video', url: pedido.videoUrl }],
      platforms: [
        {
          platform: 'instagram',
          accountId: pedido.cuentaId,
          platformSpecificData: { trialParams: { graduationStrategy: 'MANUAL' } },
        },
      ],
      publishNow: true,
    });
    expect(r).toMatchObject({ postId: '65f1c0a9e2b5af0012ab34cd', estado: 'publicada', duplicado: false });
    expect(r.url).toBe('https://www.instagram.com/reel/ABC123xyz/');
  });

  it('programada: manda scheduledFor y timezone en vez de publishNow', async () => {
    const { c, llamadas } = cliente(() => crearPost);
    await c.crearPublicacion({ ...pedido, trial: 'SS_PERFORMANCE', programadaPara: '2026-12-09T10:00:00', zonaHoraria: 'America/Mexico_City' });
    const cuerpo = llamadas[0].cuerpo as Record<string, unknown>;
    expect(cuerpo.publishNow).toBeUndefined();
    expect(cuerpo.scheduledFor).toBe('2026-12-09T10:00:00');
    expect(cuerpo.timezone).toBe('America/Mexico_City');
    expect(JSON.stringify(cuerpo)).toContain('SS_PERFORMANCE');
  });

  it('sin trial: no manda trialParams', async () => {
    const { c, llamadas } = cliente(() => crearPost);
    await c.crearPublicacion({ ...pedido, trial: null });
    expect(JSON.stringify(llamadas[0].cuerpo)).not.toContain('trialParams');
  });

  it('exige clave de idempotencia (para no duplicar si alguien reenvía)', async () => {
    const { c, llamadas } = cliente(() => crearPost);
    await expect(c.crearPublicacion({ ...pedido, claveIdempotencia: '' })).rejects.toThrow(ErrorIntegracion);
    expect(llamadas).toHaveLength(0);
  });

  it('un 207 es 2xx pero la publicación cuenta como fallida', async () => {
    const { c } = cliente(() => crearPostParcial);
    const r = await c.crearPublicacion(pedido);
    expect(r.estado).toBe('fallida');
    expect(r.errores).toEqual(['instagram: Media processing failed']);
  });

  it('un 409 (mismo contenido en 24 h) se marca como duplicado, no como error', async () => {
    const { c } = cliente(() => crearPost409);
    const r = await c.crearPublicacion(pedido);
    expect(r).toMatchObject({ duplicado: true, postId: null });
  });

  it('nunca reintenta solo: un 500 hace UNA llamada y lanza un error en español', async () => {
    const { c, llamadas } = cliente(() => error500);
    const e = await c.crearPublicacion(pedido).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorIntegracion);
    expect(e.codigo).toBe('servicio_caido');
    expect(e.message).toMatch(/Zernio/);
    expect(llamadas).toHaveLength(1);
  });

  it('un 401 da «clave_invalida» y el error nunca contiene la clave', async () => {
    const { c } = cliente(() => error401);
    const e = await c.crearPublicacion(pedido).catch((x) => x);
    expect(e.codigo).toBe('clave_invalida');
    expect(JSON.stringify({ m: e.message, d: e.detalle })).not.toContain(CLAVE);
  });
});

describe('Zernio · modo simulado', () => {
  it('una publicación programada (scheduledFor) sale «scheduled» → pendiente, no publicada; sin fecha, publicada', async () => {
    const c = crearClienteZernio({ simular: true });
    const base = { cuentaId: '66b2e19d8c3f5a7e9d0b1c2d', texto: 't', videoUrl: 'u', trial: 'MANUAL' as const, claveIdempotencia: 'k' };
    const programada = await c.crearPublicacion({ ...base, programadaPara: '2026-12-31T18:00:00.000Z' });
    expect(programada).toMatchObject({ estado: 'pendiente', duplicado: false });
    expect(programada.postId).toBeTruthy();
    expect((await c.crearPublicacion(base)).estado).toBe('publicada');
  });

  // Un post de Zernio, una publicación viva (índice único del central): en simulación cada post creado tiene su propio
  // id, como en Zernio de verdad. Empieza por el id de su grabada, así lo simulado que busca por id lo reconoce.
  describe('cada post creado tiene su propio id', () => {
    const base = { cuentaId: '66b2e19d8c3f5a7e9d0b1c2d', texto: 't', videoUrl: 'u', trial: null, claveIdempotencia: 'k' };
    const variantes: [string, Record<string, unknown>, string][] = [
      ['instagram', {}, crearPost.cuerpo.post._id],
      ['carrusel', { videoUrl: undefined, imagenes: ['https://x/1.jpg'] }, crearPostCarrusel.cuerpo.post._id],
      ['tiktok', { plataforma: 'tiktok' }, crearPostTiktok.cuerpo.post._id],
      ['youtube', { plataforma: 'youtube', titulo: 'T' }, crearPostYoutube.cuerpo.post._id],
      ['facebook', { plataforma: 'facebook' }, crearPostFacebook.cuerpo.post._id],
      ['programada', { programadaPara: '2026-12-31T18:00:00.000Z' }, crearPostProgramada.cuerpo.post._id],
    ];
    it.each(variantes)('%s: dos posts, dos ids distintos que empiezan por el de su grabada', async (_n, extra, grabado) => {
      const c = crearClienteZernio({ simular: true });
      const a = await c.crearPublicacion({ ...base, ...extra } as Parameters<typeof c.crearPublicacion>[0]);
      const b = await c.crearPublicacion({ ...base, ...extra } as Parameters<typeof c.crearPublicacion>[0]);
      expect(a.postId).not.toBe(b.postId);
      for (const r of [a, b]) {
        expect(r.postId!.startsWith(grabado)).toBe(true);
        expect(r.postId).not.toBe(grabado);
      }
    });

    it('GET /v1/posts/:id responde con ese mismo id', async () => {
      const c = crearClienteZernio({ simular: true });
      const { postId } = await c.crearPublicacion(base);
      expect((await c.obtenerPublicacion(postId!))?._id).toBe(postId);
    });

    it('buscarPublicaciones lo encuentra con su id (y sigue dando el de la grabada tal cual)', async () => {
      const c = crearClienteZernio({ simular: true });
      const a = (await c.crearPublicacion(base)).postId!;
      const b = (await c.crearPublicacion(base)).postId!;
      const posts = await c.buscarPublicaciones({ ids: [a, b, crearPost.cuerpo.post._id, 'NO'] });
      expect(posts.map((p) => p._id).sort()).toEqual([a, b, crearPost.cuerpo.post._id].sort());
      expect(posts.every((p) => p.status === 'published')).toBe(true);
    });

    it('leerAnaliticas da a cada id pedido las cifras grabadas; sin ids, solo la grabada', async () => {
      const c = crearClienteZernio({ simular: true });
      const a = (await c.crearPublicacion(base)).postId!;
      const b = (await c.crearPublicacion(base)).postId!;
      const carrusel = (await c.crearPublicacion({ ...base, videoUrl: undefined, imagenes: ['https://x/1.jpg'] })).postId!;
      const pedir = { plataforma: 'instagram', desde: '2026-12-01', hasta: '2026-12-08' };
      const r = await c.leerAnaliticas({ ...pedir, ids: [a, b, carrusel] });
      for (const id of [a, b]) expect(r.find((x) => x.postId === id)).toMatchObject({ vistas: 14800, likes: 342, comentarios: 28, compartidos: 12, guardados: 45 });
      // La grabada de analíticas no trae el carrusel: como antes, sin datos.
      expect(r.find((x) => x.postId === carrusel)).toBeUndefined();
      expect(r.find((x) => x.postId === analiticas.cuerpo.posts[0]._id)?.vistas).toBe(14800);
      expect((await c.leerAnaliticas(pedir)).map((x) => x.postId)).toEqual([analiticas.cuerpo.posts[0]._id]);
    });
  });
});

describe('Zernio · listar publicaciones y evitar duplicados', () => {
  it('lista con GET /v1/posts paginando con page y limit', async () => {
    const { c, llamadas } = cliente(() => listarPosts);
    const r = await c.listarPublicaciones({ pagina: 1, limite: 50 });
    expect(llamadas[0].url.pathname).toBe('/api/v1/posts');
    expect(llamadas[0].url.searchParams.get('page')).toBe('1');
    expect(llamadas[0].url.searchParams.get('limit')).toBe('50');
    expect(r.posts).toHaveLength(2);
    expect(r.paginas).toBe(1);
  });

  it('encuentra un duplicado por cuenta + texto + vídeo y no cuenta los fallidos', async () => {
    const { c } = cliente(() => listarPosts);
    const desde = '2026-12-08T17:59:00Z';
    const ya = await c.buscarDuplicado({
      cuentaId: '66b2e19d8c3f5a7e9d0b1c2d',
      texto: 'Texto del Trial Reel de prueba',
      videoUrl: presign.cuerpo.publicUrl,
      desde,
    });
    expect(ya?._id).toBe('65f1c0a9e2b5af0012ab34cd');
    const fallido = await c.buscarDuplicado({ cuentaId: '66b2e19d8c3f5a7e9d0b1c2d', texto: 'Otro texto', desde: '2026-12-01T00:00:00Z' });
    expect(fallido).toBeNull();
    const otraCuenta = await c.buscarDuplicado({ cuentaId: 'otra', texto: 'Texto del Trial Reel de prueba', desde });
    expect(otraCuenta).toBeNull();
  });

  it('FR-028b: solo vale un post creado después de la publicación (con 2 min de margen); uno anterior o sin fecha es AJENO', async () => {
    const CUENTA = '66b2e19d8c3f5a7e9d0b1c2d';
    const post = (_id: string, content: string, createdAt?: string) => ({
      _id, content, status: 'published', ...(createdAt ? { createdAt } : {}),
      platforms: [{ platform: 'instagram', accountId: CUENTA, status: 'published' }],
    });
    const lista = (posts: unknown[]): Grabada => ({ _origen: 'prueba', status: 200, cuerpo: { posts, pagination: { page: 1, pages: 1 } } });
    const desde = '2026-12-10T12:00:00Z';
    // La misma descripción de hace días (o texto vacío) en la misma cuenta: no es esta publicación.
    const viejo = cliente(() => lista([post('VIEJO', 'Mismo texto', '2026-12-06T12:00:00Z'), post('VACIO', '', '2026-12-09T12:00:00Z')]));
    expect(await viejo.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Mismo texto', desde })).toBeNull();
    expect(await viejo.c.buscarDuplicado({ cuentaId: CUENTA, texto: '', desde })).toBeNull();
    // Sin fecha legible no se puede saber de quién es: falla CERRADO (no null), para que nadie la reenvíe.
    const sinFecha = cliente(() => lista([post('SINFECHA', 'Mismo texto'), { ...post('RARA', 'Mismo texto'), createdAt: 'ayer' }]));
    await expect(sinFecha.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Mismo texto', desde })).rejects.toMatchObject({ codigo: 'fecha_ilegible' });
    // Pero un candidato sin fecha de OTRA cuenta u otro texto no cuenta.
    expect(await sinFecha.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Otro', desde })).toBeNull();
    // created_at en vez de createdAt, y epoch en segundos o en milisegundos.
    const t = Date.parse('2026-12-10T12:05:00Z');
    for (const fecha of [{ created_at: '2026-12-10T12:05:00Z' }, { createdAt: t }, { createdAt: Math.floor(t / 1000) }, { created_at: String(t) }]) {
      const c = cliente(() => lista([{ ...post('OTRA', 'Mismo texto'), ...fecha }]));
      expect((await c.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Mismo texto', desde }))?._id, JSON.stringify(fecha)).toBe('OTRA');
    }
    const epochViejo = cliente(() => lista([{ ...post('VIEJA', 'Mismo texto'), createdAt: Math.floor(Date.parse('2026-12-06T12:00:00Z') / 1000) }]));
    expect(await epochViejo.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Mismo texto', desde })).toBeNull();
    // Dentro del margen (reloj algo desfasado) y después: sí.
    const margen = cliente(() => lista([post('VIEJO', 'Mismo texto', '2026-12-06T12:00:00Z'), post('JUSTO', 'Mismo texto', '2026-12-10T11:59:00Z')]));
    expect((await margen.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Mismo texto', desde }))?._id).toBe('JUSTO');
    const fuera = cliente(() => lista([post('ANTES', 'Mismo texto', '2026-12-10T11:57:00Z')]));
    expect(await fuera.c.buscarDuplicado({ cuentaId: CUENTA, texto: 'Mismo texto', desde })).toBeNull();
  });
});

describe('Zernio · buscar publicaciones por id (regla 37)', () => {
  /** Una página de GET /v1/posts con los ids dados (misma forma supuesta que listar-posts.json). */
  const pagina = (ids: string[], page: number, pages: number): Grabada => ({
    _origen: 'prueba',
    status: 200,
    cuerpo: { posts: ids.map((_id) => ({ _id, status: 'scheduled' })), pagination: { page, limit: 50, pages } },
  });

  it('pagina hasta encontrar todos los ids y para ahí', async () => {
    const { c, llamadas } = cliente((_m, url) => {
      const p = Number(url.searchParams.get('page'));
      return pagina(p === 1 ? ['A', 'X'] : p === 2 ? ['B'] : ['C'], p, 9);
    });
    const r = await c.buscarPublicaciones({ ids: ['A', 'B'] });
    expect(r.map((p) => p._id).sort()).toEqual(['A', 'B']);
    expect(llamadas).toHaveLength(2);
    expect(llamadas.every((l) => l.url.pathname === '/api/v1/posts' && l.url.searchParams.get('limit') === '50')).toBe(true);
  });

  it('con un tope de páginas (5 por defecto): lo que no aparece no se busca más', async () => {
    const { c, llamadas } = cliente((_m, url) => pagina(['otro'], Number(url.searchParams.get('page')), 100));
    expect(await c.buscarPublicaciones({ ids: ['NO'] })).toEqual([]);
    expect(llamadas).toHaveLength(5);
  });

  it('sin ids no llama a Zernio; si Zernio dice que no hay más páginas, para', async () => {
    const { c, llamadas } = cliente(() => listarPosts);
    expect(await c.buscarPublicaciones({ ids: [] })).toEqual([]);
    expect(llamadas).toHaveLength(0);
    expect((await c.buscarPublicaciones({ ids: ['65f1c0a9e2b5af0012ab34cd', 'NO'] })).map((p) => p._id)).toEqual(['65f1c0a9e2b5af0012ab34cd']);
    expect(llamadas).toHaveLength(1);
  });
});

describe('Zernio · analíticas', () => {
  it('llama a GET /v1/analytics con platform, fromDate y toDate y traduce a la Métrica de la app', async () => {
    const { c, llamadas } = cliente(() => analiticas);
    const r = await c.leerAnaliticas({ plataforma: 'instagram', desde: '2026-12-01', hasta: '2026-12-08' });
    const q = llamadas[0].url.searchParams;
    expect(llamadas[0].url.pathname).toBe('/api/v1/analytics');
    expect([q.get('platform'), q.get('fromDate'), q.get('toDate')]).toEqual(['instagram', '2026-12-01', '2026-12-08']);
    expect(r[0]).toEqual({
      postId: '65f1c0a9e2b5af0012ab34cd',
      latePostId: '65f1c0a9e2b5af0012ab34ab',
      url: 'https://www.instagram.com/reel/ABC123xyz/',
      vistas: 14800,
      likes: 342,
      comentarios: 28,
      compartidos: 12,
      guardados: 45,
      alcance: 12000,
      impresiones: 15420,
      retencion: null,
      actualizada_en: '2026-12-08T20:30:00Z',
    });
  });

  it('un campo que Zernio no manda llega como null (la interfaz muestra «no disponible»)', async () => {
    const sinGuardados = structuredClone(analiticas);
    delete (sinGuardados.cuerpo.posts[0].analytics as Record<string, unknown>).saves;
    const { c } = cliente(() => sinGuardados);
    const [m] = await c.leerAnaliticas({ plataforma: 'instagram', desde: '2026-12-01', hasta: '2026-12-08' });
    expect(m.guardados).toBeNull();
  });
});

describe('Zernio · modo simulado (MCLIPS_SIMULAR=1)', () => {
  it('responde con las grabadas sin clave y sin tocar la red', async () => {
    const c = crearClienteZernio(); // lee MCLIPS_SIMULAR=1 del entorno de pruebas; el fetch global está bloqueado
    expect((await c.prepararSubida({ nombre: 'a.mp4', tipo: 'video/mp4' })).urlPublica).toBe(presign.cuerpo.publicUrl);
    expect((await c.subirVideo({ nombre: 'a.mp4', tipo: 'video/mp4', datos: new Uint8Array([1]) }))).toBe(presign.cuerpo.publicUrl);
    expect((await c.crearPublicacion({
      cuentaId: 'x', texto: 't', videoUrl: 'u', trial: 'MANUAL', claveIdempotencia: 'k',
    })).estado).toBe('publicada');
    expect((await c.listarPublicaciones({})).posts.length).toBeGreaterThan(0);
    expect((await c.leerAnaliticas({ plataforma: 'instagram', desde: '2026-12-01', hasta: '2026-12-08' }))[0].vistas).toBe(14800);
  });

  it('sin simular y sin clave, no llama y avisa en español', async () => {
    const f = fetchFalso(() => presign);
    const c = crearClienteZernio({ fetch: f.fetch, simular: false, clave: () => '' });
    await expect(c.prepararSubida({ nombre: 'a.mp4', tipo: 'video/mp4' })).rejects.toMatchObject({ codigo: 'sin_clave' });
    expect(f.llamadas).toHaveLength(0);
  });
});

describe('Zernio · carrusel de imágenes (C7)', () => {
  const IMAGENES = ['https://media.zernio.com/temp/1234567890_abc123_1.jpg', 'https://media.zernio.com/temp/1234567890_abc123_2.jpg'];
  const pedido = { cuentaId: '66b2e19d8c3f5a7e9d0b1c2d', texto: 'Descripción del carrusel de prueba', imagenes: IMAGENES, trial: null, claveIdempotencia: 'k-carrusel' };

  it('sube cada imagen con presign + PUT y Content-Type image/jpeg, sin la clave en el PUT', async () => {
    const { c, llamadas } = cliente((m) => (m === 'PUT' ? subida : presign));
    const url = await c.subirImagen({ nombre: '1.jpg', tipo: 'image/jpeg', datos: new Uint8Array([0xff, 0xd8]) });
    expect(url).toBe(presign.cuerpo.publicUrl);
    expect(llamadas[0].cuerpo).toEqual({ filename: '1.jpg', contentType: 'image/jpeg' });
    expect(llamadas[1].cabeceras['content-type']).toBe('image/jpeg');
    expect(llamadas[1].cabeceras.authorization).toBeUndefined();
  });

  it('manda mediaItems de tipo image en el mismo orden, sin vídeo ni trialParams', async () => {
    const { c, llamadas } = cliente(() => crearPostCarrusel);
    const r = await c.crearPublicacion(pedido);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0].cabeceras['idempotency-key']).toBe('k-carrusel');
    expect(llamadas[0].cuerpo).toEqual({
      content: pedido.texto,
      mediaItems: [{ type: 'image', url: IMAGENES[0] }, { type: 'image', url: IMAGENES[1] }],
      platforms: [{ platform: 'instagram', accountId: pedido.cuentaId }],
      publishNow: true,
    });
    expect(r).toMatchObject({ postId: '65f1c0a9e2b5af0012ab77ef', estado: 'publicada', url: 'https://www.instagram.com/p/CAR123xyz/' });
  });

  it('no deja un Trial con imágenes, ni vídeo e imágenes a la vez, ni ninguno, ni más de 20: no llama a Zernio', async () => {
    const { c, llamadas } = cliente(() => crearPostCarrusel);
    const fallos = [
      { ...pedido, trial: 'MANUAL' as const },
      { ...pedido, videoUrl: 'https://media.zernio.com/v.mp4' },
      { ...pedido, imagenes: [] },
      { ...pedido, imagenes: Array.from({ length: 21 }, (_, i) => `https://media.zernio.com/${i}.jpg`) },
    ];
    for (const p of fallos) await expect(c.crearPublicacion(p)).rejects.toBeInstanceOf(ErrorIntegracion);
    await expect(c.crearPublicacion({ ...pedido, trial: 'MANUAL' })).rejects.toMatchObject({ codigo: 'trial_no_carrusel' });
    expect(llamadas).toHaveLength(0);
  });

  it('modo simulado: responde con la grabada del carrusel', async () => {
    const c = crearClienteZernio({ simular: true });
    const r = await c.crearPublicacion(pedido);
    expect(r).toMatchObject({ estado: 'publicada', url: 'https://www.instagram.com/p/CAR123xyz/' });
    // Su propio id (cada post simulado tiene el suyo), que empieza por el de la grabada del carrusel.
    expect(r.postId!.startsWith(crearPostCarrusel.cuerpo.post._id)).toBe(true);
  });

  it('buscarDuplicado también reconoce un carrusel por sus imágenes (todas)', async () => {
    const post = { ...crearPostCarrusel.cuerpo.post, createdAt: '2026-12-14T10:00:00Z' };
    const { c } = cliente(() => ({ _origen: 'prueba', status: 200, cuerpo: { posts: [post], pagination: { page: 1, pages: 1 } } }));
    const base = { cuentaId: '66b2e19d8c3f5a7e9d0b1c2d', texto: post.content, desde: '2026-12-14T09:59:00Z' };
    expect((await c.buscarDuplicado({ ...base, imagenes: IMAGENES }))?._id).toBe(post._id);
    expect(await c.buscarDuplicado({ ...base, imagenes: [IMAGENES[0], 'https://media.zernio.com/otra.jpg'] })).toBeNull();
  });
});
