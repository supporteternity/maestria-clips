// El central visto por la función metricas-hora: PostgREST del Supabase con la clave de servicio (salta la RLS a
// propósito: lee las publicaciones de todos). Sin supabase-js: solo `fetch`, inyectable en las pruebas.
import type { Central, PublicacionViva } from './leer.ts';
import type { LecturaCadencia } from './cadencia.ts';
import { nuevoUlid } from './ulid.ts';

const POR_PAGINA_CENTRAL = 1000;

export function centralPorRest(o: { url: string; clave: string; fetch: typeof fetch }): Central {
  const base = o.url.replace(/\/+$/, '');
  const cabeceras = { apikey: o.clave, Authorization: `Bearer ${o.clave}`, 'Content-Type': 'application/json' };

  async function pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
    const r = await o.fetch(`${base}/rest/v1/${ruta}`, { ...init, headers: { ...cabeceras, ...(init.headers ?? {}) } });
    if (!r.ok) throw new Error(`central ${r.status} en ${ruta.split('?')[0]}: ${(await r.text().catch(() => '')).slice(0, 200)}`);
    return r;
  }

  async function insertar(tabla: string, filas: unknown): Promise<void> {
    await pedir(tabla, { method: 'POST', body: JSON.stringify(filas), headers: { Prefer: 'return=minimal' } });
  }

  // S2-3: PostgREST corta en 1000 filas (max_rows): se pide página a página, por id, hasta vaciar.
  // B5: con `lecturas`, cada publicación trae sus 4 últimas métricas vivas (la más reciente primero) para la cadencia.
  async function todas(filtros: Record<string, string>, lecturas = false): Promise<PublicacionViva[]> {
    type Fila = Omit<PublicacionViva, 'red' | 'zernio_cuenta_id' | 'lecturas'> & {
      cuenta_social: { red: string; zernio_cuenta_id: string | null } | null;
      metrica?: LecturaCadencia[];
    };
    const salida: PublicacionViva[] = [];
    for (let offset = 0; ; offset += POR_PAGINA_CENTRAL) {
      const q = new URLSearchParams({
        select: `id,cliente_id,persona_id,zernio_post_id,publicada_en,creado_en,cuenta_social(red,zernio_cuenta_id)${lecturas ? ',metrica(leida_en,vistas,likes,comentarios,compartidos,guardados)' : ''}`,
        ...(lecturas ? { 'metrica.order': 'leida_en.desc,id.desc', 'metrica.limit': '4', 'metrica.eliminado_en': 'is.null' } : {}),
        ...filtros,
        zernio_post_id: 'not.is.null',
        eliminado_en: 'is.null',
        order: 'id.asc',
        limit: String(POR_PAGINA_CENTRAL),
        offset: String(offset),
      });
      const filas = (await (await pedir(`publicacion?${q}`)).json()) as Fila[];
      for (const { cuenta_social, metrica, ...p } of filas) {
        salida.push({ ...p, red: cuenta_social?.red ?? 'instagram', zernio_cuenta_id: cuenta_social?.zernio_cuenta_id ?? null, ...(lecturas ? { lecturas: metrica ?? [] } : {}) });
      }
      if (filas.length < POR_PAGINA_CENTRAL) return salida;
    }
  }

  return {
    async publicacionesVivas(desde) {
      return await todas({ estado: 'eq.publicada', ...(desde ? { publicada_en: `gte.${desde}` } : {}) }, true);
    },
    async programadasVencidas(hasta, desde) {
      return await todas({ estado: 'eq.pendiente', ...(desde ? { and: `(publicada_en.gte.${desde},publicada_en.lte.${hasta})` } : { publicada_en: `lte.${hasta}` }) });
    },
    async marcarPublicada(id, publicada_en) {
      const q = new URLSearchParams({ id: `eq.${id}`, estado: 'eq.pendiente' });
      await pedir(`publicacion?${q}`, { method: 'PATCH', body: JSON.stringify({ estado: 'publicada', publicada_en }), headers: { Prefer: 'return=minimal' } });
    },
    async claveZernio(persona_id) {
      const r = await pedir('rpc/leer_clave_zernio', { method: 'POST', body: JSON.stringify({ persona: persona_id }) });
      const v = (await r.json()) as unknown;
      return typeof v === 'string' && v.trim() ? v : null;
    },
    async guardarMetricas(filas) {
      await insertar('metrica', filas);
    },
    async avisosDesde(codigo, desde) {
      const q = new URLSearchParams({ select: 'persona_id,creado_en', sitio: 'eq.metricas-hora', codigo: `eq.${codigo}`, creado_en: `gte.${desde}`, order: 'creado_en.desc' });
      return (await (await pedir(`error_app?${q}`)).json()) as { persona_id: string | null; creado_en: string }[];
    },
    async ultimoTope(desde, hasta) {
      // persona_id null: la política error_app_crear obliga persona_id = auth.uid(), así que solo service_role lo escribe.
      const q = new URLSearchParams({
        select: 'texto',
        sitio: 'eq.metricas-hora',
        codigo: 'eq.tope_tiempo',
        persona_id: 'is.null',
        and: `(creado_en.gte.${desde},creado_en.lte.${hasta})`,
        order: 'creado_en.desc',
        limit: '1',
      });
      const filas = (await (await pedir(`error_app?${q}`)).json()) as { texto: string }[];
      return filas[0]?.texto ?? null;
    },
    async anotarError(e) {
      await insertar('error_app', { id: nuevoUlid(), ...e });
    },
  };
}
