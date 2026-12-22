// Núcleo de la función metricas-hora (F5a, V2-FR-040): lee de Zernio las métricas de todas las publicaciones vivas del
// central, persona a persona, con la clave de Zernio de cada una (Vault, leer_clave_zernio), e inserta una `metrica`
// por publicación leída. Sin ninguna app abierta: lo lanza pg_cron cada hora.
// B5: cada pasada solo lee las publicadas a las que les toca por su edad, su racha sin cambios y los hitos (cadencia.ts).
// Review Focus 3: si a una persona le falta la clave, la tiene caducada o Zernio falla, se anota un `error_app` con su
// persona y se sigue con las demás; nunca se para.
// Sin dependencias ni APIs de Deno: el central y `fetch` llegan inyectados (deno test y vitest lo importan igual).
import { nuevoUlid } from './ulid.ts';
import { proximaLecturaEn, toca, type LecturaCadencia } from './cadencia.ts';

export const BASE_ZERNIO = 'https://zernio.com/api';
const POR_PAGINA = 50;
// Auditoría 18-dic: se pagina hasta la última página. Este tope solo protege de una API que no acabe nunca (50 000 posts
// por red y persona); si se llega, se anota tope_paginas.
const MAX_PAGINAS = 1000;
// Arreglos tanda 1: pg_net corta a los 120 s (20261216006600_metricas.sql). Se para antes, se guarda lo leído y la hora
// siguiente empieza por quien se quedó sin leer (rotación con el aviso tope_tiempo).
export const PRESUPUESTO_MS = 90_000;
const ROTACION_MS = 90 * 60_000;
// Revisión: ninguna llamada a Zernio pasa de 20 s ni del presupuesto que queda (90 + 20 < 120 s de pg_net).
const MAX_LLAMADA_MS = 20_000;

export interface PublicacionViva {
  id: string;
  cliente_id: string;
  persona_id: string;
  zernio_post_id: string;
  publicada_en: string | null;
  /** Red de su cuenta social (instagram, tiktok, youtube, facebook): el `platform` de Zernio. */
  red: string;
  /** S2-2: el accountId de Zernio de su cuenta social (null si no lo tiene: entonces no se puede comprobar). */
  zernio_cuenta_id?: string | null;
  /** S2-2: cuándo la creó el central (lo fija él, no la app). */
  creado_en?: string;
  /** B5: sus 4 últimas lecturas, la más reciente primero. Sin el campo, toca leerla (como antes de la cadencia). */
  lecturas?: LecturaCadencia[];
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
  /** null en tope_tiempo: es de toda la lectura (solo lo ve el superadmin) y nadie con sesión puede escribir uno así. */
  persona_id: string | null;
  cliente_id: string | null;
  sitio: 'metricas-hora';
  codigo: string;
  texto: string;
}

/** Lo que la función necesita del central (en producción, PostgREST con service_role: central-rest.ts). */
export interface Central {
  /** S2-3: todas (por páginas) las publicadas desde `desde` (sin `desde`, todas: así se lee la lectura horaria). */
  publicacionesVivas(desde?: string): Promise<PublicacionViva[]>;
  /** T4: las `pendiente` con id de Zernio y la hora programada ya pasada (`desde <= publicada_en <= hasta`). */
  programadasVencidas?(hasta: string, desde?: string): Promise<PublicacionViva[]>;
  /** T4: Zernio la da por publicada: `publicada` con su hora (solo si sigue `pendiente`). */
  marcarPublicada?(id: string, publicada_en: string): Promise<void>;
  claveZernio(persona_id: string): Promise<string | null>;
  guardarMetricas(filas: FilaMetrica[]): Promise<void>;
  anotarError(e: ErrorCentral): Promise<void>;
  /** Arreglos tanda 1: avisos de metricas-hora con ese código desde esa hora, el último primero (sin_clave). */
  avisosDesde?(codigo: string, desde: string): Promise<{ persona_id: string | null; creado_en: string }[]>;
  /** Revisión: el texto del último tope_tiempo SIN persona entre `desde` y `hasta` (la rotación), o null. */
  ultimoTope?(desde: string, hasta: string): Promise<string | null>;
}

export interface ResultadoLectura {
  leidas: number;
  personas: number;
  errores: { persona_id: string | null; codigo: string }[];
}

class FalloZernio extends Error {
  constructor(public codigo: string, texto: string) {
    super(texto);
  }
}

/** S2-2: margen entre crear la fila y publicar en Zernio (la bandeja puede tardar días en subirla sin red). */
const MARGEN_CREADA_MS = 7 * 24 * 3_600_000;
const DIA_MS = 24 * 3_600_000;

/**
 * Desde cuándo se miran las programadas vencidas: 90 días o el día 1 del mes anterior, lo antes. Las publicadas se leen
 * todas (auditoría 18-dic): la spec paga las vistas ganadas en el mes aunque el post sea viejo.
 */
