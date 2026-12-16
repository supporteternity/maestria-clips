// Núcleo de la función metricas-hora (F5a, V2-FR-040): lee de Zernio las métricas de todas las publicaciones vivas del
// central, persona a persona, con la clave de Zernio de cada una (Vault, leer_clave_zernio), e inserta una `metrica`
// por publicación leída. Sin ninguna app abierta: lo lanza pg_cron cada hora.
// Review Focus 3: si a una persona le falta la clave, la tiene caducada o Zernio falla, se anota un `error_app` con su
// persona y se sigue con las demás; nunca se para.
// Sin dependencias ni APIs de Deno: el central y `fetch` llegan inyectados (deno test y vitest lo importan igual).
import { nuevoUlid } from './ulid.ts';

export const BASE_ZERNIO = 'https://zernio.com/api';
const POR_PAGINA = 50;
const MAX_PAGINAS = 10;

export interface PublicacionViva {
  id: string;
  cliente_id: string;
  persona_id: string;
  zernio_post_id: string;
  publicada_en: string | null;
  /** Red de su cuenta social (instagram, tiktok, youtube, facebook): el `platform` de Zernio. */
  red: string;
}

export interface FilaMetrica {
  id: string;
  publicacion_id: string;
  leida_en: string;
  vistas: number;
  likes: number;
  comentarios: number;
  compartidos: number;
  guardados: number | null;
  retencion: number | null;
}

export interface ErrorCentral {
  persona_id: string;
  cliente_id: string;
  sitio: 'metricas-hora';
  codigo: string;
  texto: string;
}

/** Lo que la función necesita del central (en producción, PostgREST con service_role: central-rest.ts). */
export interface Central {
  publicacionesVivas(): Promise<PublicacionViva[]>;
  /** T4: las `pendiente` con id de Zernio y la hora programada ya pasada (`publicada_en <= hasta`). */
  programadasVencidas?(hasta: string): Promise<PublicacionViva[]>;
  /** T4: Zernio la da por publicada: `publicada` con su hora (solo si sigue `pendiente`). */
  marcarPublicada?(id: string, publicada_en: string): Promise<void>;
  claveZernio(persona_id: string): Promise<string | null>;
  guardarMetricas(filas: FilaMetrica[]): Promise<void>;
  anotarError(e: ErrorCentral): Promise<void>;
}

export interface ResultadoLectura {
  leidas: number;
  personas: number;
  errores: { persona_id: string; codigo: string }[];
}

