// F5a (A6): la función metricas-hora contra el Supabase LOCAL, sin ninguna app abierta.
// 1) El núcleo con el central de verdad (PostgREST + Vault) y Zernio grabado: dos clippers con clave se leen; Ana, sin
//    clave, deja un error_app con su persona (Review Focus 3).
// 2) pg_cron de verdad: la función corre con `deno run` (MCLIPS_SIMULAR=1, nunca Zernio real) y un trabajo de pg_cron
//    cada 5 s llama a lanzar_metricas_hora() → pg_net → función → metrica. El trabajo de cada hora queda programado.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteServicio, entrarComo } from './ayuda';
import { leerMetricasHora } from '../supabase/functions/metricas-hora/leer.ts';
import { centralPorRest } from '../supabase/functions/metricas-hora/central-rest.ts';
import { analiticasGrabadas } from '../supabase/functions/metricas-hora/grabadas.ts';

const MATEO = '00000000-0000-4000-a000-000000000005';
const ANA = '00000000-0000-4000-a000-000000000007';
const PUB_MATEO = '01JPUBHUGOMATEO000000000';
const PUB_LUCIA = '01JPUBHUGOLUCIA000000000';
const PUB_ANA = '01JPUBCRISANA0000000000';
const POST = analiticasGrabadas.cuerpo.posts[0]._id;
const POST_LUCIA = analiticasGrabadas.cuerpo.posts[0].latePostId;
const PUERTO = 4466; // el puerto del agente 66
const CARPETA_CENTRAL = join(dirname(fileURLToPath(import.meta.url)), '..');
const FUNCION = join(CARPETA_CENTRAL, 'supabase', 'functions', 'metricas-hora', 'index.ts');