export function desdeLectura(ahora: Date): string {
  const noventa = ahora.getTime() - 90 * DIA_MS;
  const mesAnterior = Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() - 1, 1);
  return new Date(Math.min(noventa, mesAnterior)).toISOString();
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

/** accountId de Zernio: texto, o el objeto de la cuenta con su `_id`. */
function idCuenta(v: unknown): string | null {
  if (typeof v === 'string' && v) return v;
  return v && typeof v === 'object' ? txt((v as Record<string, unknown>)._id) : null;
}

/**
 * T4: GET /v1/posts/:id. Devuelve la hora de publicación si Zernio la da por publicada (la de su red, o la del post, o
 * `si_no_hay`); null si aún no (programada, en cola, fallida) o si no la encuentra (404).
 * S2-2: 'ajena' si está publicada pero no en la cuenta de la fila (o la cuenta no tiene accountId) o mucho antes de crear
 * la fila: no es esta publicación y no se cobra.
 */
async function publicadaEn(f: typeof fetch, clave: string, p: PublicacionViva, si_no_hay: string, signal: AbortSignal): Promise<string | null | 'ajena'> {
  let r: Response;
  try {
    r = await f(`${BASE_ZERNIO}/v1/posts/${encodeURIComponent(p.zernio_post_id)}`, { headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json' }, signal });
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
  const suya = redes.find((x) => x.platform === p.red) ?? redes[0];
  if (!p.zernio_cuenta_id || idCuenta(suya?.accountId) !== p.zernio_cuenta_id) return 'ajena';
  const cuando = hora(suya?.publishedAt) ?? hora(post.publishedAt) ?? si_no_hay;
  const creada = p.creado_en ? Date.parse(p.creado_en) : NaN;
  if (Number.isFinite(creada) && Date.parse(cuando) < creada - MARGEN_CREADA_MS) return 'ajena';
  return cuando;
}

/** GET /v1/analytics de una red, página a página (como lib/metricas.ts de la app), por id de Zernio (_id y latePostId). */
async function leerAnaliticas(
  f: typeof fetch,
  clave: string,
  red: string,
  desde: string,
  hasta: string,
  restante: () => number,
): Promise<{ porId: Map<string, Analitica>; fin: 'ok' | 'cortada' | 'tiempo' }> {
  const porId = new Map<string, Analitica>();
  let anterior = '';
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const ms = restante();
    if (ms <= 0) return { porId, fin: 'tiempo' };
    const url = new URL(`${BASE_ZERNIO}/v1/analytics`);
    url.searchParams.set('platform', red);
    url.searchParams.set('fromDate', desde);
    url.searchParams.set('toDate', hasta);
    url.searchParams.set('page', String(pagina));
    let r: Response;
    try {
      r = await f(url, { headers: { Authorization: `Bearer ${clave}`, Accept: 'application/json' }, signal: AbortSignal.timeout(Math.min(MAX_LLAMADA_MS, ms)) });
    } catch (e) {
      throw new FalloZernio('sin_conexion', `No pude hablar con Zernio (${(e as Error).message}).`);
    }
    if (r.status === 401 || r.status === 403) {
      throw new FalloZernio('clave_caducada', 'Zernio rechaza la clave: está caducada o la han quitado. Vuelve a conectarla en Ajustes.');
    }
    if (!r.ok) throw new FalloZernio(`zernio_${r.status}`, `Zernio respondió ${r.status} al leer las métricas.`);
    const cuerpo = (await r.json().catch(() => ({}))) as { posts?: unknown[]; pagination?: { pages?: unknown } };
    const posts = (cuerpo.posts ?? []) as Record<string, unknown>[];
    // Una página vacía es el fin de esa red, diga lo que diga `pages`.
    if (!posts.length) return { porId, fin: 'ok' };
    // Una página igual a la anterior: Zernio no avanza (no se sigue pidiendo lo mismo); se avisa como un tope.
    const ids = posts.map((p) => String(p._id ?? '')).join(',');
    if (ids === anterior) return { porId, fin: 'cortada' };
    anterior = ids;
    for (const p of posts) {
      const m = (p.analytics ?? {}) as Record<string, unknown>;
      const a: Analitica = {
        postId: String(p._id ?? ''),
        latePostId: txt(p.latePostId),
        vistas: num(m.views),
        likes: num(m.likes),
        comentarios: num(m.comments),
        compartidos: num(m.shares),
        guardados: num(m.saves),
        // completionRate es de TikTok («0 elsewhere»): en las demás redes no es un dato.
        retencion: p.platform === 'tiktok' ? num(m.completionRate) : null,
      };
      // Como el find de antes: gana el primero que casa.
      for (const k of [a.postId, a.latePostId]) if (k && !porId.has(k)) porId.set(k, a);
    }
    const paginas = num(cuerpo.pagination?.pages);
    if (paginas !== null ? pagina >= paginas : posts.length < POR_PAGINA) return { porId, fin: 'ok' };
  }
  return { porId, fin: 'cortada' };
}

export async function leerMetricasHora(o: { central: Central; fetch: typeof fetch; ahora?: Date; reloj?: () => number }): Promise<ResultadoLectura> {
  const ahora = o.ahora ?? new Date();
  const reloj = o.reloj ?? Date.now;
  const inicio = reloj();
  const restante = () => PRESUPUESTO_MS - (reloj() - inicio);
  const agotado = () => restante() <= 0;
  const leida_en = ahora.toISOString();
  const hoy = leida_en.slice(0, 10);
  const desdeCentral = desdeLectura(ahora);
  // B5: solo las que tocan; una persona sin ninguna (ni programadas) no entra en porPersona y se salta entera.
  const pubs = (await o.central.publicacionesVivas()).filter((p) => !p.lecturas || toca(proximaLecturaEn(p.publicada_en, p.lecturas), ahora));
  // T4: lo programado con la hora ya pasada también se mira. Si el central no lo da, se leen las publicadas igual.
  let vencidas: PublicacionViva[] = [];
  try {
    vencidas = (await o.central.programadasVencidas?.(leida_en, desdeCentral)) ?? [];
  } catch (e) {
    const texto = `No pude leer las programadas vencidas: ninguna pasa a publicada esta hora (${(e as Error).message}).`;
    console.error(`[metricas-hora] ${texto}`);
    // Hallazgo 16: que salga en Errores (sin persona, como tope_tiempo: es de toda la lectura). Si ni eso se puede, se sigue.
    try {
      await o.central.anotarError({ persona_id: null, cliente_id: null, sitio: 'metricas-hora', codigo: 'programadas', texto });
    } catch {
      /* lo importante es leer las publicadas igual */
    }
  }
  const programadas = new Set(vencidas.map((p) => p.id));
  const porPersona = new Map<string, PublicacionViva[]>();
  for (const lista of [pubs, vencidas]) {
    for (const p of lista) {
      const suyas = porPersona.get(p.persona_id);
      if (suyas) suyas.push(p);
      else porPersona.set(p.persona_id, [p]);
    }
  }

  const resultado: ResultadoLectura = { leidas: 0, personas: porPersona.size, errores: [] };
  if (!porPersona.size) return resultado;
  const anotar = async (persona_id: string | null, cliente_id: string | null, codigo: string, texto: string, escribir = true) => {
    resultado.errores.push({ persona_id, codigo });
    if (!escribir) return;
    try {
      await o.central.anotarError({ persona_id, cliente_id, sitio: 'metricas-hora', codigo, texto });
    } catch {
      /* si ni eso se puede anotar, se sigue: lo importante es no parar a los demás */
    }
  };
  const avisos = async (codigo: string, haceMs: number) => {
    try {
      return (await o.central.avisosDesde?.(codigo, new Date(ahora.getTime() - haceMs).toISOString())) ?? [];
    } catch (e) {
      console.error(`[metricas-hora] no pude leer los avisos ${codigo}: ${(e as Error).message}`);
      return [];
    }
  };
  const guardar = async (persona: string, cliente: string, filas: FilaMetrica[]) => {
    if (!filas.length) return;
    try {
      await o.central.guardarMetricas(filas);
      resultado.leidas += filas.length;
    } catch (e) {
      await anotar(persona, cliente, 'guardar', `No pude guardar las métricas en el central (${(e as Error).message}).`);
    }
  };

  // Rotación: por id, empezando por la primera que se quedó sin leer la hora anterior (o la siguiente si ya no está).
  // El puntero va en el texto de un tope_tiempo sin persona: nadie con sesión puede escribir uno (error_app_crear).
  const personas = [...porPersona.keys()].sort();
  let ultimo: string | null = null;
  try {
    ultimo = (await o.central.ultimoTope?.(new Date(ahora.getTime() - ROTACION_MS).toISOString(), leida_en)) ?? null;
  } catch (e) {
    console.error(`[metricas-hora] no pude leer el último tope_tiempo: ${(e as Error).message}`);
  }
  const puntero = ultimo ? /\[siguiente: ([^\]]+)\]/.exec(ultimo)?.[1] : undefined;
  const corte = puntero ? personas.findIndex((p) => p >= puntero) : -1;
  const orden = corte > 0 ? [...personas.slice(corte), ...personas.slice(0, corte)] : personas;
  // sin_clave: una vez al día por persona.
  const yaSinClave = new Set((await avisos('sin_clave', DIA_MS)).map((a) => a.persona_id));
  const avisarTope = async (desde: number, aMedias: boolean) => {
    const quedan = orden.slice(desde);

    await anotar(
      null,
      null,
      'tope_tiempo',
      `Se acabó el tiempo de esta hora (${PRESUPUESTO_MS / 1000} s): ${quedan.length} persona(s) sin leer${aMedias ? ' y 1 a medias' : ''}. Lo leído está guardado; la hora siguiente empieza por ellas.${quedan.length ? ` [siguiente: ${quedan[0]}]` : ''}`,
    );
  };

  for (let k = 0; k < orden.length; k++) {
    if (agotado()) {
      await avisarTope(k, false);
      break;
    }
    const persona = orden[k];
    const suyas = porPersona.get(persona)!;
    const cliente = suyas[0].cliente_id;
    let clave: string | null;
    try {
      clave = await o.central.claveZernio(persona);
    } catch (e) {
      await anotar(persona, cliente, 'sin_clave', `No pude leer la clave de Zernio de esta persona (${(e as Error).message}).`, !yaSinClave.has(persona));
      continue;
    }
    if (!clave) {
      await anotar(persona, cliente, 'sin_clave', 'Esta persona no tiene clave de Zernio en el central: sus métricas no se leen hasta que la conecte en Ajustes.', !yaSinClave.has(persona));
      continue;
    }
    // T4: una programada vencida solo se lee si Zernio ya la da por publicada; entonces se marca así en el central.
    const porRed = new Map<string, PublicacionViva[]>();
    try {
      let ajenas = 0;
      let fallo: Error | null = null;
      for (const p0 of suyas) {
        let p = p0;
        if (programadas.has(p.id)) {
          // Sin tiempo, las programadas que faltan esperan a la hora siguiente (siguen pendientes).
          if (agotado()) continue;
          let cuando: string | null | 'ajena';
          try {
            cuando = await publicadaEn(o.fetch, clave, p, leida_en, AbortSignal.timeout(Math.min(MAX_LLAMADA_MS, restante())));
          } catch (e) {
            // Revisión: un fallo solo salta esa programada; una clave rechazada corta la persona (catch de fuera).
            if (e instanceof FalloZernio && e.codigo === 'clave_caducada') throw e;
            fallo ??= e as Error;
            continue;
          }
          if (cuando === 'ajena') ajenas += 1;
          if (!cuando || cuando === 'ajena') continue;
          try {
            await o.central.marcarPublicada?.(p.id, cuando);
          } catch (e) {
            await anotar(persona, cliente, 'guardar', `No pude marcar como publicada una programada en el central (${(e as Error).message}).`);
          }
          p = { ...p, publicada_en: cuando };
        }
        const deRed = porRed.get(p.red);
        if (deRed) deRed.push(p);
        else porRed.set(p.red, [p]);
      }
      if (fallo) await anotar(persona, cliente, fallo instanceof FalloZernio ? fallo.codigo : 'error', fallo.message);
      if (ajenas) {
        await anotar(persona, cliente, 'post_no_verificado', `${ajenas} publicación(es) no se dan por publicadas: Zernio las tiene en otra cuenta, la cuenta no tiene su id de Zernio o se publicaron antes de subirlas.`);
      }
    } catch (e) {
      await anotar(persona, cliente, e instanceof FalloZernio ? e.codigo : 'error', (e as Error).message);
      continue;
    }
    let sinTiempo = false;
    for (const [red, deRed] of porRed) {
      let desde = hoy;
      for (const p of deRed) if (p.publicada_en && p.publicada_en.slice(0, 10) < desde) desde = p.publicada_en.slice(0, 10);
      let leidas: Awaited<ReturnType<typeof leerAnaliticas>>;
      try {
        leidas = await leerAnaliticas(o.fetch, clave, red, desde, hoy, restante);
      } catch (e) {
        // Un fallo en una red solo afecta a esa red; una clave rechazada vale para todas.
        const codigo = e instanceof FalloZernio ? e.codigo : 'error';
        await anotar(persona, cliente, codigo, (e as Error).message);
        if (codigo === 'clave_caducada') break;
        continue;
      }
      if (leidas.fin === 'cortada') {
        await anotar(persona, cliente, 'tope_paginas', `No leí todas las analíticas de ${red}: Zernio tiene más de ${MAX_PAGINAS * POR_PAGINA} posts en estas fechas o repitió una página. Las publicaciones que faltan no se han leído esta hora.`);
      }
      const filas: FilaMetrica[] = [];
      for (const p of deRed) {
        const a = leidas.porId.get(p.zernio_post_id);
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
      await guardar(persona, cliente, filas);
      if (leidas.fin === 'tiempo') {
        sinTiempo = true;
        break;
      }
    }
    if (sinTiempo) {
      await avisarTope(k + 1, true);
      break;
    }
  }
  return resultado;
}
