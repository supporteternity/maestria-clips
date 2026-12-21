// C6 de carruseles (diseño docs/superpowers/specs/2026-12-14-carruseles-design.md §6; regla 56 de api-local.md):
// herramientas del MCP y órdenes de mclips. Todo contra la API de mentira: ni la app de verdad ni gasto.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { crearApi } from '../src/api.ts';
import { ejecutarCli } from '../src/cli.ts';
import { HERRAMIENTAS, ejecutarHerramienta } from '../src/herramientas.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { crearServidorMcp, erroresDeEsquema } from '../src/servidor-mcp.ts';
import { apiFalsa, CLAVE_PRUEBA, ENTORNO } from './api-falsa.ts';

function api(responder?: Parameters<typeof apiFalsa>[0]) {
  const f = apiFalsa(responder);
  return { api: crearApi({ base: 'http://127.0.0.1:4317', clave: CLAVE_PRUEBA, quien: 'claude_mcp', fetch: f.fetch }), llamadas: f.llamadas };
}
async function correr(argv: string[], responder?: Parameters<typeof apiFalsa>[0]) {
  const f = apiFalsa(responder);
  let salida = '';
  let errores = '';
  const codigo = await ejecutarCli(argv, { env: ENTORNO, fetch: f.fetch, salida: (t) => (salida += t), error: (t) => (errores += t) });
  return { codigo, salida, errores, llamadas: f.llamadas };
}
const ruta = (l: { metodo: string; ruta: string }) => `${l.metodo} ${l.ruta}`;
const h = (n: string) => HERRAMIENTAS.find((x) => x.nombre === n)!;

const DIR = mkdtempSync(path.join(tmpdir(), 'mclips-carrusel-'));
afterAll(() => rmSync(DIR, { recursive: true, force: true }));
const GUION = 'SLIDE 1\nEl gancho\n\nSLIDE 2\nEl cierre';

/** Vista previa de la regla 56: lo que gasta va con `gasto`, no con `coste_creditos`. */
const VISTA = {
  que_pasara: 'Generar 6 imágenes con Codex',
  que_pasara_en: 'Generate 6 images with Codex',
  gasto: { creditos_scrapecreators: 0, imagenes_codex: 6, llamadas_claude: 0, cupo: { gastadas_24h: 12, tope: 60 } },
  token_confirmacion: 'tok-car',
  caduca_en: '2026-12-14T20:10:00Z',
};