class FalloZernio extends Error {
  constructor(public codigo: string, texto: string) {
    super(texto);
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const txt = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

interface Analitica {
  postId: string;
  latePostId: string | null;
  vistas: number | null;
  likes: number | null;
  comentarios: number | null;
  compartidos: number | null;
  guardados: number | null;
  retencion: number | null;
}

/** Hora ISO o null. */
function hora(v: unknown): string | null {
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * T4: GET /v1/posts/:id. Devuelve la hora de publicación si Zernio la da por publicada (la de su red, o la del post, o
 * `si_no_hay`); null si aún no (programada, en cola, fallida) o si no la encuentra (404).
 */
async function publicadaEn(f: typeof fetch, clave: string, postId: string, red: string, si_no_hay: string): Promise<string | null> {
  let r: Response;
  try {
    r = await f(`${BASE_ZERNIO}/v1/posts/${encodeURIComponent(postId)}`, { headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json' } });
  } catch (e) {
    throw new FalloZernio('sin_conexion', `No pude hablar con Zernio (${(e as Error).message}).`);
  }
  if (r.status === 404) return null;
  if (r.status === 401 || r.status === 403) {
    throw new FalloZernio('clave_caducada', 'Zernio rechaza la clave: está caducada o la han quitado. Vuelve a conectarla en Ajustes.');
  }
  if (!r.ok) throw new FalloZernio(`zernio_${r.status}`, `Zernio respondió ${r.status} al mirar una publicación programada.`);
  const post = ((await r.json().catch(() => ({}))) as { post?: Record<string, unknown> }).post;
  if (!post || post.status !== 'published') return null;
  const redes = (Array.isArray(post.platforms) ? post.platforms : []) as Record<string, unknown>[];
  const suya = redes.find((x) => x.platform === red) ?? redes[0];
  return hora(suya?.publishedAt) ?? hora(post.publishedAt) ?? si_no_hay;
}

/** GET /v1/analytics de una red, página a página (como lib/metricas.ts de la app). */
async function leerAnaliticas(f: typeof fetch, clave: string, red: string, desde: string, hasta: string): Promise<Analitica[]> {
  const todas: Analitica[] = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const url = new URL(`${BASE_ZERNIO}/v1/analytics`);
    url.searchParams.set('platform', red);
    url.searchParams.set('fromDate', desde);
    url.searchParams.set('toDate', hasta);
    url.searchParams.set('page', String(pagina));
    let r: Response;
    try {
      r = await f(url, { headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json' } });
    } catch (e) {
      throw new FalloZernio('sin_conexion', `No pude hablar con Zernio (${(e as Error).message}).`);
    }
    if (r.status === 401 || r.status === 403) {
      throw new FalloZernio('clave_caducada', 'Zernio rechaza la clave: está caducada o la han quitado. Vuelve a conectarla en Ajustes.');
    }
    if (!r.ok) throw new FalloZernio(`zernio_${r.status}`, `Zernio respondió ${r.status} al leer las métricas.`);
    const cuerpo = (await r.json().catch(() => ({}))) as { posts?: unknown[]; pagination?: { pages?: unknown } };
    const posts = (cuerpo.posts ?? []) as Record<string, unknown>[];
    for (const p of posts) {
      const m = (p.analytics ?? {}) as Record<string, unknown>;
      todas.push({
        postId: String(p._id ?? ''),
        latePostId: txt(p.latePostId),
        vistas: num(m.views),
        likes: num(m.likes),
        comentarios: num(m.comments),
        compartidos: num(m.shares),
        guardados: num(m.saves),
        // completionRate es de TikTok («0 elsewhere»): en las demás redes no es un dato.
        retencion: p.platform === 'tiktok' ? num(m.completionRate) : null,
      });
    }
    const paginas = num(cuerpo.pagination?.pages);
    if (paginas !== null ? pagina >= paginas : posts.length < POR_PAGINA) break;
  }
  return todas;
}

export async function leerMetricasHora(o: { central: Central; fetch: typeof fetch; ahora?: Date }): Promise<ResultadoLectura> {
  const ahora = o.ahora ?? new Date();
  const leida_en = ahora.toISOString();
  const hoy = leida_en.slice(0, 10);
  const pubs = await o.central.publicacionesVivas();
  // T4: lo programado con la hora ya pasada también se mira. Si el central no lo da, se leen las publicadas igual.
  let vencidas: PublicacionViva[] = [];
  try {
    vencidas = (await o.central.programadasVencidas?.(leida_en)) ?? [];
  } catch (e) {
    console.error(`[metricas-hora] no pude leer las programadas vencidas: ${(e as Error).message}`);
  }
  const programadas = new Set(vencidas.map((p) => p.id));
  const porPersona = new Map<string, PublicacionViva[]>();
  for (const p of [...pubs, ...vencidas]) porPersona.set(p.persona_id, [...(porPersona.get(p.persona_id) ?? []), p]);

  const resultado: ResultadoLectura = { leidas: 0, personas: porPersona.size, errores: [] };
  const anotar = async (persona_id: string, cliente_id: string, codigo: string, texto: string) => {
    resultado.errores.push({ persona_id, codigo });
    try {
      await o.central.anotarError({ persona_id, cliente_id, sitio: 'metricas-hora', codigo, texto });
    } catch {
      /* si ni eso se puede anotar, se sigue: lo importante es no parar a los demás */
    }
  };

  for (const [persona, suyas] of porPersona) {
    const cliente = suyas[0].cliente_id;
    let clave: string | null;
    try {
      clave = await o.central.claveZernio(persona);
    } catch (e) {
      await anotar(persona, cliente, 'sin_clave', `No pude leer la clave de Zernio de esta persona (${(e as Error).message}).`);
      continue;
    }
    if (!clave) {
      await anotar(persona, cliente, 'sin_clave', 'Esta persona no tiene clave de Zernio en el central: sus métricas no se leen hasta que la conecte en Ajustes.');
      continue;
    }
    const filas: FilaMetrica[] = [];
    try {
      // T4: una programada vencida solo se lee si Zernio ya la da por publicada; entonces se marca así en el central.
      const vivas: PublicacionViva[] = [];
      for (const p of suyas) {
        if (!programadas.has(p.id)) {
          vivas.push(p);
          continue;
        }
        const cuando = await publicadaEn(o.fetch, clave, p.zernio_post_id, p.red, leida_en);
        if (!cuando) continue;
        try {
          await o.central.marcarPublicada?.(p.id, cuando);
        } catch (e) {
          await anotar(persona, cliente, 'guardar', `No pude marcar como publicada una programada en el central (${(e as Error).message}).`);
        }
        vivas.push({ ...p, publicada_en: cuando });
      }
      const redes = [...new Set(vivas.map((p) => p.red))];
      for (const red of redes) {
        const deRed = vivas.filter((p) => p.red === red);
        const desde = deRed.map((p) => p.publicada_en).filter((x): x is string => !!x).sort()[0]?.slice(0, 10) ?? hoy;
        const analiticas = await leerAnaliticas(o.fetch, clave, red, desde, hoy);
        for (const p of deRed) {
          const a = analiticas.find((x) => x.postId === p.zernio_post_id || x.latePostId === p.zernio_post_id);
          // Sin vistas no hay lectura: un 0 falsearía lo ganado (queda la lectura anterior).
          if (!a || a.vistas === null) continue;
          filas.push({
            id: nuevoUlid(ahora.getTime()),
            publicacion_id: p.id,
            leida_en,
            vistas: a.vistas,
            likes: a.likes ?? 0,
            comentarios: a.comentarios ?? 0,
            compartidos: a.compartidos ?? 0,
            guardados: a.guardados,
            retencion: a.retencion,
          });
        }
      }
    } catch (e) {
      const codigo = e instanceof FalloZernio ? e.codigo : 'error';
      await anotar(persona, cliente, codigo, (e as Error).message);
      continue;
    }
    if (!filas.length) continue;
    try {
      await o.central.guardarMetricas(filas);
      resultado.leidas += filas.length;
    } catch (e) {
      await anotar(persona, cliente, 'guardar', `No pude guardar las métricas en el central (${(e as Error).message}).`);
    }
  }
  return resultado;
}
