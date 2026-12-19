import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { HERRAMIENTAS, ejecutarHerramienta, ErrorMclips, ESPERA_TRABAJO } from '../src/herramientas.ts';
import { crearApi, urlPorDefecto } from '../src/api.ts';
import { apiFalsa, CLAVE_PRUEBA } from './api-falsa.ts';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CONTRATO = readFileSync(path.resolve(AQUI, '../../specs/001-maestria-clips-v1/contracts/mcp-y-cli.md'), 'utf8');

// Filas de las tablas del contrato: | `herramienta` | `mclips …` | … (el «\|» de Markdown es un «|» en el uso).
// Una fila «`herramienta` (cambia)» (noche del 2026-12-09/10) cambia el comando de la que ya estaba, en su sitio.
const filas: { nombre: string; uso: string }[] = [];
let filasQueCambian = 0;
for (const m of CONTRATO.matchAll(/^\|\s*`([a-z_]+)`(\s*\(cambia\))?\s*\|\s*`(mclips[^`]*)`/gm)) {
  const fila = { nombre: m[1], uso: m[3].replace(/\\\|/g, '|') };
  const antes = filas.find((f) => f.nombre === fila.nombre);
  if (m[2]) {
    if (!antes) throw new Error(`«${fila.nombre} (cambia)» sin fila anterior en el contrato`);
    antes.uso = fila.uso;
    filasQueCambian++;
  } else filas.push(fila);
}

function api(responder?: Parameters<typeof apiFalsa>[0], quien: 'claude_cli' | 'claude_mcp' = 'claude_cli') {
  const f = apiFalsa(responder);
  return { api: crearApi({ base: 'http://127.0.0.1:4317', clave: CLAVE_PRUEBA, quien, fetch: f.fetch }), llamadas: f.llamadas };
}

// Carpeta de un estilo de ejemplo (anadir_estilo la lee de este equipo).
const ESTILO_EJEMPLO = mkdtempSync(path.join(tmpdir(), 'mclips-estilo-ejemplo-'));
writeFileSync(path.join(ESTILO_EJEMPLO, 'spec.json'), '{}');
writeFileSync(path.join(ESTILO_EJEMPLO, 'muestra.mp4'), 'x');
afterAll(() => rmSync(ESTILO_EJEMPLO, { recursive: true, force: true }));

// Argumentos de ejemplo para poder llamar a todas las herramientas.
const EJEMPLO: Record<string, Record<string, unknown>> = {
  buscar_competencia: { usuario: 'rival' },
  transcribir: { video: 'V1' },
  extraer_estructura: { video_competencia_id: 'VC1' },
  escribir_guion: { estructura_id: 'E1', tema: 'Tema' },
  recortar_largo: { bruto_id: 'B1' },
  editar_clip: { clip_id: 'C1', estilo_id: 'S1' },
  crear_versiones: { clip_id: 'C1' },
  vista_previa_publicacion: { version_id: 'VE1', cuenta_social_id: 'CS1', tipo: 'trial' },
  publicar: { token_confirmacion: 'tok-123' },
  leer_metricas: { publicacion_id: 'P1' },
  crear_carrusel: { titulo: 'Mi carrusel', guion: 'SLIDE 1\nHola' },
  marcar_error_arreglado: { error_id: 'ER1' },
  subir_bruto: { archivo: '/v/a.mp4' },
  listar_clips: { bruto_id: 'B1' },
  listar_versiones: { clip_id: 'C1' },
  ver_trabajo: { trabajo_id: 'T1' },
  validar_estilo: { estilo_id: 'S1' },
  anadir_estilo: { carpeta: ESTILO_EJEMPLO, nombre: 'Ejemplo' },
  escribir_descripciones: { clip_id: 'C1' },
  rehacer_guion: { guion_id: 'G1', accion: 'acortar' },
  marcar_ganador: { publicacion_id: 'P1' },
  anadir_cuenta: { usuario: 'mi_cuenta' },
  crear_ubicacion: { ciudad: 'Madrid', pais: 'España', latitud: 40.4, longitud: -3.7 },
  limpiar_publicado: { token_confirmacion: 'tok-456' },
  borrar_estilo: { estilo_id: 'S1' },
  transcribir_estilo: { estilo_id: 'S1' },
  buscar_paginas: { clip_id: 'C1' },
  listar_paginas: { clip_id: 'C1' },
  crear_estilo_desde_enlace: { url: 'https://www.instagram.com/reel/ABC/', nombre: 'Copiado' },
  listar_ediciones: { clip_id: 'C1' },
  ver_edicion: { edicion_id: 'ED1' },
  editar_con_chat: { edicion_id: 'ED1', texto: 'más rápido' },
  cambiar_edicion: { edicion_id: 'ED1', cambios: [{ op: 'poner', clave: 'velocidad', valor: 1.1 }] },
  ver_carrusel: { carrusel_id: 'K1' },
  guardar_ficha_carrusel: { carrusel_id: 'K1', ficha: { cabecera: {}, slides: [] } },
  generar_carrusel: { carrusel_id: 'K1' },
  corregir_slide: { carrusel_id: 'K1', n: 1, cambio: 'Más grande' },
  elegir_slides: { carrusel_id: 'K1', orden: [2, 1] },
  describir_carrusel: { carrusel_id: 'K1' },
  cerrar_carrusel: { carrusel_id: 'K1' },
  rehacer_ficha_carrusel: { carrusel_id: 'K1' },
  limpiar_restos: { token_confirmacion: 'tok-r' },
  muestra_estilo: { estilo_id: 'S1', clip_id: 'C1' },
  sacar_jugo: { clip_id: 'C1' },
  ver_jugo: { jugo_id: 'J1' },
  texto_desde_competencia: { video_competencia_id: 'VC1' },
  gancho_desde_competencia: { video_competencia_id: 'VC1' },
  guion_desde_competencia: { video_competencia_id: 'VC1' },
  clonar_edicion_competencia: { video_competencia_id: 'VC1' },
};
const competencia = (l: { ruta: string }) => (l.ruta === '/api/competencia' ? { cuerpo: [{ id: 'CC1', usuario: 'rival' }] } : { cuerpo: { ok: true } });

describe('Herramientas: exactamente las del contrato mcp-y-cli.md', () => {
  it('el contrato trae 68 herramientas (17 de la v1, 17 añadidas el 2026-12-09, 2 de la noche, 2 de FR-043, 3 de H17, 1 de estilo desde enlace, 5 de Versiones v2, 10 de carruseles, 2 de H42, 1 de muestra, 2 de ganchos, 2 del jugo y 4 de Competencia 18-dic) y las filas que cambian', () => {
    expect(filas).toHaveLength(68);
    expect(filasQueCambian).toBe(13);
    expect(filas.slice(-27).map((f) => f.nombre)).toEqual([
      'crear_estilo_desde_enlace',
      'ver_galeria',
      'listar_ediciones',
      'ver_edicion',
      'editar_con_chat',
      'cambiar_edicion',
      'listar_carruseles',
      'ver_carrusel',
      'guardar_ficha_carrusel',
      'generar_carrusel',
      'corregir_slide',
      'elegir_slides',
      'describir_carrusel',
      'cerrar_carrusel',
      'marca_carrusel',
      'rehacer_ficha_carrusel',
      'vista_previa_restos',
      'limpiar_restos',
      'muestra_estilo',
      'ver_ganchos',
      'etiquetar_ganchos',
      'sacar_jugo',
      'ver_jugo',
      'texto_desde_competencia',
      'gancho_desde_competencia',
      'guion_desde_competencia',
      'clonar_edicion_competencia',
    ]);
    expect(filas.find((f) => f.nombre === 'buscar_competencia')?.uso).toBe('mclips competencia buscar <usuario> [--red instagram|tiktok] [--confirmar <token>] [--confirmar-tope si]');
    expect(filas.find((f) => f.nombre === 'recortar_largo')?.uso).toBe('mclips recortar <bruto> [--max-clips <n>]');
    expect(filas.find((f) => f.nombre === 'editar_clip')?.uso).toBe('mclips editar <clip> --estilo <id> [--spec <archivo.json>] [--paginas <hueco>=<pagina>,…] [--palabra "…"]');
    expect(filas.find((f) => f.nombre === 'crear_carrusel')?.uso).toBe('mclips carrusel --guion <archivo|texto> --titulo "…" | --enlace <url> [--confirmar <token>] [--confirmar-tope si]');
    expect(filas.find((f) => f.nombre === 'subir_bruto')?.uso).toBe('mclips brutos subir --archivo <ruta> | --carpeta <ruta> | --enlace <url> [--aceptar-grande si]');
  });

  it('mismos nombres y mismos comandos de CLI, en el mismo orden', () => {
    expect(HERRAMIENTAS.map((h) => ({ nombre: h.nombre, uso: h.uso }))).toEqual(filas);
  });

  it('cada herramienta tiene descripción en español y esquema de entrada', () => {
    for (const h of HERRAMIENTAS) {
      expect(h.descripcion.length).toBeGreaterThan(10);
      expect(h.esquema.type).toBe('object');
    }
  });
});

describe('Reglas del contrato', () => {
  it('regla 1: ninguna herramienta toca claves de servicios externos ni claves del CLI', async () => {
    const { api: a, llamadas } = api(competencia);
    for (const h of HERRAMIENTAS) await ejecutarHerramienta(h.nombre, EJEMPLO[h.nombre] ?? {}, a);
    expect(llamadas.length).toBeGreaterThanOrEqual(HERRAMIENTAS.length);
    for (const l of llamadas) expect(l.ruta).not.toMatch(/^\/api\/(conexiones|claves-cli)/);
  });

  it('regla 3: cada llamada lleva quién la hace (claude_cli o claude_mcp) para que la API la apunte en actividad', async () => {
    for (const quien of ['claude_cli', 'claude_mcp'] as const) {
      const { api: a, llamadas } = api(competencia, quien);
      for (const h of HERRAMIENTAS) await ejecutarHerramienta(h.nombre, EJEMPLO[h.nombre] ?? {}, a);
      for (const l of llamadas) {
        expect(l.cabeceras['x-mclips-quien']).toBe(quien);
        expect(l.cabeceras.authorization).toBe(`Bearer ${CLAVE_PRUEBA}`);
      }
    }
  });

  it('las que piden confirmación siempre son publicar, limpiar_publicado y limpiar_restos, y sin token no llaman', async () => {
    const siempre = HERRAMIENTAS.filter((h) => h.confirmacion === 'siempre');
    expect(siempre.map((h) => h.nombre)).toEqual(['publicar', 'limpiar_publicado', 'limpiar_restos']);
    const { api: a, llamadas } = api();
    for (const h of siempre) await expect(ejecutarHerramienta(h.nombre, {}, a)).rejects.toMatchObject({ codigo: 'sin_confirmacion' });
    expect(llamadas).toHaveLength(0);
  });

  it('ninguna herramienta queda marcada como ruta propuesta (aprobadas en api-local.md)', () => {
    for (const h of HERRAMIENTAS) expect(Object.keys(h)).not.toContain('rutaPropuesta');
  });

  it('todas las rutas van a /api/ de la API local', async () => {
    const { api: a, llamadas } = api(competencia);
    for (const h of HERRAMIENTAS) await ejecutarHerramienta(h.nombre, EJEMPLO[h.nombre] ?? {}, a);
    for (const l of llamadas) expect(l.ruta.startsWith('/api/')).toBe(true);
  });
});

describe('publicar: sin token de confirmación no se publica', () => {
  for (const args of [{}, { token_confirmacion: '' }, { token_confirmacion: '   ' }, { token_confirmacion: 42 }, { confirmar: true }]) {
    it(`rechaza ${JSON.stringify(args)} sin llamar a la API`, async () => {
      const { api: a, llamadas } = api();
      const e = (await ejecutarHerramienta('publicar', args, a).catch((x: unknown) => x)) as ErrorMclips;
      expect(e).toBeInstanceOf(ErrorMclips);
      expect(e.message).toMatch(/vista previa/i);
      expect(llamadas).toHaveLength(0);
    });
  }

  it('con token: un solo POST /api/publicaciones con confirmar:true y el token, y nada más', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('publicar', { token_confirmacion: 'tok-123', confirmar: false, version_id: 'otra', saltar: true }, a);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/publicaciones', cuerpo: { confirmar: true, token_confirmacion: 'tok-123' } });
    expect(Object.keys(llamadas[0].cuerpo as object).sort()).toEqual(['confirmar', 'token_confirmacion']);
  });

  it('si la API dice que el token caducó, el error llega tal cual en español', async () => {
    const { api: a } = api(() => ({ status: 409, cuerpo: { error: { codigo: 'token_caducado', mensaje: 'La vista previa caducó (más de 10 min). Pide otra.' } } }));
    await expect(ejecutarHerramienta('publicar', { token_confirmacion: 'viejo' }, a)).rejects.toMatchObject({
      codigo: 'token_caducado',
      message: 'La vista previa caducó (más de 10 min). Pide otra.',
    });
  });

  it('vista_previa_publicacion va a /api/publicaciones/vista-previa y nunca a /api/publicaciones', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('vista_previa_publicacion', EJEMPLO.vista_previa_publicacion, a);
    expect(llamadas.map((l) => `${l.metodo} ${l.ruta}`)).toEqual(['POST /api/publicaciones/vista-previa']);
  });
});

describe('buscar_competencia: gasta créditos, así que primero vista previa', () => {
  it('sin token pide la vista previa; con token confirma', async () => {
    const { api: a, llamadas } = api(competencia);
    await ejecutarHerramienta('buscar_competencia', { usuario: '@Rival' }, a);
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', token_confirmacion: 'tok-9' }, a);
    expect(llamadas.map((l) => `${l.metodo} ${l.ruta}`)).toEqual([
      'GET /api/competencia',
      'POST /api/competencia/CC1/buscar/vista-previa',
      'GET /api/competencia',
      'POST /api/competencia/CC1/buscar',
    ]);
    expect(llamadas[3].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok-9' });
  });

  it('acepta la lista envuelta de la app ({ competencia: [...] }, api-local.md regla 6)', async () => {
    const { api: a, llamadas } = api((l) => (l.ruta === '/api/competencia' ? { cuerpo: { competencia: [{ id: 'CC7', usuario: '@Rival' }] } } : { cuerpo: {} }));
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival' }, a);
    expect(llamadas[1].ruta).toBe('/api/competencia/CC7/buscar/vista-previa');
  });

  it('una cuenta que no está en la competencia da error y no gasta', async () => {
    const { api: a, llamadas } = api(competencia);
    await expect(ejecutarHerramienta('buscar_competencia', { usuario: 'otra' }, a)).rejects.toThrow(/no está en tu competencia/);
    expect(llamadas.map((l) => l.ruta)).toEqual(['/api/competencia']);
  });
});

describe('Seguridad de la conexión con la API local', () => {
  it('dirección por defecto: 127.0.0.1:4317; MCLIPS_PUERTO la cambia; MCLIPS_URL manda', () => {
    expect(urlPorDefecto({})).toBe('http://127.0.0.1:4317');
    expect(urlPorDefecto({ MCLIPS_PUERTO: '5000' })).toBe('http://127.0.0.1:5000');
    expect(urlPorDefecto({ MCLIPS_PUERTO: '5000', MCLIPS_URL: 'http://localhost:6000' })).toBe('http://localhost:6000');
    expect(urlPorDefecto({ MCLIPS_PUERTO: 'abc' })).toBe('http://127.0.0.1:4317');
  });

  it('informe 17, punto 5: una lectura se corta si la app no responde; un POST no lleva límite', async () => {
    const colgada: Parameters<typeof crearApi>[0]['fetch'] = (_url, init) =>
      new Promise((_r, rechazar) => {
        init?.signal?.addEventListener('abort', () => rechazar(init.signal!.reason));
      });
    const api = crearApi({ base: 'http://127.0.0.1:4317', clave: CLAVE_PRUEBA, quien: 'claude_cli', fetch: colgada, tiempoMaxLecturaMs: 20 });
    await expect(api.llamar('GET', '/api/trabajos')).rejects.toMatchObject({ codigo: 'app_no_responde' });
    const vistos: (AbortSignal | null | undefined)[] = [];
    const responde: Parameters<typeof crearApi>[0]['fetch'] = async (_url, init) => {
      vistos.push(init?.signal);
      return new Response('{}', { status: 200 });
    };
    const api2 = crearApi({ base: 'http://127.0.0.1:4317', clave: CLAVE_PRUEBA, quien: 'claude_cli', fetch: responde });
    await api2.llamar('POST', '/api/trabajos', { cuerpo: {} });
    await api2.llamar('GET', '/api/trabajos');
    expect(vistos[0]).toBeUndefined();
    expect(vistos[1]).toBeInstanceOf(AbortSignal);
  });

  it('sin clave no llama', async () => {
    const f = apiFalsa();
    expect(() => crearApi({ base: 'http://127.0.0.1:4317', clave: '', quien: 'claude_cli', fetch: f.fetch })).toThrow(/MCLIPS_CLAVE/);
  });

  it('solo habla con el propio equipo (127.0.0.1, localhost o ::1)', () => {
    const f = apiFalsa();
    for (const base of ['https://ejemplo.com', 'http://192.168.1.10:3000', 'http://127.0.0.1.ejemplo.com']) {
      expect(() => crearApi({ base, clave: CLAVE_PRUEBA, quien: 'claude_cli', fetch: f.fetch })).toThrow(/solo .*este equipo/i);
    }
    for (const base of ['http://127.0.0.1:3000', 'http://localhost:3000', 'http://[::1]:3000']) {
      expect(() => crearApi({ base, clave: CLAVE_PRUEBA, quien: 'claude_cli', fetch: f.fetch })).not.toThrow();
    }
  });

  it('crear_versiones: sin título no manda cuerpo; con título lo manda (regla 16)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('crear_versiones', { clip_id: 'C1' }, a);
    await ejecutarHerramienta('crear_versiones', { clip_id: 'C1', titulo: ' Tres errores ' }, a);
    expect(llamadas[0].cuerpo).toBeNull();
    expect(llamadas[1].cuerpo).toEqual({ titulo: 'Tres errores' });
    await expect(ejecutarHerramienta('crear_versiones', { clip_id: 'C1', titulo: 5 }, a)).rejects.toThrow(/titulo/i);
  });

  it('crear_versiones: su descripción dice lo que gasta de Claude con «Ganchos que aprenden» (ganchos 3.6)', () => {
    const d = HERRAMIENTAS.find((h) => h.nombre === 'crear_versiones')!.descripcion;
    expect(d).toMatch(/«Ganchos que aprenden» encendidos?, gasta 1 llamada a Claude por clip \(2 si la primera respuesta no vale\)/);
    expect(d).toMatch(/apagados?, 0/);
  });

  it('los identificadores van codificados en la ruta (no se puede saltar a otra ruta)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('crear_versiones', { clip_id: '../conexiones/zernio' }, a);
    expect(llamadas[0].ruta).toBe('/api/clips/..%2Fconexiones%2Fzernio/versiones');
  });

  it('un identificador «.» o «..» no salta a otra ruta (la URL los resolvería como carpetas)', async () => {
    const { api: a, llamadas } = api();
    for (const raro of ['..', '.', ' .. ']) {
      await expect(ejecutarHerramienta('crear_versiones', { clip_id: raro }, a)).rejects.toThrow(/clip_id/);
      await expect(ejecutarHerramienta('borrar_estilo', { estilo_id: raro }, a)).rejects.toThrow(/estilo_id/);
    }
    expect(llamadas).toEqual([]);
  });

  it('un error de la API sin forma conocida no muestra el cuerpo entero', async () => {
    const { api: a } = api(() => ({ status: 500, cuerpo: 'x'.repeat(5000) }));
    const e = (await ejecutarHerramienta('ver_marca', {}, a).catch((x: unknown) => x)) as ErrorMclips;
    expect(e).toBeInstanceOf(ErrorMclips);
    expect(e.message.length).toBeLessThan(300);
  });
});

// Herramientas añadidas el 2026-12-09 (P2: FR-035, FR-025, SC-006). Cada una llama a una ruta que ya existe, tal cual.
const ruta = (l: { metodo: string; ruta: string }) => `${l.metodo} ${l.ruta}`;
/** Nombres de los campos de un multipart, en orden (forEach: las pruebas no cargan DOM.Iterable). */
function clavesDe(form: FormData): string[] {
  const claves: string[] = [];
  form.forEach((_v, k) => claves.push(k));
  return claves;
}

describe('Brutos, clips, versiones y trabajos', () => {
  it('subir_bruto: archivo, carpeta o enlace, tal cual, a POST /api/brutos', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('subir_bruto', { archivo: '/Users/yo/Videos/charla.mp4' }, a);
    await ejecutarHerramienta('subir_bruto', { carpeta: '/Users/yo/Videos' }, a);
    await ejecutarHerramienta('subir_bruto', { url: 'https://ejemplo.com/v.mp4' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/brutos', 'POST /api/brutos', 'POST /api/brutos']);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([{ archivo: '/Users/yo/Videos/charla.mp4' }, { carpeta: '/Users/yo/Videos' }, { url: 'https://ejemplo.com/v.mp4' }]);
  });

  it('subir_bruto: aceptar_grande viaja como true (booleano en el MCP, «si» en el CLI) y solo si se pide', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('subir_bruto', { archivo: '/v/a.mp4', aceptar_grande: true }, a);
    await ejecutarHerramienta('subir_bruto', { archivo: '/v/a.mp4', aceptar_grande: 'si' }, a);
    await ejecutarHerramienta('subir_bruto', { archivo: '/v/a.mp4', aceptar_grande: false }, a);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([
      { archivo: '/v/a.mp4', aceptar_grande: true },
      { archivo: '/v/a.mp4', aceptar_grande: true },
      { archivo: '/v/a.mp4' },
    ]);
    await expect(ejecutarHerramienta('subir_bruto', { archivo: '/v/a.mp4', aceptar_grande: 'tal vez' }, a)).rejects.toThrow(/aceptar_grande/);
  });

  for (const args of [{}, { archivo: '/v/a.mp4', url: 'https://ejemplo.com/v.mp4' }, { archivo: '/v/a.mp4', carpeta: '/v' }, { archivo: '  ' }]) {
    it(`subir_bruto: exactamente uno de archivo, carpeta o url; ${JSON.stringify(args)} no llama`, async () => {
      const { api: a, llamadas } = api();
      await expect(ejecutarHerramienta('subir_bruto', args, a)).rejects.toThrow(/archivo.*carpeta.*url/);
      expect(llamadas).toHaveLength(0);
    });
  }

  it('subir_bruto: el 409 archivo_grande de la app llega con su código', async () => {
    const { api: a } = api(() => ({ status: 409, cuerpo: { error: { codigo: 'archivo_grande', mensaje: '«a.mp4» pesa 6.0 GB (más de 5 GB).' } } }));
    await expect(ejecutarHerramienta('subir_bruto', { archivo: '/v/a.mp4' }, a)).rejects.toMatchObject({ codigo: 'archivo_grande' });
  });

  it('listar_brutos, listar_clips, listar_versiones y ver_trabajo son lecturas (GET) de su ruta', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('listar_brutos', {}, a);
    await ejecutarHerramienta('listar_clips', { bruto_id: 'B1' }, a);
    await ejecutarHerramienta('listar_versiones', { clip_id: 'C1' }, a);
    await ejecutarHerramienta('ver_trabajo', { trabajo_id: 'T1' }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/brutos', 'GET /api/brutos/B1/clips', 'GET /api/clips/C1/versiones', 'GET /api/trabajos/T1']);
    for (const l of llamadas) expect(l.cuerpo).toBeNull();
  });

  // listar_clips sin bruto lista todos (GET /api/clips, regla 42; noche 11/12).
  it('sin el id no llaman', async () => {
    const { api: a, llamadas } = api();
    for (const n of ['listar_versiones', 'ver_trabajo']) await expect(ejecutarHerramienta(n, {}, a)).rejects.toThrow(/Falta/);
    expect(llamadas).toHaveLength(0);
  });
});

describe('Estilos: listar, validar y añadir desde una carpeta (regla 26, multipart)', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  function carpetaEstilo(o: { transcripcion?: boolean; capturas?: boolean; sinSpec?: boolean; sinMuestra?: boolean } = {}) {
    const dir = mkdtempSync(path.join(tmpdir(), 'mclips-estilo-'));
    if (!o.sinSpec) writeFileSync(path.join(dir, 'spec.json'), '{"capas":[]}');
    if (!o.sinMuestra) writeFileSync(path.join(dir, 'muestra.mp4'), Buffer.from('mp4 de mentira'));
    if (o.transcripcion) writeFileSync(path.join(dir, 'transcripcion.json'), '{"palabras":[]}');
    writeFileSync(path.join(dir, 'notas.txt'), 'no se manda');
    if (o.capturas) {
      mkdirSync(path.join(dir, 'capturas'));
      writeFileSync(path.join(dir, 'capturas', 'b.JPG'), Buffer.from([0xff, 0xd8, 0xff, 0]));
      writeFileSync(path.join(dir, 'capturas', 'a.png'), PNG);
      writeFileSync(path.join(dir, 'capturas', 'c.webp'), Buffer.from('RIFF0000WEBP'));
      writeFileSync(path.join(dir, 'capturas', '.DS_Store'), 'x');
      writeFileSync(path.join(dir, 'capturas', 'leeme.txt'), 'x');
    }
    return dir;
  }
  const carpetas: string[] = [];
  afterAll(() => {
    for (const d of carpetas) rmSync(d, { recursive: true, force: true });
  });
  const nueva = (o?: Parameters<typeof carpetaEstilo>[0]) => {
    const d = carpetaEstilo(o);
    carpetas.push(d);
    return d;
  };

  it('listar_estilos: GET /api/estilos; validar_estilo: POST /api/estilos/:id/validar (regla 15)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('listar_estilos', {}, a);
    await ejecutarHerramienta('validar_estilo', { estilo_id: 'S1' }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/estilos', 'POST /api/estilos/S1/validar']);
  });

  it('anadir_estilo: un multipart con nombre, motor reelkit, spec, muestra, transcripción y capturas (sin lo demás)', async () => {
    const dir = nueva({ transcripcion: true, capturas: true });
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('anadir_estilo', { carpeta: dir, nombre: ' Subtítulos grandes ' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/estilos']);
    const l = llamadas[0];
    expect(l.cabeceras['content-type']).toBeUndefined(); // lo pone fetch con su boundary
    expect(l.cabeceras.authorization).toBe(`Bearer ${CLAVE_PRUEBA}`);
    const form = l.cuerpo as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(clavesDe(form)).toEqual(['nombre', 'motor', 'spec', 'muestra', 'transcripcion', 'capturas', 'capturas', 'capturas']);
    expect(form.get('nombre')).toBe('Subtítulos grandes');
    expect(form.get('motor')).toBe('reelkit');
    const spec = form.get('spec') as File;
    expect(spec.name).toBe('spec.json');
    expect(await spec.text()).toBe('{"capas":[]}');
    expect((form.get('muestra') as File).name).toBe('muestra.mp4');
    expect((form.get('muestra') as File).type).toBe('video/mp4');
    expect((form.get('transcripcion') as File).name).toBe('transcripcion.json');
    const capturas = form.getAll('capturas') as File[];
    expect(capturas.map((c) => [c.name, c.type])).toEqual([
      ['a.png', 'image/png'],
      ['b.JPG', 'image/jpeg'],
      ['c.webp', 'image/webp'],
    ]);
    expect(Buffer.from(await capturas[0].arrayBuffer())).toEqual(PNG);
  });

  it('anadir_estilo: sin transcripción ni capturas manda solo lo obligatorio', async () => {
    const dir = nueva();
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('anadir_estilo', { carpeta: dir, nombre: 'Básico' }, a);
    expect(clavesDe(llamadas[0].cuerpo as FormData)).toEqual(['nombre', 'motor', 'spec', 'muestra']);
  });

  it('anadir_estilo: sin spec.json o sin muestra.mp4, ruta relativa, carpeta que no existe o sin nombre: error en español y no llama', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('anadir_estilo', { carpeta: nueva({ sinSpec: true }), nombre: 'X' }, a)).rejects.toThrow(/spec\.json/);
    await expect(ejecutarHerramienta('anadir_estilo', { carpeta: nueva({ sinMuestra: true }), nombre: 'X' }, a)).rejects.toThrow(/muestra\.mp4/);
    await expect(ejecutarHerramienta('anadir_estilo', { carpeta: 'estilos/mio', nombre: 'X' }, a)).rejects.toThrow(/ruta completa/);
    await expect(ejecutarHerramienta('anadir_estilo', { carpeta: path.join(tmpdir(), 'mclips-no-existe-xyz'), nombre: 'X' }, a)).rejects.toThrow(/No encuentro/);
    await expect(ejecutarHerramienta('anadir_estilo', { carpeta: nueva() }, a)).rejects.toThrow(/nombre/);
    expect(llamadas).toHaveLength(0);
  });

  it('anadir_estilo: los errores de la app (409 nombre_repetido, 413 muestra_larga) llegan con su código', async () => {
    const { api: a } = api(() => ({ status: 413, cuerpo: { error: { codigo: 'muestra_larga', mensaje: 'La muestra pasa de 15 s.' } } }));
    await expect(ejecutarHerramienta('anadir_estilo', { carpeta: nueva(), nombre: 'X' }, a)).rejects.toMatchObject({ codigo: 'muestra_larga' });
  });
});

describe('Descripciones, guiones, ganadores, métricas, cuentas y ubicaciones', () => {
  it('escribir_descripciones: POST /api/clips/:id/descripciones con tema e idioma solo si se dan (regla 24)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('escribir_descripciones', { clip_id: 'C1' }, a);
    await ejecutarHerramienta('escribir_descripciones', { clip_id: 'C1', tema: 'Ventas', idioma: 'es-ES' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/clips/C1/descripciones', 'POST /api/clips/C1/descripciones']);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([{}, { tema: 'Ventas', idioma: 'es-ES' }]);
  });

  it('rehacer_guion: POST /api/guiones/:id/rehacer { accion, idioma? } (regla 25); sin acción no llama', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('rehacer_guion', { guion_id: 'G1', accion: 'acortar' }, a);
    await ejecutarHerramienta('rehacer_guion', { guion_id: 'G1', accion: 'otro_gancho', idioma: 'en' }, a);
    await expect(ejecutarHerramienta('rehacer_guion', { guion_id: 'G1' }, a)).rejects.toThrow(/accion/);
    expect(llamadas.map(ruta)).toEqual(['POST /api/guiones/G1/rehacer', 'POST /api/guiones/G1/rehacer']);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([{ accion: 'acortar' }, { accion: 'otro_gancho', idioma: 'en' }]);
  });

  it('marcar_ganador: POST /api/ganadores { publicacion_id }; leer_metricas_ahora: POST /api/metricas/leer-ahora', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('marcar_ganador', { publicacion_id: 'P1' }, a);
    await ejecutarHerramienta('leer_metricas_ahora', {}, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/ganadores', 'POST /api/metricas/leer-ahora']);
    expect(llamadas[0].cuerpo).toEqual({ publicacion_id: 'P1' });
  });

  it('anadir_cuenta: POST /api/cuentas { red: "instagram", usuario, zernio_cuenta_id? }', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('anadir_cuenta', { usuario: 'mi_cuenta' }, a);
    await ejecutarHerramienta('anadir_cuenta', { usuario: 'mi_cuenta', zernio_cuenta_id: 'Z9' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/cuentas', 'POST /api/cuentas']);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([
      { red: 'instagram', usuario: 'mi_cuenta' },
      { red: 'instagram', usuario: 'mi_cuenta', zernio_cuenta_id: 'Z9' },
    ]);
  });

  it('listar_ubicaciones: GET; crear_ubicacion: POST con latitud y longitud como números (regla 20)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('listar_ubicaciones', {}, a);
    await ejecutarHerramienta('crear_ubicacion', { ciudad: 'Madrid', pais: 'España', latitud: 40.4168, longitud: -3.7038 }, a);
    await ejecutarHerramienta('crear_ubicacion', { ciudad: 'Bogotá', pais: 'Colombia', latitud: '4.711', longitud: '-74.0721', estado: 'Cundinamarca', codigo: '110111' }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/ubicaciones', 'POST /api/ubicaciones', 'POST /api/ubicaciones']);
    expect(llamadas[1].cuerpo).toEqual({ ciudad: 'Madrid', pais: 'España', latitud: 40.4168, longitud: -3.7038 });
    expect(llamadas[2].cuerpo).toEqual({ ciudad: 'Bogotá', pais: 'Colombia', latitud: 4.711, longitud: -74.0721, estado: 'Cundinamarca', codigo: '110111' });
  });

  it('crear_ubicacion: latitud o longitud que no son números, o que faltan: error y no llama', async () => {
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('crear_ubicacion', { ciudad: 'X', pais: 'Y', latitud: 'norte', longitud: 1 }, a)).rejects.toThrow(/latitud/);
    await expect(ejecutarHerramienta('crear_ubicacion', { ciudad: 'X', pais: 'Y', latitud: 1 }, a)).rejects.toThrow(/longitud/);
    await expect(ejecutarHerramienta('crear_ubicacion', { ciudad: 'X', pais: 'Y', latitud: '', longitud: 1 }, a)).rejects.toThrow(/latitud/);
    expect(llamadas).toHaveLength(0);
  });
});

describe('Limpiar lo publicado: borra archivos, así que vista previa y token, como publicar (regla 21)', () => {
  it('vista_previa_limpieza va a /api/sistema/limpiar/vista-previa con {} y nunca a /api/sistema/limpiar', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('vista_previa_limpieza', { token_confirmacion: 'tok', confirmar: true }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/sistema/limpiar/vista-previa']);
    expect(llamadas[0].cuerpo).toEqual({});
  });

  for (const args of [{}, { token_confirmacion: '' }, { token_confirmacion: '   ' }, { token_confirmacion: 42 }, { confirmar: true }]) {
    it(`limpiar_publicado rechaza ${JSON.stringify(args)} sin llamar a la API`, async () => {
      const { api: a, llamadas } = api();
      const e = (await ejecutarHerramienta('limpiar_publicado', args, a).catch((x: unknown) => x)) as ErrorMclips;
      expect(e).toBeInstanceOf(ErrorMclips);
      expect(e.codigo).toBe('sin_confirmacion');
      expect(e.message).toMatch(/vista previa/i);
      expect(e.message).toMatch(/vista_previa_limpieza|limpiar --vista-previa/);
      expect(llamadas).toHaveLength(0);
    });
  }

  it('con token: un solo POST /api/sistema/limpiar con confirmar:true y el token, y nada más', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('limpiar_publicado', { token_confirmacion: 'tok-7', confirmar: false, todo: true }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/sistema/limpiar']);
    expect(llamadas[0].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok-7' });
  });

  it('limpiar_publicado pide confirmación siempre y exige el token en su esquema', () => {
    const h = HERRAMIENTAS.find((x) => x.nombre === 'limpiar_publicado')!;
    expect(h.confirmacion).toBe('siempre');
    expect(h.esquema.required).toEqual(['token_confirmacion']);
    expect(h.descripcion).toMatch(/vista_previa_limpieza/);
  });
});

// Noche del 2026-12-09/10 (N8, FR-025): el Editor por botones o por Claude, con las mismas rutas.
describe('recortar_largo: max_clips opcional (entero de 1 a 20)', () => {
  it('sin max_clips no manda cuerpo; con él manda { max_clips } como número (MCP o texto del CLI)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('recortar_largo', { bruto_id: 'B1' }, a);
    await ejecutarHerramienta('recortar_largo', { bruto_id: 'B1', max_clips: 5 }, a);
    await ejecutarHerramienta('recortar_largo', { bruto_id: 'B1', max_clips: '20' }, a);
    await ejecutarHerramienta('recortar_largo', { bruto_id: 'B1', max_clips: 1 }, a);
    expect(llamadas.map(ruta)).toEqual(Array(4).fill('POST /api/brutos/B1/recortar'));
    expect(llamadas.map((l) => l.cuerpo)).toEqual([null, { max_clips: 5 }, { max_clips: 20 }, { max_clips: 1 }]);
  });

  for (const malo of [0, 21, 2.5, 'tres', '', -1]) {
    it(`max_clips = ${JSON.stringify(malo)}: error en español y no llama`, async () => {
      const { api: a, llamadas } = api();
      await expect(ejecutarHerramienta('recortar_largo', { bruto_id: 'B1', max_clips: malo }, a)).rejects.toThrow(/max_clips.*1 a 20/);
      expect(llamadas).toHaveLength(0);
    });
  }

  it('el esquema del MCP declara max_clips como entero opcional', () => {
    const h = HERRAMIENTAS.find((x) => x.nombre === 'recortar_largo')!;
    expect(h.esquema.properties.max_clips?.type).toBe('integer');
    expect(h.esquema.required).toEqual(['bruto_id']);
  });
});

describe('editar_clip: spec opcional (objeto en el MCP, archivo JSON en el CLI; regla 14)', () => {
  const SPEC = { capas: [{ tipo: 'subtitulos', tamano: 72 }] };

  it('sin spec manda { estilo_id }; con spec (objeto) manda { estilo_id, spec } tal cual', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1' }, a);
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', spec: SPEC }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/clips/C1/editar', 'POST /api/clips/C1/editar']);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([{ estilo_id: 'S1' }, { estilo_id: 'S1', spec: SPEC }]);
  });

  for (const malo of [[1, 2], 'spec.json', 7, null]) {
    it(`spec = ${JSON.stringify(malo)} no es un objeto: error en español y no llama`, async () => {
      const { api: a, llamadas } = api();
      await expect(ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', spec: malo }, a)).rejects.toThrow(/spec.*objeto/);
      expect(llamadas).toHaveLength(0);
    });
  }

  it('spec_archivo (lo que rellena «--spec» del CLI): lee el JSON de este equipo y manda el objeto', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mclips-spec-'));
    try {
      writeFileSync(path.join(dir, 'spec.json'), JSON.stringify(SPEC));
      writeFileSync(path.join(dir, 'lista.json'), '[1,2]');
      writeFileSync(path.join(dir, 'roto.json'), '{ no es json');
      const { api: a, llamadas } = api();
      await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', spec_archivo: path.join(dir, 'spec.json') }, a);
      expect(llamadas[0].cuerpo).toEqual({ estilo_id: 'S1', spec: SPEC });
      await expect(ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', spec_archivo: path.join(dir, 'no-esta.json') }, a)).rejects.toThrow(/No encuentro/);
      await expect(ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', spec_archivo: path.join(dir, 'roto.json') }, a)).rejects.toThrow(/JSON/);
      await expect(ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', spec_archivo: path.join(dir, 'lista.json') }, a)).rejects.toThrow(/objeto/);
      expect(llamadas).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('el esquema del MCP declara spec como objeto opcional', () => {
    const h = HERRAMIENTAS.find((x) => x.nombre === 'editar_clip')!;
    expect(h.esquema.properties.spec?.type).toBe('object');
    expect(h.esquema.required).toEqual(['clip_id', 'estilo_id']);
  });
});

describe('borrar_estilo y transcribir_estilo (regla 29)', () => {
  it('borrar_estilo: DELETE /api/estilos/:id sin cuerpo; transcribir_estilo: POST /api/estilos/:id/transcribir sin cuerpo', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('borrar_estilo', { estilo_id: 'S1' }, a);
    await ejecutarHerramienta('transcribir_estilo', { estilo_id: 'S 2' }, a);
    expect(llamadas.map(ruta)).toEqual(['DELETE /api/estilos/S1', 'POST /api/estilos/S%202/transcribir']);
    for (const l of llamadas) expect(l.cuerpo).toBeNull();
  });

  it('sin estilo_id no llaman', async () => {
    const { api: a, llamadas } = api();
    for (const n of ['borrar_estilo', 'transcribir_estilo']) await expect(ejecutarHerramienta(n, {}, a)).rejects.toThrow(/estilo_id/);
    expect(llamadas).toHaveLength(0);
  });

  it('los 409 de la app (estilo_completo, estilo_incompleto) y el 404 llegan con su código', async () => {
    const { api: a } = api(() => ({ status: 409, cuerpo: { error: { codigo: 'estilo_completo', mensaje: 'El estilo ya tiene transcripción.' } } }));
    await expect(ejecutarHerramienta('transcribir_estilo', { estilo_id: 'S1' }, a)).rejects.toMatchObject({ codigo: 'estilo_completo' });
    const { api: b } = api(() => ({ status: 404, cuerpo: { error: { codigo: 'no_encontrado', mensaje: 'No existe ese estilo.' } } }));
    await expect(ejecutarHerramienta('borrar_estilo', { estilo_id: 'S9' }, b)).rejects.toMatchObject({ codigo: 'no_encontrado' });
  });
});

// crear_carrusel y el resto de carruseles (regla 56): pruebas en carruseles.test.ts.

describe('FR-043 (regla 46): páginas oficiales', () => {
  it('buscar_paginas: POST /api/clips/:id/paginas sin cuerpo; listar_paginas: GET', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('buscar_paginas', { clip_id: 'C 1' }, a);
    await ejecutarHerramienta('listar_paginas', { clip_id: 'C1' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/clips/C%201/paginas', 'GET /api/clips/C1/paginas']);
    expect(llamadas[0].cuerpo).toBeNull();
  });

  it('sin clip_id no llaman; los 409 de la app (sin_navegador, sin_transcripcion) llegan con su código', async () => {
    const { api: a, llamadas } = api();
    for (const n of ['buscar_paginas', 'listar_paginas']) await expect(ejecutarHerramienta(n, {}, a)).rejects.toThrow(/clip_id/);
    expect(llamadas).toHaveLength(0);
    const { api: b } = api(() => ({ status: 409, cuerpo: { error: { codigo: 'sin_navegador', mensaje: 'No hay ningún navegador.' } } }));
    await expect(ejecutarHerramienta('buscar_paginas', { clip_id: 'C1' }, b)).rejects.toMatchObject({ codigo: 'sin_navegador' });
  });

  it('la descripción de buscar_paginas dice que usa Claude con búsqueda web y abre las páginas', () => {
    const d = HERRAMIENTAS.find((x) => x.nombre === 'buscar_paginas')!.descripcion;
    expect(d).toMatch(/Claude/);
    expect(d).toMatch(/búsqueda web/);
    expect(d).toMatch(/captura/);
  });

  it('editar_clip manda `paginas`: objeto desde el MCP, «hueco=pagina,…» desde el CLI', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', paginas: { producto: 'p1' } }, a);
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', paginas: 'producto=p1, precios=p2' }, a);
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1' }, a);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([
      { estilo_id: 'S1', paginas: { producto: 'p1' } },
      { estilo_id: 'S1', paginas: { producto: 'p1', precios: 'p2' } },
      { estilo_id: 'S1' },
    ]);
  });

  it('editar_clip con `paginas` mal escrito no llama', async () => {
    const { api: a, llamadas } = api();
    for (const malo of ['producto', 'producto=', '=p1', 'a=p1,a=p2', 3, ['producto']]) {
      await expect(ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', paginas: malo }, a)).rejects.toThrow(/paginas/);
    }
    expect(llamadas).toHaveLength(0);
    const h = HERRAMIENTAS.find((x) => x.nombre === 'editar_clip')!;
    expect(h.esquema.properties.paginas?.type).toBe('object');
    expect(h.cli.opciones?.['--paginas']).toBe('paginas');
  });
});

// H17 (2026-12-13): Claude consulta por MCP la competencia, sus vídeos y las publicaciones. Solo leen: GET a rutas que ya existen.
describe('H17: herramientas de lectura (competencia, vídeos, publicaciones)', () => {
  const NOMBRES = ['listar_competencia', 'listar_videos_competencia', 'listar_publicaciones'];
  const h = (n: string) => HERRAMIENTAS.find((x) => x.nombre === n)!;

  it('van justo antes de crear_estilo_desde_enlace (después vienen las 5 de Versiones v2, del 2026-12-13), sin confirmación y con un esquema que no admite campos de más', () => {
    const i = HERRAMIENTAS.findIndex((x) => x.nombre === 'crear_estilo_desde_enlace');
    expect(HERRAMIENTAS.slice(i - 3, i).map((x) => x.nombre)).toEqual(NOMBRES);
    for (const n of NOMBRES) {
      expect(h(n).confirmacion).toBe('no');
      expect(h(n).esquema.additionalProperties).toBe(false);
      expect(h(n).esquema.required ?? []).toEqual([]);
      expect(h(n).descripcion).toMatch(/Solo lee/);
    }
    expect(Object.keys(h('listar_competencia').esquema.properties)).toEqual([]);
    expect(Object.keys(h('listar_publicaciones').esquema.properties)).toEqual([]);
    expect(h('listar_videos_competencia').esquema.properties).toEqual({ cuenta_id: expect.objectContaining({ type: 'string' }) });
    expect(h('listar_videos_competencia').cli).toEqual({ opciones: { '--cuenta': 'cuenta_id' } });
  });

  it('cada una hace un solo GET a su ruta, sin cuerpo', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('listar_competencia', {}, a);
    await ejecutarHerramienta('listar_videos_competencia', {}, a);
    await ejecutarHerramienta('listar_videos_competencia', { cuenta_id: ' CC 1 ' }, a);
    await ejecutarHerramienta('listar_videos_competencia', { cuenta_id: '  ' }, a);
    await ejecutarHerramienta('listar_publicaciones', {}, a);
    expect(llamadas.map((l) => [`${l.metodo} ${l.ruta}`, l.query])).toEqual([
      ['GET /api/competencia', {}],
      ['GET /api/videos-competencia', {}],
      ['GET /api/videos-competencia', { cuenta: 'CC 1' }],
      ['GET /api/videos-competencia', {}],
      ['GET /api/publicaciones', {}],
    ]);
    for (const l of llamadas) expect(l.cuerpo).toBeNull();
  });

  it('devuelven el JSON de la app tal cual', async () => {
    const cuerpo = { publicaciones: [{ id: 'P1', estado: 'publicada' }] };
    const { api: a } = api(() => ({ cuerpo }));
    await expect(ejecutarHerramienta('listar_publicaciones', {}, a)).resolves.toEqual(cuerpo);
  });

  it('ninguna llama a nada que publique, borre o gaste (FR-034)', async () => {
    const { api: a, llamadas } = api();
    for (const n of NOMBRES) await ejecutarHerramienta(n, { cuenta_id: 'CC1' }, a);
    for (const l of llamadas) {
      expect(l.metodo).toBe('GET');
      expect(l.ruta).not.toMatch(/buscar|vista-previa|borrada|limpiar/);
    }
  });
});

// Estilo desde un enlace (diseño 2026-12-13): gasta 1 crédito, así que va en dos pasos, como buscar_competencia.
describe('crear_estilo_desde_enlace', () => {
  const ARGS = { url: 'https://www.instagram.com/reel/ABC/', nombre: 'Copiado' };
  it('sin token pide la vista previa con el enlace y el nombre', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('crear_estilo_desde_enlace', ARGS, a);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/estilos/enlace/vista-previa', cuerpo: ARGS });
  });
  it('con token confirma; con confirmar_tope, también lo manda', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('crear_estilo_desde_enlace', { ...ARGS, token_confirmacion: 'tok' }, a);
    await ejecutarHerramienta('crear_estilo_desde_enlace', { ...ARGS, token_confirmacion: 'tok', confirmar_tope: 'si' }, a);
    expect(llamadas[0]).toMatchObject({ ruta: '/api/estilos/enlace', cuerpo: { confirmar: true, token_confirmacion: 'tok' } });
    expect(llamadas[0].cuerpo).not.toHaveProperty('confirmar_tope');
    expect(llamadas[1].cuerpo).toMatchObject({ confirmar_tope: true });
  });
  it('pide confirmación si gasta y, sin url o sin nombre, no llama', async () => {
    expect(HERRAMIENTAS.find((h) => h.nombre === 'crear_estilo_desde_enlace')?.confirmacion).toBe('si_gasta');
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('crear_estilo_desde_enlace', { nombre: 'x' }, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
    expect(llamadas).toHaveLength(0);
  });
});

describe('H42 · limpiar restos (ediciones huérfanas, trabajos fallidos, versiones borradas): vista previa y token', () => {
  const plan = {
    simulacion: true,
    por_tipo: {
      ediciones: { elementos: [{ ruta: 'ediciones/E1', bytes: 100, motivo: 'edicion_huerfana' }], bytes: 100 },
      trabajos: { elementos: [{ ruta: 'trabajos/T1', bytes: 300, motivo: 'trabajo_fallido' }], bytes: 300 },
      versiones: { elementos: [], bytes: 0 },
    },
    total_elementos: 2,
    total_bytes: 400,
    token_confirmacion: 'tok-restos',
    caduca_en: '2026-12-15T10:00:00Z',
  };

  it('vista_previa_restos hace un GET /api/sistema/limpieza y devuelve qué pasará, los archivos y el token', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: plan }));
    const r = (await ejecutarHerramienta('vista_previa_restos', { confirmar: true }, a)) as Record<string, unknown>;
    expect(llamadas.map(ruta)).toEqual(['GET /api/sistema/limpieza']);
    expect(r.token_confirmacion).toBe('tok-restos');
    expect(r.que_pasara).toMatch(/2 restos/);
    expect(r.archivos).toEqual([
      { ruta: 'ediciones/E1', bytes: 100, motivo: 'edicion_huerfana' },
      { ruta: 'trabajos/T1', bytes: 300, motivo: 'trabajo_fallido' },
    ]);
    expect(r.total_bytes).toBe(400);
  });

  it('limpiar_restos sin token no llama; con token, un solo POST con confirmar:true y el token', async () => {
    const sin = api();
    await expect(ejecutarHerramienta('limpiar_restos', {}, sin.api)).rejects.toMatchObject({ codigo: 'sin_confirmacion' });
    expect(sin.llamadas).toHaveLength(0);
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('limpiar_restos', { token_confirmacion: 'tok-r', todo: true }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/sistema/limpieza']);
    expect(llamadas[0].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok-r' });
  });
});

describe('muestra_estilo: elegir la muestra de un estilo desde enlace (diseño 2026-12-13 §10)', () => {
  it('con un clip o un bruto, un POST /api/estilos/:id/muestra con solo ese id', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('muestra_estilo', { estilo_id: 'S1', clip_id: 'C1' }, a);
    await ejecutarHerramienta('muestra_estilo', { estilo_id: 'S1', bruto_id: 'B1' }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/estilos/S1/muestra', 'POST /api/estilos/S1/muestra']);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([{ clip_id: 'C1' }, { bruto_id: 'B1' }]);
  });

  it('sin ninguno o con los dos: dato_malo y ninguna llamada', async () => {
    const { api: a, llamadas } = api();
    for (const args of [{ estilo_id: 'S1' }, { estilo_id: 'S1', clip_id: 'C1', bruto_id: 'B1' }]) {
      await expect(ejecutarHerramienta('muestra_estilo', args, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    }
    expect(llamadas).toHaveLength(0);
  });
});

describe('etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho)', () => {
  const ruta = (l: { metodo: string; ruta: string }) => `${l.metodo} ${l.ruta}`;
  const h = (n: string) => HERRAMIENTAS.find((x) => x.nombre === n)!;
  const ganchos = () => ({ cuerpo: { tipos: ['dato'], ellos: [], tuyos: [], pendientes: { ellos: 50, tuyos: 2, total: 52 }, tope: 40 } });

  it('ver_ganchos solo lee: un GET /api/ganchos sin cuerpo', async () => {
    expect(h('ver_ganchos').confirmacion).toBe('no');
    expect(h('ver_ganchos').descripcion).toMatch(/Solo lee/);
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('ver_ganchos', {}, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/ganchos']);
    expect(llamadas[0].cuerpo).toBeNull();
  });

  it('etiquetar_ganchos sin confirmar solo lee y dice cuántas llamadas haría (con el tope); no llama a Claude', async () => {
    expect(h('etiquetar_ganchos').confirmacion).toBe('si_gasta');
    const { api: a, llamadas } = api(ganchos);
    const r = (await ejecutarHerramienta('etiquetar_ganchos', {}, a)) as { videos: number; llamadas: number; que_pasara: string };
    expect(llamadas.map(ruta)).toEqual(['GET /api/ganchos']);
    expect(r).toMatchObject({ videos: 52, llamadas: 40 });
    expect(r.que_pasara).toMatch(/40 llamadas/);
  });

  it('con confirmar (sí; en el CLI, «si»): un solo POST /api/ganchos/etiquetar', async () => {
    for (const confirmar of [true, 'si']) {
      const { api: a, llamadas } = api();
      await ejecutarHerramienta('etiquetar_ganchos', { confirmar }, a);
      expect(llamadas.map(ruta)).toEqual(['POST /api/ganchos/etiquetar']);
    }
    const { api: a, llamadas } = api();
    await expect(ejecutarHerramienta('etiquetar_ganchos', { confirmar: 'quizá' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
    expect(llamadas).toHaveLength(0);
  });
});

describe('«Sacar todo el jugo» (tanda 3 §16)', () => {
  const ruta = (l: { metodo: string; ruta: string }) => `${l.metodo} ${l.ruta}`;
  const h = (n: string) => HERRAMIENTAS.find((x) => x.nombre === n)!;

  it('sacar_jugo sin token pide la vista previa del gasto; con token confirma con el mismo clip', async () => {
    expect(h('sacar_jugo').confirmacion).toBe('si_gasta');
    const v = api();
    await ejecutarHerramienta('sacar_jugo', { clip_id: 'C1' }, v.api);
    expect(v.llamadas.map(ruta)).toEqual(['POST /api/jugo']);
    expect(v.llamadas[0].cuerpo).toEqual({ clip_id: 'C1' });
    const c = api();
    await ejecutarHerramienta('sacar_jugo', { clip_id: 'C1', token_confirmacion: 'T' }, c.api);
    expect(c.llamadas[0].cuerpo).toEqual({ clip_id: 'C1', confirmar: true, token_confirmacion: 'T' });
  });

  it('ver_jugo solo lee el paquete', async () => {
    expect(h('ver_jugo').confirmacion).toBe('no');
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('ver_jugo', { jugo_id: 'J1' }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/jugo/J1']);
  });
});

// Competencia visual (diseño 2026-12-18 §8): la búsqueda va por la cola y el CLI sigue el trabajo; pasar a contenido y clonar.
describe('Competencia 18-dic (T11)', () => {
  const ruta = (l: { metodo: string; ruta: string }) => `${l.metodo} ${l.ruta}`;
  const h = (n: string) => HERRAMIENTAS.find((x) => x.nombre === n)!;
  const CUENTAS = { competencia: [{ id: 'CI', usuario: 'rival', red: 'instagram' }, { id: 'CT', usuario: 'rival', red: 'tiktok' }] };
  const RESULTADO = { cuenta: 'CI', nuevos: 4, creditos: 5, fotos_pagadas: 2, portadas: 1, fotos_paradas_por_tope: false, virales: 3 };

  /** La búsqueda encola (202) y el trabajo pasa por en_curso antes de acabar como diga `final`. */
  function busqueda(final: { estado: string; resultado: unknown }) {
    let vueltas = 0;
    return (l: { metodo: string; ruta: string }) => {
      if (l.ruta === '/api/competencia') return { cuerpo: CUENTAS };
      if (l.ruta.endsWith('/buscar')) return { status: 202, cuerpo: { trabajo_id: 'TB1' } };
      if (l.ruta === '/api/trabajos/TB1') return { cuerpo: vueltas++ === 0 ? { id: 'TB1', estado: 'en_curso', resultado: null } : { id: 'TB1', ...final } };
      return { cuerpo: { ok: true } };
    };
  }

  it('buscar_competencia sigue el trabajo hasta el final y devuelve lo gastado de verdad', async () => {
    ESPERA_TRABAJO.pausa_ms = 1;
    const { api: a, llamadas } = api(busqueda({ estado: 'hecho', resultado: RESULTADO }));
    const r = await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', token_confirmacion: 'tok' }, a);
    expect(llamadas.map(ruta)).toEqual(['GET /api/competencia', 'POST /api/competencia/CI/buscar', 'GET /api/trabajos/TB1', 'GET /api/trabajos/TB1']);
    expect(r).toEqual({ trabajo_id: 'TB1', ...RESULTADO });
  });

  it('sin_conexion y sin_creditos del trabajo salen con el mismo código y mensaje que daba la ruta', async () => {
    ESPERA_TRABAJO.pausa_ms = 1;
    for (const codigo of ['sin_conexion', 'sin_creditos']) {
      const { api: a } = api(busqueda({ estado: 'fallido', resultado: { error: `Fallo ${codigo}`, codigo, mensaje_en: 'x' } }));
      await expect(ejecutarHerramienta('buscar_competencia', { usuario: 'rival', token_confirmacion: 'tok' }, a)).rejects.toMatchObject({ codigo, message: `Fallo ${codigo}` });
    }
  });

  it('si el trabajo tarda más que la espera, devuelve el trabajo para seguirlo con ver_trabajo', async () => {
    ESPERA_TRABAJO.pausa_ms = 1;
    const antes = ESPERA_TRABAJO.max_ms;
    ESPERA_TRABAJO.max_ms = 0;
    try {
      const { api: a } = api((l) => (l.ruta === '/api/competencia' ? { cuerpo: CUENTAS } : l.ruta.endsWith('/buscar') ? { status: 202, cuerpo: { trabajo_id: 'TB1' } } : { cuerpo: { estado: 'en_curso' } }));
      const r = (await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', token_confirmacion: 'tok' }, a)) as Record<string, unknown>;
      expect(r).toMatchObject({ trabajo_id: 'TB1', estado: 'en_curso' });
      expect(String(r.aviso)).toContain('mclips trabajo TB1');
    } finally {
      ESPERA_TRABAJO.max_ms = antes;
    }
  });

  it('red: tiktok elige la cuenta de TikTok; sin red, la de Instagram; una red rara no llama', async () => {
    const t = api((l) => (l.ruta === '/api/competencia' ? { cuerpo: CUENTAS } : { cuerpo: {} }));
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', red: 'tiktok' }, t.api);
    await ejecutarHerramienta('buscar_competencia', { usuario: '@Rival' }, t.api);
    expect(t.llamadas.filter((l) => l.metodo === 'POST').map((l) => l.ruta)).toEqual(['/api/competencia/CT/buscar/vista-previa', '/api/competencia/CI/buscar/vista-previa']);
    const soloTiktok = api((l) => (l.ruta === '/api/competencia' ? { cuerpo: [{ id: 'CT', usuario: 'rival', red: 'tiktok' }] } : { cuerpo: {} }));
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival' }, soloTiktok.api);
    expect(soloTiktok.llamadas.at(-1)?.ruta).toBe('/api/competencia/CT/buscar/vista-previa');
    await expect(ejecutarHerramienta('buscar_competencia', { usuario: 'rival', red: 'tiktok' }, api(() => ({ cuerpo: [{ id: 'CI', usuario: 'rival', red: 'instagram' }] })).api)).rejects.toMatchObject({ codigo: 'no_encontrado' });
    const m = api();
    await expect(ejecutarHerramienta('buscar_competencia', { usuario: 'rival', red: 'youtube' }, m.api)).rejects.toMatchObject({ codigo: 'dato_malo' });
    expect(m.llamadas).toHaveLength(0);
  });

  it('la descripción de buscar_competencia dice el coste nuevo', () => {
    expect(h('buscar_competencia').descripcion).toContain('hasta 3 + 36 créditos; lo normal, 3');
    expect(h('buscar_competencia').esquema.properties.red).toMatchObject({ enum: ['instagram', 'tiktok'] });
  });

  const CONTENIDO: [string, string][] = [
    ['texto_desde_competencia', 'texto'],
    ['gancho_desde_competencia', 'gancho'],
    ['guion_desde_competencia', 'guion'],
  ];

  it('texto, gancho y guion: si gasta, sin token solo dan la vista previa de la acción', async () => {
    for (const [n, accion] of CONTENIDO) {
      expect(h(n).confirmacion, n).toBe('si_gasta');
      const { api: a, llamadas } = api(() => ({ cuerpo: { coste_creditos: 1, que_pasara: 'x', token_confirmacion: 'tk' } }));
      const r = await ejecutarHerramienta(n, { video_competencia_id: 'VC1' }, a);
      expect(llamadas.map(ruta), n).toEqual(['POST /api/videos-competencia/VC1/contenido/vista-previa']);
      expect(llamadas[0].cuerpo, n).toEqual({ accion });
      expect(r).toMatchObject({ token_confirmacion: 'tk' });
    }
  });

  it('si no gasta créditos (ya tiene texto), sin token lo hace directo (sin caja de confirmación, como la app)', async () => {
    for (const [n, accion] of CONTENIDO) {
      const { api: a, llamadas } = api((l) => ({ cuerpo: l.ruta.endsWith('vista-previa') ? { coste_creditos: 0, llamadas_claude: 1, que_pasara: 'x' } : { hecho: accion } }));
      const r = await ejecutarHerramienta(n, { video_competencia_id: 'VC1' }, a);
      expect(llamadas.map(ruta), n).toEqual(['POST /api/videos-competencia/VC1/contenido/vista-previa', 'POST /api/videos-competencia/VC1/contenido']);
      expect(llamadas[1].cuerpo, n).toEqual({ accion });
      expect(r).toEqual({ hecho: accion });
    }
  });

  it('con token confirma con la acción (y confirmar_tope si se da); el guion lleva el gancho si viene', async () => {
    for (const [n, accion] of CONTENIDO) {
      const { api: a, llamadas } = api();
      await ejecutarHerramienta(n, { video_competencia_id: 'VC1', token_confirmacion: 'tk', confirmar_tope: 'si' }, a);
      expect(llamadas.map(ruta), n).toEqual(['POST /api/videos-competencia/VC1/contenido']);
      expect(llamadas[0].cuerpo, n).toEqual({ accion, confirmar: true, token_confirmacion: 'tk', confirmar_tope: true });
    }
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('guion_desde_competencia', { video_competencia_id: 'VC1', gancho: ' Mi gancho ', token_confirmacion: 'tk' }, a);
    expect(llamadas[0].cuerpo).toEqual({ accion: 'guion', gancho: 'Mi gancho', confirmar: true, token_confirmacion: 'tk' });
    expect(h('texto_desde_competencia').esquema.properties).not.toHaveProperty('gancho');
  });

  it('clonar_edicion_competencia: sin token la vista previa del clon; con token, clonar', async () => {
    expect(h('clonar_edicion_competencia').confirmacion).toBe('si_gasta');
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('clonar_edicion_competencia', { video_competencia_id: 'VC1' }, a);
    await ejecutarHerramienta('clonar_edicion_competencia', { video_competencia_id: 'VC1', token_confirmacion: 'tk' }, a);
    await ejecutarHerramienta('clonar_edicion_competencia', { video_competencia_id: 'VC1', token_confirmacion: 'tk', confirmar_tope: true }, a);
    expect(llamadas.map(ruta)).toEqual(['POST /api/videos-competencia/VC1/clonar/vista-previa', 'POST /api/videos-competencia/VC1/clonar', 'POST /api/videos-competencia/VC1/clonar']);
    expect(llamadas[1].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tk' });
    expect(llamadas[2].cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tk', confirmar_tope: true });
  });

  it('sin vídeo no llaman; un id «..» tampoco', async () => {
    for (const n of ['texto_desde_competencia', 'gancho_desde_competencia', 'guion_desde_competencia', 'clonar_edicion_competencia']) {
      const { api: a, llamadas } = api();
      await expect(ejecutarHerramienta(n, {}, a)).rejects.toMatchObject({ codigo: 'falta_dato' });
      await expect(ejecutarHerramienta(n, { video_competencia_id: '..' }, a)).rejects.toMatchObject({ codigo: 'dato_malo' });
      expect(llamadas, n).toHaveLength(0);
    }
  });
});