describe('crear_carrusel (regla 56): desde un guion o desde Instagram', () => {
  it('la descripción ya no dice «no disponible en la v1» y dice que Instagram gasta', () => {
    expect(h('crear_carrusel').descripcion).not.toMatch(/no disponible/);
    expect(h('crear_carrusel').descripcion).toMatch(/ScrapeCreators/);
    expect(h('crear_carrusel').confirmacion).toBe('si_gasta');
  });

  it('guion: POST /api/carruseles { modo: "guion", titulo, guion }, directo', async () => {
    const { api: a, llamadas } = api(() => ({ status: 201, cuerpo: { carrusel: { id: 'K1' } } }));
    expect(await ejecutarHerramienta('crear_carrusel', { titulo: ' Mi carrusel ', guion: GUION }, a)).toEqual({ carrusel: { id: 'K1' } });
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles']);
    expect(llamadas[0].cuerpo).toEqual({ modo: 'guion', titulo: 'Mi carrusel', guion: GUION });
  });

  it('guion sin título, o título sin guion: error sin llamar', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('crear_carrusel', { guion: GUION }, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    await expect(ejecutarHerramienta('crear_carrusel', { titulo: 'T' }, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    await expect(ejecutarHerramienta('crear_carrusel', {}, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    expect(llamadas).toHaveLength(0);
  });

  it('guion y enlace a la vez: error sin llamar', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('crear_carrusel', { titulo: 'T', guion: GUION, enlace: 'https://www.instagram.com/p/X/' }, a)).rejects.toMatchObject({
      codigo: 'dato_malo',
    });
    expect(llamadas).toHaveLength(0);
  });

  it('Instagram sin token: solo la vista previa (POST /api/carruseles/vista-previa { modo, enlace })', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: VISTA }));
    await ejecutarHerramienta('crear_carrusel', { enlace: 'https://www.instagram.com/p/X1/' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles/vista-previa']);
    expect(llamadas[0].cuerpo).toEqual({ modo: 'instagram', enlace: 'https://www.instagram.com/p/X1/' });
  });

  it('Instagram con token: POST /api/carruseles { modo: "instagram", confirmar: true, token_confirmacion } (el enlace va en el token)', async () => {
    const { api: a, llamadas } = api(() => ({ status: 202, cuerpo: { trabajo_id: 'T1', carrusel_id: 'K1' } }));
    await ejecutarHerramienta('crear_carrusel', { enlace: 'https://www.instagram.com/p/X1/', token_confirmacion: 'tok' }, a);
    await ejecutarHerramienta('crear_carrusel', { token_confirmacion: 'tok2', confirmar_tope: true }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles', 'POST /api/carruseles']);
    expect(llamadas[0].cuerpo).toEqual({ modo: 'instagram', confirmar: true, token_confirmacion: 'tok' });
    expect(llamadas[1].cuerpo).toEqual({ modo: 'instagram', confirmar: true, token_confirmacion: 'tok2', confirmar_tope: true });
  });

  it('un guion no lleva token: guion con token es un error de uso', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('crear_carrusel', { titulo: 'T', guion: GUION, token_confirmacion: 'tok' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    expect(llamadas).toHaveLength(0);
  });

  it('el 400 no_es_carrusel de la vista previa llega con su código', async () => {
    const { api: a } = api(() => ({ status: 400, cuerpo: { error: { codigo: 'no_es_carrusel', mensaje: 'Ese enlace no es un carrusel de Instagram.' } } }));
    await expect(ejecutarHerramienta('crear_carrusel', { enlace: 'https://www.instagram.com/reel/X/' }, a)).rejects.toMatchObject({ codigo: 'no_es_carrusel' });
  });
});

describe('mclips carrusel (crear)', () => {
  it('«--guion <texto> --titulo <t>» manda el texto tal cual', async () => {
    const r = await correr(['carrusel', '--guion', GUION, '--titulo', 'Mi carrusel'], () => ({ status: 201, cuerpo: { carrusel: { id: 'K1' } } }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/carruseles', cuerpo: { modo: 'guion', titulo: 'Mi carrusel', guion: GUION } });
  });

  it('«--guion <archivo>» lee el archivo de este equipo', async () => {
    const archivo = path.join(DIR, 'guion.txt');
    writeFileSync(archivo, GUION);
    const r = await correr(['carrusel', '--guion', archivo, '--titulo', 'T']);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0].cuerpo).toEqual({ modo: 'guion', titulo: 'T', guion: GUION });
  });

  it('«--enlace <url>» enseña la vista previa con el gasto y cómo confirmar; «--url» sigue siendo la del servidor', async () => {
    const vista = { ...VISTA, que_pasara: 'Bajar el carrusel y redactar la ficha', gasto: { creditos_scrapecreators: 1, imagenes_codex: 0, llamadas_claude: 1 } };
    const r = await correr(['carrusel', '--enlace', 'https://www.instagram.com/p/X1/', '--url', 'http://127.0.0.1:4999'], () => ({ cuerpo: vista }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ ruta: '/api/carruseles/vista-previa', cuerpo: { modo: 'instagram', enlace: 'https://www.instagram.com/p/X1/' } });
    expect(r.salida).toContain('VISTA PREVIA');
    expect(r.salida).toMatch(/1 crédito de ScrapeCreators/);
    expect(r.salida).toMatch(/1 llamada a Claude/);
    expect(r.salida).toContain("mclips carrusel --enlace 'https://www.instagram.com/p/X1/' --confirmar tok-car");
  });

  it('«--enlace <url> --confirmar <token>» lo lanza', async () => {
    const r = await correr(['carrusel', '--enlace', 'https://www.instagram.com/p/X1/', '--confirmar', 'tok-car'], () => ({ status: 202, cuerpo: { trabajo_id: 'T1', carrusel_id: 'K1' } }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ ruta: '/api/carruseles', cuerpo: { modo: 'instagram', confirmar: true, token_confirmacion: 'tok-car' } });
  });

  it('sin nada: error de uso (2) y sin llamar', async () => {
    const r = await correr(['carrusel']);
    expect(r.codigo).toBe(2);
    expect(r.llamadas).toHaveLength(0);
  });
});

describe('listar_carruseles y ver_carrusel', () => {
  it('GET /api/carruseles y GET /api/carruseles/:id', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('listar_carruseles', {}, a);
    await ejecutarHerramienta('ver_carrusel', { carrusel_id: 'K 1' }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/carruseles', 'GET /api/carruseles/K%201']);
  });

  it('mclips carruseles · mclips carrusel ver <id>', async () => {
    const l = await correr(['carruseles']);
    const v = await correr(['carrusel', 'ver', 'K1']);
    expect([l.codigo, v.codigo]).toEqual([0, 0]);
    expect([...l.llamadas, ...v.llamadas].map(ruta)).toEqual(['GET /api/carruseles', 'GET /api/carruseles/K1']);
  });

  it('ver_carrusel sin id o con «..»: no llama', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('ver_carrusel', {}, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    await expect(ejecutarHerramienta('ver_carrusel', { carrusel_id: '..' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    expect(llamadas).toHaveLength(0);
  });
});

describe('guardar_ficha_carrusel: PUT /api/carruseles/:id/ficha { ficha }', () => {
  const FICHA = { cabecera: { tema: 'IA' }, slides: [{ texto: 'Hola' }, { texto: 'Adiós' }] };

  it('MCP: ficha como objeto', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('guardar_ficha_carrusel', { carrusel_id: 'K1', ficha: FICHA }, a);
    expect(llamadas[0]).toMatchObject({ metodo: 'PUT', ruta: '/api/carruseles/K1/ficha', cuerpo: { ficha: FICHA } });
  });

  it('CLI: «carrusel ficha <id> --ficha <archivo.json>» lee el JSON', async () => {
    const archivo = path.join(DIR, 'ficha.json');
    writeFileSync(archivo, JSON.stringify(FICHA));
    const r = await correr(['carrusel', 'ficha', 'K1', '--ficha', archivo]);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ metodo: 'PUT', ruta: '/api/carruseles/K1/ficha', cuerpo: { ficha: FICHA } });
  });

  it('sin ficha, ficha que no es objeto o archivo roto: error sin llamar', async () => {
    const roto = path.join(DIR, 'roto.json');
    writeFileSync(roto, '{ no');
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('guardar_ficha_carrusel', { carrusel_id: 'K1' }, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    await expect(ejecutarHerramienta('guardar_ficha_carrusel', { carrusel_id: 'K1', ficha: [1] }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    await expect(ejecutarHerramienta('guardar_ficha_carrusel', { carrusel_id: 'K1', ficha_archivo: roto }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    await expect(ejecutarHerramienta('guardar_ficha_carrusel', { carrusel_id: 'K1', ficha_archivo: path.join(DIR, 'no-esta.json') }, a)).rejects.toMatchObject({
      codigo: 'no_encontrado',
    });
    expect(llamadas).toHaveLength(0);
  });
});

describe('generar_carrusel: vista previa → confirmar (gasta imágenes de Codex)', () => {
  it('sin token, POST …/generar/vista-previa; con token, POST …/generar { confirmar, token_confirmacion }', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: VISTA }));
    await ejecutarHerramienta('generar_carrusel', { carrusel_id: 'K1' }, a);
    await ejecutarHerramienta('generar_carrusel', { carrusel_id: 'K1', token_confirmacion: 'tok-car' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles/K1/generar/vista-previa', 'POST /api/carruseles/K1/generar']);
    expect(llamadas[1].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok-car' });
  });

  it('CLI: enseña imágenes y cupo, y el comando para confirmar', async () => {
    const r = await correr(['carrusel', 'generar', 'K1'], () => ({ cuerpo: VISTA }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.salida).toMatch(/6 imágenes de Codex/);
    expect(r.salida).toMatch(/12 de 60/);
    expect(r.salida).toContain('mclips carrusel generar K1 --confirmar tok-car');
    expect(r.salida).not.toMatch(/Coste en créditos/);
  });

  it('409 marca_incompleta: el CLI dice qué falta y dónde se cambia', async () => {
    const r = await correr(['carrusel', 'generar', 'K1', '--confirmar', 'tok'], () => ({
      status: 409,
      cuerpo: { error: { codigo: 'marca_incompleta', mensaje: 'Al kit de marca del carrusel le faltan datos.', falta: ['handle', 'fotos'] } },
    }));
    expect(r.codigo).toBe(1);
    expect(r.errores).toMatch(/handle, fotos/);
    expect(r.errores).toContain('mclips carrusel marca');
  });

  it('409 ficha_con_fallos: el CLI enseña los avisos de la ficha', async () => {
    const r = await correr(['carrusel', 'generar', 'K1'], () => ({
      status: 409,
      cuerpo: { error: { codigo: 'ficha_con_fallos', mensaje: 'La ficha tiene fallos.', avisos_ficha: ['SLIDE 2 sin texto'] } },
    }));
    expect(r.codigo).toBe(1);
    expect(r.errores).toContain('SLIDE 2 sin texto');
    expect(r.errores).toContain('mclips carrusel ficha');
  });

  it('409 carrusel_ocupado: el CLI da el trabajo que hay que esperar; el MCP lo pone en el texto', async () => {
    const ocupado = () => ({ status: 409, cuerpo: { error: { codigo: 'carrusel_ocupado', mensaje: 'Ese carrusel ya tiene un trabajo en marcha.', trabajo_id: 'T7' } } });
    const r = await correr(['carrusel', 'generar', 'K1', '--confirmar', 'tok'], ocupado);
    expect(r.errores).toContain('mclips trabajo T7');
    const { api: a } = api(ocupado);
    await expect(ejecutarHerramienta('generar_carrusel', { carrusel_id: 'K1', token_confirmacion: 'tok' }, a)).rejects.toMatchObject({ trabajo_id: 'T7' });
  });

  it('con --json, el error lleva falta y avisos_ficha', async () => {
    const r = await correr(['carrusel', 'generar', 'K1', '--json'], () => ({
      status: 409,
      cuerpo: { error: { codigo: 'marca_incompleta', mensaje: 'Faltan datos.', falta: ['angulo'] } },
    }));
    expect(JSON.parse(r.errores).error).toMatchObject({ codigo: 'marca_incompleta', falta: ['angulo'] });
  });
});

describe('corregir_slide: vista previa { cambio, rediseno? } → confirmar', () => {
  it('sin token: POST …/slides/:n/corregir/vista-previa con el cambio; con token: …/corregir solo con el token', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: VISTA }));
    await ejecutarHerramienta('corregir_slide', { carrusel_id: 'K1', n: 3, cambio: 'Más grande el título' }, a);
    await ejecutarHerramienta('corregir_slide', { carrusel_id: 'K1', n: '3', cambio: 'Otro fondo', rediseno: true }, a);
    await ejecutarHerramienta('corregir_slide', { carrusel_id: 'K1', n: 3, token_confirmacion: 'tok' }, a);
    expect(llamadas.map(ruta)).toEqual([
      'POST /api/carruseles/K1/slides/3/corregir/vista-previa',
      'POST /api/carruseles/K1/slides/3/corregir/vista-previa',
      'POST /api/carruseles/K1/slides/3/corregir',
    ]);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([
      { cambio: 'Más grande el título' },
      { cambio: 'Otro fondo', rediseno: true },
      { confirmar: true, token_confirmacion: 'tok' },
    ]);
  });

  it('n que no es entero ≥ 1, cambio vacío o de más de 500 caracteres: error sin llamar', async () => {
    const { api: a, llamadas } = api();
    for (const args of [
      { carrusel_id: 'K1', n: 0, cambio: 'x' },
      { carrusel_id: 'K1', n: 'dos', cambio: 'x' },
      { carrusel_id: 'K1', n: 1.5, cambio: 'x' },
      { carrusel_id: 'K1', n: 1 },
      { carrusel_id: 'K1', n: 1, cambio: 'x'.repeat(501) },
    ]) {
      await expect(ejecutarHerramienta('corregir_slide', args, a), JSON.stringify(args).slice(0, 60)).rejects.toThrow();
    }
    expect(llamadas).toHaveLength(0);
  });

  it('CLI: «carrusel corregir <id> <n> --cambio "…" [--rediseno si]» y el comando para confirmar', async () => {
    const r = await correr(['carrusel', 'corregir', 'K1', '2', '--cambio', 'Sin emoji', '--rediseno', 'si'], () => ({ cuerpo: VISTA }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ ruta: '/api/carruseles/K1/slides/2/corregir/vista-previa', cuerpo: { cambio: 'Sin emoji', rediseno: true } });
    expect(r.salida).toContain('mclips carrusel corregir K1 2 --confirmar tok-car');
    const c = await correr(['carrusel', 'corregir', 'K1', '2', '--confirmar', 'tok-car']);
    expect(c.codigo, c.errores).toBe(0);
    expect(c.llamadas[0]).toMatchObject({ ruta: '/api/carruseles/K1/slides/2/corregir', cuerpo: { confirmar: true, token_confirmacion: 'tok-car' } });
  });
});

describe('elegir_slides: POST …/elegir { orden }', () => {
  it('MCP: lista de enteros; CLI: «--orden 3,1,2»', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('elegir_slides', { carrusel_id: 'K1', orden: [3, 1, 2] }, a);
    expect(llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/carruseles/K1/elegir', cuerpo: { orden: [3, 1, 2] } });
    const r = await correr(['carrusel', 'elegir', 'K1', '--orden', '3, 1,2']);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0].cuerpo).toEqual({ orden: [3, 1, 2] });
  });

  it('orden vacío, con algo que no es entero ≥ 1 o sin dar: error sin llamar', async () => {
    const { api: a, llamadas } = api();
    for (const orden of [[], [1, 0], ['a'], '1,,2', 'x', undefined]) {
      await expect(ejecutarHerramienta('elegir_slides', { carrusel_id: 'K1', orden }, a), String(orden)).rejects.toThrow();
    }
    expect(llamadas).toHaveLength(0);
  });
});

describe('describir_carrusel: vista previa → confirmar (2 llamadas a Claude)', () => {
  it('sin token, POST …/descripcion/vista-previa; con token, POST …/descripcion', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: VISTA }));
    await ejecutarHerramienta('describir_carrusel', { carrusel_id: 'K1' }, a);
    await ejecutarHerramienta('describir_carrusel', { carrusel_id: 'K1', token_confirmacion: 'tok' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles/K1/descripcion/vista-previa', 'POST /api/carruseles/K1/descripcion']);
    expect(llamadas[1].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok' });
  });

  it('CLI: «carrusel descripcion <id>» y el comando para confirmar', async () => {
    const r = await correr(['carrusel', 'descripcion', 'K1'], () => ({ cuerpo: { ...VISTA, gasto: { creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 2 } } }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.salida).toMatch(/2 llamadas a Claude/);
    expect(r.salida).toContain('mclips carrusel descripcion K1 --confirmar tok-car');
  });
});

describe('rehacer_ficha_carrusel: vista previa → confirmar (1 llamada a Claude, sin volver a bajar)', () => {
  it('sin token, POST …/ficha-ia/vista-previa; con token, POST …/ficha-ia', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: VISTA }));
    await ejecutarHerramienta('rehacer_ficha_carrusel', { carrusel_id: 'K1' }, a);
    await ejecutarHerramienta('rehacer_ficha_carrusel', { carrusel_id: 'K1', token_confirmacion: 'tok' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles/K1/ficha-ia/vista-previa', 'POST /api/carruseles/K1/ficha-ia']);
    expect(llamadas[1].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok' });
  });

  it('CLI: «carrusel rehacer-ficha <id>» y el comando para confirmar', async () => {
    const r = await correr(['carrusel', 'rehacer-ficha', 'K1'], () => ({ cuerpo: { ...VISTA, gasto: { creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 1 } } }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.salida).toMatch(/1 llamada a Claude/);
    expect(r.salida).toContain('mclips carrusel rehacer-ficha K1 --confirmar tok-car');
  });
});

describe('cerrar_carrusel: vista previa y token (no gasta, pero no tiene vuelta atrás)', () => {
  it('MCP y CLI: sin token, la vista previa; con él, POST …/cerrar con confirmar', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('cerrar_carrusel', { carrusel_id: 'K1' }, a);
    await ejecutarHerramienta('cerrar_carrusel', { carrusel_id: 'K1', token_confirmacion: 'tok' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/carruseles/K1/cerrar/vista-previa', 'POST /api/carruseles/K1/cerrar']);
    expect(llamadas[1].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok' });
    const r = await correr(['carrusel', 'cerrar', 'K1'], () => ({ cuerpo: { ...VISTA, gasto: { creditos_scrapecreators: 0, imagenes_codex: 0, llamadas_claude: 0 } } }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.salida).toContain('mclips carrusel cerrar K1 --confirmar tok-car');
    expect(h('cerrar_carrusel').confirmacion).toBe('si_gasta');
  });
});

describe('marca_carrusel: ver o cambiar el kit de marca del carrusel', () => {
  it('sin cambios, GET /api/carruseles/marca; con alguno, PUT solo con lo dado', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('marca_carrusel', {}, a);
    await ejecutarHerramienta('marca_carrusel', { handle: '@maestria', azul: '#1A2B3C', tope_imagenes_dia: 40 }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/carruseles/marca', 'PUT /api/carruseles/marca']);
    expect(llamadas[1].cuerpo).toEqual({ handle: '@maestria', azul: '#1A2B3C', tope_imagenes_dia: 40 });
  });

  it('CLI: «carrusel marca» y «carrusel marca --handle … --angulo … --ropa … --tope-imagenes <n>»', async () => {
    const v = await correr(['carrusel', 'marca']);
    const c = await correr(['carrusel', 'marca', '--handle', '@maestria', '--angulo', 'Contrapicado', '--ropa', 'Camisa', '--tope-imagenes', '30']);
    expect([v.codigo, c.codigo]).toEqual([0, 0]);
    expect(v.llamadas.map(ruta)).toEqual(['GET /api/carruseles/marca']);
    expect(c.llamadas[0]).toMatchObject({ metodo: 'PUT', cuerpo: { handle: '@maestria', angulo: 'Contrapicado', ropa: 'Camisa', tope_imagenes_dia: 30 } });
  });

  it('tope que no es entero ≥ 1: error sin llamar', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('marca_carrusel', { tope_imagenes_dia: 'muchas' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    await expect(ejecutarHerramienta('marca_carrusel', { tope_imagenes_dia: 0 }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    expect(llamadas).toHaveLength(0);
  });

  it('no sube fotos: su descripción remite a la app', () => {
    expect(h('marca_carrusel').descripcion).toMatch(/fotos/);
    expect(Object.keys(h('marca_carrusel').esquema.properties)).not.toContain('fotos');
  });
});

describe('publicar un carrusel: vista_previa_publicacion con carrusel_id (--carrusel)', () => {
  it('carrusel_id y cuenta: tipo normal por defecto, sin version_id', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('vista_previa_publicacion', { carrusel_id: 'K1', cuenta_social_id: 'CS1' }, a);
    expect(llamadas[0]).toMatchObject({ ruta: '/api/publicaciones/vista-previa', cuerpo: { carrusel_id: 'K1', cuenta_social_id: 'CS1', tipo: 'normal' } });
    expect(llamadas[0].cuerpo).not.toHaveProperty('version_id');
  });

  it('carrusel_id con version_id, con tipo trial o sin cuenta: error sin llamar', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('vista_previa_publicacion', { carrusel_id: 'K1', version_id: 'V1', cuenta_social_id: 'CS1' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    await expect(ejecutarHerramienta('vista_previa_publicacion', { carrusel_id: 'K1', cuenta_social_id: 'CS1', tipo: 'trial' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    await expect(ejecutarHerramienta('vista_previa_publicacion', { carrusel_id: 'K1' }, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    expect(llamadas).toHaveLength(0);
  });

  it('CLI: «publicar --vista-previa --carrusel <id> --cuenta <id>» y luego «publicar --confirmar <token>» (el token lleva el carrusel)', async () => {
    const r = await correr(['publicar', '--vista-previa', '--carrusel', 'K1', '--cuenta', 'CS1', '--texto', 'Hola'], () => ({
      cuerpo: { que_pasara: 'Publicar un carrusel de 6 fotos en @cuenta', coste_creditos: null, token_confirmacion: 'tok-p' },
    }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0].cuerpo).toEqual({ carrusel_id: 'K1', cuenta_social_id: 'CS1', tipo: 'normal', texto: 'Hola' });
    expect(r.salida).toContain('mclips publicar --confirmar tok-p');
  });
});

describe('lo que gasta nunca se ejecuta sin el token de su vista previa', () => {
  it('generar, corregir, describir y crear desde Instagram: sin token solo llaman a …/vista-previa', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: VISTA }));
    await ejecutarHerramienta('generar_carrusel', { carrusel_id: 'K1', token_confirmacion: '  ' }, a);
    await ejecutarHerramienta('corregir_slide', { carrusel_id: 'K1', n: 1, cambio: 'x' }, a);
    await ejecutarHerramienta('describir_carrusel', { carrusel_id: 'K1' }, a);
    await ejecutarHerramienta('crear_carrusel', { enlace: 'https://www.instagram.com/p/X/' }, a);
    expect(llamadas.every((l) => l.ruta.endsWith('/vista-previa'))).toBe(true);
    for (const l of llamadas) expect(l.cuerpo).not.toHaveProperty('confirmar');
  });

  it('las cuatro dicen en su descripción que gastan y que piden la vista previa', () => {
    for (const n of ['crear_carrusel', 'generar_carrusel', 'corregir_slide', 'describir_carrusel', 'rehacer_ficha_carrusel']) {
      expect(h(n).confirmacion, n).toBe('si_gasta');
      expect(h(n).descripcion, n).toMatch(/vista previa/);
      expect(h(n).esquema.properties, n).toHaveProperty('token_confirmacion');
    }
  });
});

describe('MCP: el esquema admite lo que manda cada herramienta', () => {
  it('orden como lista, n como entero, ficha como objeto', () => {
    expect(erroresDeEsquema(h('elegir_slides'), { carrusel_id: 'K1', orden: [2, 1] })).toBeNull();
    expect(erroresDeEsquema(h('corregir_slide'), { carrusel_id: 'K1', n: 2, cambio: 'x', rediseno: true })).toBeNull();
    expect(erroresDeEsquema(h('guardar_ficha_carrusel'), { carrusel_id: 'K1', ficha: { cabecera: {}, slides: [] } })).toBeNull();
    expect(erroresDeEsquema(h('vista_previa_publicacion'), { carrusel_id: 'K1', cuenta_social_id: 'CS1' })).toBeNull();
    expect(erroresDeEsquema(h('crear_carrusel'), { url: 'https://www.instagram.com/p/X/' })).toMatch(/url/);
    expect(erroresDeEsquema(h('guardar_ficha_carrusel'), { carrusel_id: 'K1', ficha: 'ficha.json' })).toMatch(/ficha/);
  });
});

describe('MCP por dentro: los errores de la regla 56 llegan a Claude con su detalle', () => {
  it('marca_incompleta añade «falta: …» y ficha_con_fallos, los avisos; las instrucciones hablan de los carruseles', async () => {
    let error: Record<string, unknown> = {};
    const { api: a } = api(() => ({ status: 409, cuerpo: { error } }));
    const servidor = crearServidorMcp(a);
    const [x, y] = InMemoryTransport.createLinkedPair();
    const cliente = new Client({ name: 'prueba', version: '0.0.0' });
    await Promise.all([servidor.connect(x), cliente.connect(y)]);
    const texto = (r: unknown) => (r as { content: { text: string }[] }).content[0].text;
    error = { codigo: 'marca_incompleta', mensaje: 'Faltan datos.', falta: ['handle', 'fotos'] };
    const m = await cliente.callTool({ name: 'generar_carrusel', arguments: { carrusel_id: 'K1' } });
    expect(m.isError).toBe(true);
    expect(texto(m)).toContain('código: marca_incompleta; falta: handle, fotos');
    error = { codigo: 'ficha_con_fallos', mensaje: 'La ficha tiene fallos.', avisos_ficha: ['SLIDE 2 sin texto'] };
    const f = await cliente.callTool({ name: 'generar_carrusel', arguments: { carrusel_id: 'K1' } });
    expect(texto(f)).toContain('- SLIDE 2 sin texto');
    expect(cliente.getInstructions()).toMatch(/generar_carrusel/);
    await cliente.close();
  });
});

describe('mclips: el comando para confirmar y el tope, en todo lo que gasta', () => {
  it('estilos desde-enlace: la vista previa da su propio comando (antes salía «mclips publicar»)', async () => {
    const r = await correr(['estilos', 'desde-enlace', 'https://www.instagram.com/reel/A/', '--nombre', 'Mi estilo'], () => ({
      cuerpo: { que_pasara: 'Copiar el estilo', coste_creditos: 1, token_confirmacion: 'tok-e' },
    }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.salida).toContain(`mclips estilos desde-enlace 'https://www.instagram.com/reel/A/' --nombre "Mi estilo" --confirmar tok-e`);
    expect(r.salida).not.toContain('mclips publicar');
  });

  it('la URL del comando va entre comillas simples: zsh no se traga «?igsh=» ni una comilla simple de la URL', async () => {
    const url = "https://www.instagram.com/reel/A/?igsh=x&l=it's";
    const vista = { cuerpo: { que_pasara: 'Copiar el estilo', coste_creditos: 1, token_confirmacion: 'tok-e' } };
    const e = await correr(['estilos', 'desde-enlace', url, '--nombre', 'Mi estilo'], () => vista);
    expect(e.salida).toContain(`mclips estilos desde-enlace 'https://www.instagram.com/reel/A/?igsh=x&l=it'\\''s' --nombre`);
    const c = await correr(['carrusel', '--enlace', url], () => ({ cuerpo: VISTA }));
    expect(c.salida).toContain(`mclips carrusel --enlace 'https://www.instagram.com/reel/A/?igsh=x&l=it'\\''s' --confirmar`);
  });

  it('tope_alcanzado en carrusel y en estilos desde-enlace: «--confirmar-tope si»', async () => {
    const tope = () => ({ status: 409, cuerpo: { error: { codigo: 'tope_alcanzado', mensaje: 'Alcanzarías tu tope mensual de créditos.' } } });
    const c = await correr(['carrusel', '--enlace', 'https://www.instagram.com/p/X/', '--confirmar', 'tok'], tope);
    const e = await correr(['estilos', 'desde-enlace', 'https://www.instagram.com/reel/A/', '--nombre', 'E', '--confirmar', 'tok'], tope);
    expect(c.errores).toContain('--confirmar-tope si');
    expect(e.errores).toContain('--confirmar-tope si');
  });
});