function claves(): { url: string; servicio: string } {
  const salida = execFileSync('supabase', ['status', '-o', 'env', '--workdir', CARPETA_CENTRAL], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const v = (k: string) => new RegExp(`^${k}="?([^"\\n]+)"?$`, 'm').exec(salida)?.[1] ?? '';
  const url = v('API_URL');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error(`Solo contra el local, no contra ${url}`);
  return { url, servicio: v('SERVICE_ROLE_KEY') || v('SECRET_KEY') };
}

/** SQL directo en la base local (pg_cron no está en la API). Solo el contenedor de este proyecto. */
function sql(consulta: string): string {
  const db = execFileSync('docker', ['ps', '--filter', 'name=supabase_db_maestria-clips', '--format', '{{.Names}}'], { encoding: 'utf8' }).trim();
  if (!db) throw new Error('No encuentro el contenedor supabase_db_maestria-clips');
  return execFileSync('docker', ['exec', db, 'psql', '-U', 'postgres', '-d', 'postgres', '-Atc', consulta], { encoding: 'utf8' }).trim();
}

async function metricasDe(publicacion: string): Promise<{ vistas: number }[]> {
  const { data, error } = await clienteServicio().from('metrica').select('vistas').eq('publicacion_id', publicacion);
  if (error) throw new Error(error.message);
  return data as { vistas: number }[];
}

beforeAll(async () => {
  // Independiente de otras pruebas: se empieza sin métricas ni errores de metricas-hora.
  const s = clienteServicio();
  for (const r of [
    await s.from('metrica').delete().in('publicacion_id', [PUB_MATEO, PUB_LUCIA, PUB_ANA]),
    await s.from('error_app').delete().eq('sitio', 'metricas-hora'),
  ])
    if (r.error) throw new Error(r.error.message);
  // Mateo y Lucía guardan su clave (simulada) en Vault; Ana no.
  for (const email of ['mateo@prueba.local', 'lucia@prueba.local']) {
    const { error } = await (await entrarComo(email)).rpc('guardar_clave_zernio', { clave: `clave-simulada-${email}` });
    if (error) throw new Error(error.message);
  }
  // Un post de Zernio, una publicación viva (20261218002100): cada una con su id. Mateo con el _id del post grabado y
  // Lucía con su latePostId (el lector acepta los dos), así la respuesta grabada (también con MCLIPS_SIMULAR=1) les da
  // métrica a los dos. Ana no tiene clave: su id da igual.
  for (const [id, post] of [[PUB_MATEO, POST], [PUB_LUCIA, POST_LUCIA], [PUB_ANA, `${POST}-ana`]]) {
    const { error } = await clienteServicio().from('publicacion').update({ zernio_post_id: post }).eq('id', id);
    if (error) throw new Error(error.message);
  }
});

// La semilla no trae métricas: lo que escriben aquí la función y el cron se quita al acabar, para no cambiar los números
// de otras pruebas (clippers.test suma la última lectura de estas mismas publicaciones).
afterAll(async () => {
  await clienteServicio().from('metrica').delete().in('publicacion_id', [PUB_MATEO, PUB_LUCIA, PUB_ANA]);
});

describe('metricas-hora contra el central local', () => {
  it('dos clippers: una metrica por publicación; Ana sin clave deja un error_app con su persona', async () => {
    const { url, servicio } = claves();
    const pedidas: string[] = [];
    const zernioGrabado = (async (entrada: string | URL | Request, init?: RequestInit) => {
      const u = new URL(String(entrada));
      if (u.hostname !== 'zernio.com') return fetch(entrada, init);
      pedidas.push(String(new Headers(init?.headers).get('Authorization')));
      return Response.json(analiticasGrabadas.cuerpo);
    }) as typeof fetch;
    const r = await leerMetricasHora({ central: centralPorRest({ url, clave: servicio, fetch }), fetch: zernioGrabado });

    expect(r).toMatchObject({ leidas: 2, personas: 3, errores: [{ persona_id: ANA, codigo: 'sin_clave' }] });
    expect(await metricasDe(PUB_MATEO)).toEqual([{ vistas: 14800 }]);
    expect(await metricasDe(PUB_LUCIA)).toEqual([{ vistas: 14800 }]);
    expect(await metricasDe(PUB_ANA)).toEqual([]);
    // Cada uno con su propia clave del Vault.
    expect(pedidas.sort()).toEqual(['Bearer clave-simulada-lucia@prueba.local', 'Bearer clave-simulada-mateo@prueba.local']);
    const { data: errores } = await clienteServicio().from('error_app').select('persona_id, sitio, codigo').eq('sitio', 'metricas-hora');
    expect(errores).toEqual([{ persona_id: ANA, sitio: 'metricas-hora', codigo: 'sin_clave' }]);
  });

  it('revisión: un tope_tiempo escrito con sesión (aunque sea del futuro) no mueve la rotación; el del servicio, sí', async () => {
    const { url, servicio } = claves();
    const mateo = await entrarComo('mateo@prueba.local');
    const falso = { sitio: 'metricas-hora', codigo: 'tope_tiempo', texto: `[siguiente: ${MATEO}]`, creado_en: '2099-01-01T00:00:00Z' };
    expect((await mateo.from('error_app').insert({ ...falso, persona_id: MATEO })).error).toBeNull();
    // Sin persona no se puede: la política obliga persona_id = auth.uid().
    expect((await mateo.from('error_app').insert({ ...falso, persona_id: null })).error).not.toBeNull();
    const central = centralPorRest({ url, clave: servicio, fetch });
    const ahora = new Date();
    const desde = new Date(ahora.getTime() - 90 * 60_000).toISOString();
    expect(await central.ultimoTope!(desde, ahora.toISOString())).toBeNull();
    await central.anotarError({ persona_id: null, cliente_id: null, sitio: 'metricas-hora', codigo: 'tope_tiempo', texto: `[siguiente: ${ANA}]` });
    expect(await central.ultimoTope!(desde, new Date().toISOString())).toBe(`[siguiente: ${ANA}]`);
    const { error } = await clienteServicio().from('error_app').delete().eq('sitio', 'metricas-hora').eq('codigo', 'tope_tiempo');
    if (error) throw new Error(error.message);
  });

  it('el trabajo de pg_cron de cada hora está programado', () => {
    expect(sql("select schedule || ' ' || command from cron.job where jobname = 'metricas-hora'")).toBe('0 * * * * select public.lanzar_metricas_hora()');
  });

  it('sin destino en Vault, lanzar_metricas_hora no hace nada', async () => {
    const { data, error } = await clienteServicio().rpc('lanzar_metricas_hora');
    expect(error).toBeNull();
    expect(data).toBeNull();
  });

  describe('pg_cron → pg_net → función (sin ninguna app abierta)', () => {
    let funcion: ChildProcess | null = null;
    const TRABAJO = 'metricas-hora-prueba-66';

    afterAll(() => {
      try {
        sql(`select cron.unschedule('${TRABAJO}') from cron.job where jobname = '${TRABAJO}'`);
        // Sin destino: el trabajo de cada hora no llama a un puerto que ya no escucha.
        sql("delete from vault.secrets where name in ('metricas_hora_url', 'metricas_hora_clave')");
      } finally {
        funcion?.kill('SIGTERM');
      }
    });

    it('cada ejecución del cron escribe métricas en el central', async () => {
      const { url, servicio } = claves();
      funcion = spawn('deno', ['run', '--allow-net', '--allow-env', FUNCION], {
        env: { ...process.env, PORT: String(PUERTO), SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: servicio, MCLIPS_SIMULAR: '1' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let salida = '';
      funcion.stdout?.on('data', (d) => (salida += d));
      funcion.stderr?.on('data', (d) => (salida += d));
      // Espera a que escuche.
      for (let i = 0; i < 100 && !/Listening/i.test(salida); i++) await new Promise((r) => setTimeout(r, 100));
      expect(salida).toMatch(/Listening/i);

      // B5: la prueba de arriba ya las leyó y la cadencia no las vuelve a leer en una hora. Sin lecturas, tocan ya.
      const borrar = await clienteServicio().from('metrica').delete().in('publicacion_id', [PUB_MATEO, PUB_LUCIA]);
      if (borrar.error) throw new Error(borrar.error.message);
      const antes = 0;
      const destino = await clienteServicio().rpc('fijar_destino_metricas', { url: `http://host.docker.internal:${PUERTO}/`, clave: servicio });
      expect(destino.error).toBeNull();
      sql(`select cron.schedule('${TRABAJO}', '5 seconds', 'select public.lanzar_metricas_hora()')`);

      let despues = antes;
      for (let i = 0; i < 60 && (despues <= antes || !(await metricasDe(PUB_LUCIA)).length); i++) {
        await new Promise((r) => setTimeout(r, 1000));
        despues = (await metricasDe(PUB_MATEO)).length;
      }
      expect(despues, `salida de la función:\n${salida}\npg_net: ${sql('select status_code, error_msg from net._http_response order by id desc limit 3')}`).toBeGreaterThan(antes);
      expect((await metricasDe(PUB_LUCIA)).length).toBe(1);
      // B5: las pasadas siguientes (cada 5 s) ya no las leen: la próxima lectura es dentro de 60 min o más.
      await new Promise((r) => setTimeout(r, 12_000));
      expect((await metricasDe(PUB_MATEO)).length).toBe(1);
      expect((await metricasDe(PUB_LUCIA)).length).toBe(1);
    }, 90_000);
  });
});
