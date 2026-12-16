// El central visto por la función metricas-hora: PostgREST del Supabase con la clave de servicio (salta la RLS a
// propósito: lee las publicaciones de todos). Sin supabase-js: solo `fetch`, inyectable en las pruebas.
import type { Central, PublicacionViva } from './leer.ts';
import { nuevoUlid } from './ulid.ts';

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

  return {
    async publicacionesVivas() {
      const q = new URLSearchParams({
        select: 'id,cliente_id,persona_id,zernio_post_id,publicada_en,cuenta_social(red)',
        estado: 'eq.publicada',
        zernio_post_id: 'not.is.null',
        eliminado_en: 'is.null',
        order: 'publicada_en.asc,id.asc',
      });
      const filas = (await (await pedir(`publicacion?${q}`)).json()) as (Omit<PublicacionViva, 'red'> & { cuenta_social: { red: string } | null })[];
      return filas.map(({ cuenta_social, ...p }) => ({ ...p, red: cuenta_social?.red ?? 'instagram' }));
    },
    async programadasVencidas(hasta) {
      const q = new URLSearchParams({
        select: 'id,cliente_id,persona_id,zernio_post_id,publicada_en,cuenta_social(red)',
        estado: 'eq.pendiente',
        zernio_post_id: 'not.is.null',
        eliminado_en: 'is.null',
        publicada_en: `lte.${hasta}`,
        order: 'publicada_en.asc,id.asc',
      });
      const filas = (await (await pedir(`publicacion?${q}`)).json()) as (Omit<PublicacionViva, 'red'> & { cuenta_social: { red: string } | null })[];
      return filas.map(({ cuenta_social, ...p }) => ({ ...p, red: cuenta_social?.red ?? 'instagram' }));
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
