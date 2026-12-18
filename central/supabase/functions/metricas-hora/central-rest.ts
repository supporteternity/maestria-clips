// El central visto por la función metricas-hora: PostgREST del Supabase con la clave de servicio (salta la RLS a
// propósito: lee las publicaciones de todos). Sin supabase-js: solo `fetch`, inyectable en las pruebas.
import type { Central, PublicacionViva } from './leer.ts';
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
  async function todas(filtros: Record<string, string>): Promise<PublicacionViva[]> {
    type Fila = Omit<PublicacionViva, 'red' | 'zernio_cuenta_id'> & { cuenta_social: { red: string; zernio_cuenta_id: string | null } | null };
    const salida: PublicacionViva[] = [];
    for (let offset = 0; ; offset += POR_PAGINA_CENTRAL) {
      const q = new URLSearchParams({
        select: 'id,cliente_id,persona_id,zernio_post_id,publicada_en,creado_en,cuenta_social(red,zernio_cuenta_id)',
        ...filtros,
        zernio_post_id: 'not.is.null',
        eliminado_en: 'is.null',
        order: 'id.asc',
        limit: String(POR_PAGINA_CENTRAL),
        offset: String(offset),
      });
      const filas = (await (await pedir(`publicacion?${q}`)).json()) as Fila[];
      for (const { cuenta_social, ...p } of filas) {
        salida.push({ ...p, red: cuenta_social?.red ?? 'instagram', zernio_cuenta_id: cuenta_social?.zernio_cuenta_id ?? null });
      }
      if (filas.length < POR_PAGINA_CENTRAL) return salida;
    }
  }

  return {
    async publicacionesVivas(desde) {
      return await todas({ estado: 'eq.publicada', ...(desde ? { publicada_en: `gte.${desde}` } : {}) });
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
    async anotarError(e) {
      await insertar('error_app', { id: nuevoUlid(), ...e });
    },
  };
}
