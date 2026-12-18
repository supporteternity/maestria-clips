// Un post de Zernio, una sola publicación viva (auditoría del 16-dic, hallazgo nuevo) contra el Supabase LOCAL.
// Antes, dos filas vivas con el mismo zernio_post_id recibían las dos la misma lectura horaria y el post se cobraba dos
// veces. Zernio inyectado: nunca de verdad.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo, HUGO } from './ayuda';
import { leerMetricasHora, type Central } from '../supabase/functions/metricas-hora/leer.ts';
import { centralPorRest } from '../supabase/functions/metricas-hora/central-rest.ts';
import { analiticasGrabadas } from '../supabase/functions/metricas-hora/grabadas.ts';

const LUCIA = '00000000-0000-4000-a000-000000000006';
const CUENTA_LUCIA = '01JCUENTAHUGOLUCIA0000000';
const sufijo = `${Date.now()}`.slice(-8);
const PRIMERA = `01JZPUNICA1${sufijo}000000`.slice(0, 26);
const SEGUNDA = `01JZPUNICA2${sufijo}000000`.slice(0, 26);
const BORRADA = `01JZPUNICA3${sufijo}000000`.slice(0, 26);
const MIAS = [PRIMERA, SEGUNDA, BORRADA];
const POST = `z-unico-${sufijo}`;
const HORA = new Date(Date.now() - 3_600_000).toISOString(); // fija: un reintento repite la misma fila

function claves(): { url: string; servicio: string } {
  const carpeta = join(dirname(fileURLToPath(import.meta.url)), '..');
  const salida = execFileSync('supabase', ['status', '-o', 'env', '--workdir', carpeta], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const v = (k: string) => new RegExp(`^${k}="?([^"\\n]+)"?$`, 'm').exec(salida)?.[1] ?? '';
  const url = v('API_URL');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error(`Solo contra el local, no contra ${url}`);
  return { url, servicio: v('SERVICE_ROLE_KEY') || v('SECRET_KEY') };
}

const fila = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  cliente_id: HUGO,
  cuenta_social_id: CUENTA_LUCIA,
  persona_id: LUCIA,
  version_id: `v-${id}`,
  huella_dhash: `h-${id}`,
  tipo: 'feed',
  estado: 'publicada',
  publicada_en: HORA,
  zernio_post_id: POST,
  ...extra,
});

beforeAll(async () => {
  const { error } = await (await entrarComo('lucia@prueba.local')).rpc('guardar_clave_zernio', { clave: 'clave-simulada-lucia@prueba.local' });
  if (error) throw new Error(error.message);
});

afterAll(async () => {
  const s = clienteServicio();
  await s.from('metrica').delete().in('publicacion_id', MIAS);
  await s.from('publicacion').delete().in('id', MIAS);
});

describe('zernio_post_id único entre las publicaciones vivas', () => {
  it('un segundo insert vivo con el mismo post da 23505, tanto con la sesión de la app como con el servicio', async () => {
    const lucia = await entrarComo('lucia@prueba.local');
    expect((await lucia.from('publicacion').upsert(fila(PRIMERA), { onConflict: 'id' })).error).toBeNull();
    expect((await lucia.from('publicacion').upsert(fila(SEGUNDA), { onConflict: 'id' })).error?.code).toBe('23505');
    expect((await clienteServicio().from('publicacion').insert(fila(SEGUNDA))).error?.code).toBe('23505');
    // Repetir el upsert de la misma fila (reintento de la bandeja) sigue valiendo.
    expect((await lucia.from('publicacion').upsert(fila(PRIMERA), { onConflict: 'id' })).error).toBeNull();
  });

  it('una borrada (borrado suave) puede repetir el post; sin post no se compara', async () => {
    expect((await clienteServicio().from('publicacion').insert(fila(BORRADA, { eliminado_en: new Date().toISOString() }))).error).toBeNull();
    const s = clienteServicio();
    const a = await s.from('publicacion').insert(fila(SEGUNDA, { estado: 'fallida', publicada_en: null, zernio_post_id: null }));
    expect(a.error).toBeNull();
  });

  it('la lectura horaria guarda una sola métrica para ese post', async () => {
    // De un clipper sube pendiente (20261224000100): la da por publicada el servicio (aquí, a mano).
    expect((await clienteServicio().from('publicacion').update({ estado: 'publicada' }).eq('id', PRIMERA)).error).toBeNull();
    const { url, servicio } = claves();
    const rest = centralPorRest({ url, clave: servicio, fetch });
    const central: Central = {
      ...rest,
      publicacionesVivas: async () => (await rest.publicacionesVivas()).filter((p) => MIAS.includes(p.id)),
      programadasVencidas: async () => [],
    };
    const base = analiticasGrabadas.cuerpo.posts[0];
    const zernio = (async () =>
      Response.json({ posts: [{ ...base, _id: POST, latePostId: null, analytics: { ...base.analytics, views: 500 } }], pagination: { pages: 1 } })) as typeof fetch;
    const r = await leerMetricasHora({ central, fetch: zernio });
    expect(r).toMatchObject({ leidas: 1, errores: [] });
    const { data } = await clienteServicio().from('metrica').select('publicacion_id, vistas').in('publicacion_id', MIAS);
    expect(data).toEqual([{ publicacion_id: PRIMERA, vistas: 500 }]);
  });
});
