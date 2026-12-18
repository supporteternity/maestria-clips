// T4 (hallazgo 3 de la auditoría v2) contra el Supabase LOCAL: lo programado que sube la app (estado «pendiente» con su
// hora) lo ven las reglas de los otros equipos y deja de contar al fallar; y la lectura horaria marca publicada una
// programada vencida que Zernio da por publicada. Zernio inyectado: nunca de verdad.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda';
import { leerMetricasHora, type Central } from '../supabase/functions/metricas-hora/leer.ts';
import { centralPorRest } from '../supabase/functions/metricas-hora/central-rest.ts';
import { analiticasGrabadas } from '../supabase/functions/metricas-hora/grabadas.ts';

// T6 (20261218001200): Mateo está en prueba y ya no publica directo; sube Lucía (clipper con check) y mira Mateo.
const LUCIA = '00000000-0000-4000-a000-000000000006';
const OFICIAL = '01JCUENTAHUGOOFICIAL00000'; // compartida: Mateo y Lucía la ven
const sufijo = `${Date.now()}`.slice(-8);
const PROGRAMADA = `01JT4PROGRAMA${sufijo}`;
const VENCIDA = `01JT4VENCIDAA${sufijo}`;
const MIAS = [PROGRAMADA, VENCIDA];
const enMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

function claves(): { url: string; servicio: string } {
  const carpeta = join(dirname(fileURLToPath(import.meta.url)), '..');
  const salida = execFileSync('supabase', ['status', '-o', 'env', '--workdir', carpeta], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const v = (k: string) => new RegExp(`^${k}="?([^"\\n]+)"?$`, 'm').exec(salida)?.[1] ?? '';
  const url = v('API_URL');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error(`Solo contra el local, no contra ${url}`);
  return { url, servicio: v('SERVICE_ROLE_KEY') || v('SECRET_KEY') };
}

/** Como la sube la app (bandeja.ts → filaPublicacion), con la sesión de Lucía. */
async function subirComoApp(fila: { id: string; estado: string; publicada_en: string | null; zernio_post_id: string | null }) {
  const lucia = await entrarComo('lucia@prueba.local');
  const r = await lucia.from('publicacion').upsert(
    { cliente_id: HUGO, cuenta_social_id: OFICIAL, persona_id: LUCIA, version_id: `v-${fila.id}`, huella_dhash: `h-${fila.id}`, tipo: 'trial', eliminado_en: null, ...fila },
    { onConflict: 'id' },
  );
  if (r.error) throw new Error(r.error.message);
}

beforeAll(async () => {
  const { error } = await (await entrarComo('lucia@prueba.local')).rpc('guardar_clave_zernio', { clave: 'clave-simulada-lucia@prueba.local' });
  if (error) throw new Error(error.message);
});

afterAll(async () => {
  const s = clienteServicio();
  await s.from('metrica').delete().in('publicacion_id', MIAS);
  await s.from('publicacion').delete().in('id', MIAS);
  await s.from('cuenta_social').update({ zernio_cuenta_id: null }).eq('id', OFICIAL);
});

describe('lo programado en el central (T4)', () => {
  it('una programada de Lucía la ve Mateo en publicaciones_de_cuenta; al fallar, deja de verla', async () => {
    await subirComoApp({ id: PROGRAMADA, estado: 'pendiente', publicada_en: enMin(120), zernio_post_id: 'z-t4-prog' });
    const mateo = await entrarComo('mateo@prueba.local');
    const ver = async () => {
      const { data, error } = await mateo.rpc('publicaciones_de_cuenta', { cuenta: OFICIAL, desde: enMin(-60) });
      if (error) throw new Error(error.message);
      return (data as { id: string }[]).map((x) => x.id);
    };
    expect(await ver()).toContain(PROGRAMADA);
    await subirComoApp({ id: PROGRAMADA, estado: 'fallida', publicada_en: null, zernio_post_id: 'z-t4-prog' });
    expect(await ver()).not.toContain(PROGRAMADA);
  });

  it('la lectura horaria marca publicada una programada vencida que Zernio da por publicada y guarda su métrica', async () => {
    // S2-2: solo se da por publicada si Zernio la tiene en la cuenta de la fila.
    expect((await clienteServicio().from('cuenta_social').update({ zernio_cuenta_id: 'zc-oficial-t4' }).eq('id', OFICIAL)).error).toBeNull();
    await subirComoApp({ id: VENCIDA, estado: 'pendiente', publicada_en: enMin(-10), zernio_post_id: 'z-t4-venc' });
    const { url, servicio } = claves();
    const rest = centralPorRest({ url, clave: servicio, fetch });
    // Solo las de esta prueba: el resto de la semilla no se toca.
    const central: Central = {
      ...rest,
      publicacionesVivas: async (d) => (await rest.publicacionesVivas(d)).filter((p) => MIAS.includes(p.id)),
      programadasVencidas: async (h, d) => (await rest.programadasVencidas!(h, d)).filter((p) => MIAS.includes(p.id)),
    };
    const cuando = enMin(-9);
    const zernio = (async (entrada: string | URL | Request) => {
      const u = new URL(String(entrada));
      if (u.pathname === '/api/v1/posts/z-t4-venc') return Response.json({ post: { _id: 'z-t4-venc', status: 'published', publishedAt: cuando, platforms: [{ platform: 'instagram', accountId: 'zc-oficial-t4', publishedAt: cuando }] } });
      const base = analiticasGrabadas.cuerpo.posts[0];
      return Response.json({ posts: [{ ...base, _id: 'z-t4-venc', latePostId: null, analytics: { ...base.analytics, views: 77 } }], pagination: { pages: 1 } });
    }) as typeof fetch;
    const r = await leerMetricasHora({ central, fetch: zernio });
    expect(r).toMatchObject({ leidas: 1, errores: [] });
    const { data } = await clienteServicio().from('publicacion').select('estado, publicada_en').eq('id', VENCIDA).single();
    expect(data!.estado).toBe('publicada');
    expect(new Date(data!.publicada_en as string).toISOString()).toBe(cuando);
    const { data: m } = await clienteServicio().from('metrica').select('vistas').eq('publicacion_id', VENCIDA);
    expect(m).toEqual([{ vistas: 77 }]);
  });
});
