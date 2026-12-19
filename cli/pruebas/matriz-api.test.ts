// Matriz CLI/MCP ↔ API local (noche 11→12 dic): cada herramienta hace lo mismo que la ruta que dice usar.
// Cada prueba nació de un fallo encontrado al comparar mcp-y-cli.md con api-local.md y con app/src/app/api/**.
import { describe, expect, it } from 'vitest';
import { ejecutarCli } from '../src/cli.ts';
import { crearApi } from '../src/api.ts';
import { ejecutarHerramienta } from '../src/herramientas.ts';
import { apiFalsa, CLAVE_PRUEBA, ENTORNO } from './api-falsa.ts';

async function correr(argv: string[], responder?: Parameters<typeof apiFalsa>[0], env: Record<string, string> = ENTORNO) {
  const f = apiFalsa(responder);
  let salida = '';
  let errores = '';
  const codigo = await ejecutarCli(argv, { env, fetch: f.fetch, salida: (t) => (salida += t), error: (t) => (errores += t) });
  return { codigo, salida, errores, llamadas: f.llamadas };
}

function api(responder?: Parameters<typeof apiFalsa>[0]) {
  const f = apiFalsa(responder);
  return { api: crearApi({ base: 'http://127.0.0.1:4317', clave: CLAVE_PRUEBA, quien: 'claude_mcp', fetch: f.fetch }), llamadas: f.llamadas };
}

describe('editar_clip · palabra del cierre (regla 48)', () => {
  it('MCP: palabra viaja tal cual en el cuerpo de POST /api/clips/:id/editar', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1', palabra: 'GUÍA' }, a);
    expect(llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/clips/C1/editar', cuerpo: { estilo_id: 'S1', palabra: 'GUÍA' } });
  });

  it('CLI: «mclips editar C1 --estilo S1 --palabra "L\'Oréal 2"» manda la palabra con su acento y su apóstrofo', async () => {
    const r = await correr(['editar', 'C1', '--estilo', 'S1', '--palabra', "L'Oréal 2"]);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0].cuerpo).toEqual({ estilo_id: 'S1', palabra: "L'Oréal 2" });
  });

  it('sin palabra no se manda el campo (la app decide si hace falta)', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('editar_clip', { clip_id: 'C1', estilo_id: 'S1' }, a);
    expect(llamadas[0].cuerpo).toEqual({ estilo_id: 'S1' });
  });
});

const FALTA_PALABRA = {
  status: 400,
  cuerpo: { error: { codigo: 'datos_invalidos', mensaje: 'Escribe la palabra que la gente comentará (sale en el cierre del reel).', mensaje_en: 'Type the word…', campo: 'palabra' } },
};

describe('errores de la API (regla 41: codigo y campo)', () => {
  it('CLI: un 400 con campo dice qué opción corregir, en español, y sale con 1', async () => {
    const r = await correr(['editar', 'C1', '--estilo', 'S1'], () => FALTA_PALABRA);
    expect(r.codigo).toBe(1);
    expect(r.errores).toContain('Escribe la palabra que la gente comentará');
    expect(r.errores).toContain('--palabra');
  });

  it('CLI: a la captura que falta al añadir un estilo le dice dónde ponerla (carpeta capturas/)', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const path = await import('node:path');
    const dir = mkdtempSync(path.join(tmpdir(), 'mclips-estilo-captura-'));
    writeFileSync(path.join(dir, 'spec.json'), '{}');
    writeFileSync(path.join(dir, 'muestra.mp4'), 'x');
    const mensaje = 'Este estilo necesita la captura «producto»: sube una imagen llamada producto.png (o .jpg o .webp).';
    const r = await correr(['estilos', 'anadir', dir, '--nombre', 'Mi estilo'], () => ({ status: 400, cuerpo: { error: { codigo: 'datos_invalidos', mensaje, campo: 'capturas' } } }));
    expect(r.codigo).toBe(1);
    expect(r.errores).toContain(mensaje);
    expect(r.errores).toContain(path.join(dir, 'capturas'));
  });

  it('MCP: el error lleva el código y el campo para que Claude sepa qué argumento corregir', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { crearServidorMcp } = await import('../src/servidor-mcp.ts');
    const { api: a } = api(() => FALTA_PALABRA);
    const [x, y] = InMemoryTransport.createLinkedPair();
    const cliente = new Client({ name: 'prueba', version: '0.0.0' });
    await Promise.all([crearServidorMcp(a).connect(x), cliente.connect(y)]);
    const r = (await cliente.callTool({ name: 'editar_clip', arguments: { clip_id: 'C1', estilo_id: 'S1' } })) as { isError?: boolean; content: { text: string }[] };
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain('Escribe la palabra que la gente comentará');
    expect(r.content[0].text).toMatch(/datos_invalidos/);
    expect(r.content[0].text).toMatch(/campo: palabra/);
  });

  it('CLI --json: el error sale también en JSON (stderr) con codigo, mensaje y campo; stdout vacío', async () => {
    const r = await correr(['editar', 'C1', '--estilo', 'S1', '--json'], () => FALTA_PALABRA);
    expect(r.codigo).toBe(1);
    expect(r.salida).toBe('');
    expect(JSON.parse(r.errores)).toEqual({ error: { codigo: 'datos_invalidos', mensaje: FALTA_PALABRA.cuerpo.error.mensaje, campo: 'palabra' } });
  });

  it('CLI --json con la app apagada: JSON con codigo app_apagada', async () => {
    const env = { ...ENTORNO };
    let errores = '';
    const codigo = await ejecutarCli(['marca', 'ver', '--json'], {
      env,
      fetch: async () => {
        throw new TypeError('fetch failed');
      },
      salida: () => {},
      error: (t) => (errores += t),
    });
    expect(codigo).toBe(1);
    expect(JSON.parse(errores).error).toMatchObject({ codigo: 'app_apagada' });
    expect(JSON.parse(errores).error.mensaje).toMatch(/¿Está abierta\?/);
  });

  it('una respuesta que se corta a medias (conexión rota) da un mensaje claro, no «Error inesperado»', async () => {
    let errores = '';
    const codigo = await ejecutarCli(['marca', 'ver'], {
      env: ENTORNO,
      fetch: async () =>
        new Response(
          new ReadableStream({
            start(c) {
              c.error(new TypeError('terminated'));
            },
          }),
          { status: 200 },
        ),
      salida: () => {},
      error: (t) => (errores += t),
    });
    expect(codigo).toBe(1);
    expect(errores).not.toMatch(/Error inesperado/);
    expect(errores).toMatch(/app/);
  });

  it('un error sin JSON (404 de una ruta que la app no tiene) avisa de que la app puede estar desactualizada', async () => {
    let errores = '';
    const codigo = await ejecutarCli(['paginas', 'listar', 'C1'], {
      env: ENTORNO,
      fetch: async () => new Response('<!DOCTYPE html><h1>404</h1>', { status: 404, headers: { 'content-type': 'text/html' } }),
      salida: () => {},
      error: (t) => (errores += t),
    });
    expect(codigo).toBe(1);
    expect(errores).toMatch(/404/);
    expect(errores).toMatch(/actualiza/i);
  });
});

describe('textos que no prometen lo que la app no hace', () => {
  it('transcribir solo admite vídeos en bruto (POST /api/transcripciones lee el bruto)', async () => {
    const { HERRAMIENTAS } = await import('../src/herramientas.ts');
    const h = HERRAMIENTAS.find((x) => x.nombre === 'transcribir')!;
    expect(h.descripcion + h.esquema.properties.video.description).not.toMatch(/competencia/);
    expect(h.esquema.properties.video.description).toMatch(/bruto/);
    expect(h.uso).toBe('mclips transcribir <bruto>');
  });

  it('sin clave remite a Sistema (donde la app crea las claves), no a Ajustes', async () => {
    const r = await correr(['marca', 'ver'], undefined, { MCLIPS_URL: ENTORNO.MCLIPS_URL });
    expect(r.errores).toMatch(/Sistema → Claves de mclips y del MCP/);
    expect(r.errores).not.toMatch(/Ajustes/);
  });
});

describe('vista_previa_publicacion · reintentar (FR-028b) y carruseles (regla 56)', () => {
  it('reintentar_id basta: la app repite la versión, la cuenta y el tipo de la publicación fallida', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('vista_previa_publicacion', { reintentar_id: 'P9' }, a);
    expect(llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/publicaciones/vista-previa', cuerpo: { reintentar_id: 'P9' } });
    const r = await correr(['publicar', '--vista-previa', '--reintentar', 'P9']);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0].cuerpo).toEqual({ reintentar_id: 'P9' });
  });

  it('sin reintentar siguen haciendo falta la versión y la cuenta (y el tipo por defecto es trial)', async () => {
    const r = await correr(['publicar', '--vista-previa', '--cuenta', 'CS1']);
    expect(r.codigo).toBe(2);
    expect(r.llamadas).toHaveLength(0);
    const ok = await correr(['publicar', '--vista-previa', '--version', 'VE1', '--cuenta', 'CS1', '--texto', "Hoy: L'Oréal y más"]);
    expect(ok.llamadas[0].cuerpo).toEqual({ version_id: 'VE1', cuenta_social_id: 'CS1', tipo: 'trial', texto: "Hoy: L'Oréal y más" });
  });

  it('vuelve a ofrecer carrusel_id (--carrusel): la regla 56 sustituye a carrusel_no_disponible', async () => {
    const { HERRAMIENTAS } = await import('../src/herramientas.ts');
    const h = HERRAMIENTAS.find((x) => x.nombre === 'vista_previa_publicacion')!;
    expect(Object.keys(h.esquema.properties)).toContain('carrusel_id');
    expect(h.cli.opciones?.['--carrusel']).toBe('carrusel_id');
  });
});

describe('los 409 que piden una confirmación más dicen cómo darla en mclips', () => {
  it('archivo_grande → --aceptar-grande si; tope_alcanzado → --confirmar-tope si', async () => {
    const grande = await correr(['brutos', 'subir', '--archivo', '/v/Entrevista enero.mov'], () => ({
      status: 409,
      cuerpo: { error: { codigo: 'archivo_grande', mensaje: '«Entrevista enero.mov» pesa 6.0 GB (más de 5 GB): tardará bastante y ocupará mucho. Si quieres seguir, confirma con «aceptar_grande».' } },
    }));
    expect(grande.codigo).toBe(1);
    expect(grande.llamadas[0].cuerpo).toEqual({ archivo: '/v/Entrevista enero.mov' });
    expect(grande.errores).toContain('--aceptar-grande si');
    const tope = await correr(['competencia', 'buscar', 'rival', '--confirmar', 'tok'], (l) =>
      l.ruta === '/api/competencia'
        ? { cuerpo: { competencia: [{ id: 'CC1', usuario: 'rival' }] } }
        : { status: 409, cuerpo: { error: { codigo: 'tope_alcanzado', mensaje: 'Con esta búsqueda alcanzarías o superarías tu tope mensual de créditos.' } } },
    );
    expect(tope.codigo).toBe(1);
    expect(tope.errores).toContain('--confirmar-tope si');
  });
});

describe('nits de la revisión (A9)', () => {
  it('--confirmar-tope mal escrito: salida 2 y sin llamar a la app (ni al GET de la competencia)', async () => {
    const r = await correr(['competencia', 'buscar', 'rival', '--confirmar', 'tok', '--confirmar-tope', 'quizas']);
    expect(r.codigo).toBe(2);
    expect(r.llamadas).toHaveLength(0);
  });

  it('la pista de confirmación extra solo sale en la herramienta que la admite', async () => {
    const r = await correr(['marca', 'ver'], () => ({ status: 409, cuerpo: { error: { codigo: 'archivo_grande', mensaje: 'Demasiado grande.' } } }));
    expect(r.codigo).toBe(1);
    expect(r.errores).not.toContain('--aceptar-grande');
    const t = await correr(['brutos', 'subir', '--archivo', '/v/a.mp4'], () => ({ status: 409, cuerpo: { error: { codigo: 'tope_alcanzado', mensaje: 'Tope.' } } }));
    expect(t.errores).not.toContain('--confirmar-tope');
  });

  it('arnes-app respeta MCLIPS_ARNES_PUERTO para el puerto de la app', async () => {
    const { puertoDelArnes } = await import('./arnes-app.ts');
    expect(await puertoDelArnes({ MCLIPS_ARNES_PUERTO: '4451' })).toBe(4451);
    const libre = await puertoDelArnes({});
    expect(libre).toBeGreaterThan(0);
  });

  it('cada archivo de contrato suma su desplazamiento a MCLIPS_ARNES_PUERTO (no chocan con --maxWorkers=2)', async () => {
    const { puertoDelArnes, DESPLAZAMIENTO_CONTRATO } = await import('./arnes-app.ts');
    expect(DESPLAZAMIENTO_CONTRATO).toEqual({ 'contrato-app': 0, 'contrato-app-noche': 1, arnes: 2 });
    expect(await puertoDelArnes({ MCLIPS_ARNES_PUERTO: '4456' }, DESPLAZAMIENTO_CONTRATO['contrato-app'])).toBe(4456);
    expect(await puertoDelArnes({ MCLIPS_ARNES_PUERTO: '4456' }, DESPLAZAMIENTO_CONTRATO['contrato-app-noche'])).toBe(4457);
    // Sin la variable, un puerto libre al azar, como antes (el desplazamiento no importa).
    expect(await puertoDelArnes({}, 1)).toBeGreaterThan(0);
  });

  it('un solo arnés: cli/arnes arranca la app con arrancarApp de arnes-app.ts (sin su propio next ni el 4398)', async () => {
    const { readFileSync } = await import('node:fs');
    const fuente = readFileSync(new URL('../arnes/arnes.test.ts', import.meta.url), 'utf8');
    expect(fuente).toMatch(/from '\.\.\/pruebas\/arnes-app\.ts'/);
    expect(fuente).toContain("arrancarApp(DESPLAZAMIENTO_CONTRATO.arnes)");
    expect(fuente).not.toMatch(/spawn\(|next', 'dev'|4398/);
  });

  it('el mclips del arnés usa HOME en la carpeta temporal (nunca lee el ~/.mclips-clave de quien prueba)', async () => {
    const { readFileSync } = await import('node:fs');
    const fuente = readFileSync(new URL('./arnes-app.ts', import.meta.url), 'utf8');
    expect(fuente).toMatch(/env: \{ PATH: process\.env\.PATH \?\? '', HOME: datos, MCLIPS_URL: url/);
  });
});

describe('H37: un solo código para «no existe»', () => {
  it('buscar_competencia con una cuenta que no está da no_encontrado, como la app', async () => {
    const { api: a } = api(() => ({ cuerpo: { competencia: [] } }));
    await expect(ejecutarHerramienta('buscar_competencia', { usuario: 'nadie' }, a)).rejects.toMatchObject({ codigo: 'no_encontrado' });
  });
});

describe('listar_clips · filtro estado (regla 42, FR-025: lo mismo que la interfaz)', () => {
  it('con estado va a GET /api/clips?estado= (y bruto_id si se da); sin nada, todos los clips', async () => {
    const { api: a, llamadas } = api(() => ({ cuerpo: { clips: [] } }));
    await ejecutarHerramienta('listar_clips', { estado: 'con_versiones' }, a);
    await ejecutarHerramienta('listar_clips', { bruto_id: 'B1', estado: 'publicado' }, a);
    await ejecutarHerramienta('listar_clips', {}, a);
    expect(llamadas.map((l) => [l.metodo, l.ruta, l.query])).toEqual([
      ['GET', '/api/clips', { estado: 'con_versiones' }],
      ['GET', '/api/clips', { bruto_id: 'B1', estado: 'publicado' }],
      ['GET', '/api/clips', {}],
    ]);
  });

  it('solo con el bruto sigue igual: GET /api/brutos/:id/clips (404 si el bruto no existe)', async () => {
    const r = await correr(['clips', 'B1']);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ metodo: 'GET', ruta: '/api/brutos/B1/clips' });
    const e = await correr(['clips', '--estado', 'sin_versiones']);
    expect(e.codigo, e.errores).toBe(0);
    expect(e.llamadas[0]).toMatchObject({ ruta: '/api/clips', query: { estado: 'sin_versiones' } });
  });

  it('un estado que no existe: error de uso, sin llamar', async () => {
    const r = await correr(['clips', '--estado', 'todos']);
    expect(r.codigo).toBe(2);
    expect(r.llamadas).toHaveLength(0);
  });
});

const EDICION_EN_CURSO = {
  status: 409,
  cuerpo: { error: { codigo: 'edicion_en_curso', mensaje: 'Este clip ya se está editando. Espera a que acabe.', mensaje_en: 'This clip is already being edited. Wait for it to finish.', trabajo_id: 'T9' } },
};

describe('H45: editar un clip que ya se está editando (409 edicion_en_curso)', () => {
  it('CLI: dice que ya se está editando y cómo seguir esa edición (mclips trabajo <id>), y sale con 1', async () => {
    const r = await correr(['editar', 'C1', '--estilo', 'S1'], () => EDICION_EN_CURSO);
    expect(r.codigo).toBe(1);
    expect(r.errores).toContain('Este clip ya se está editando. Espera a que acabe.');
    expect(r.errores).toContain('mclips trabajo T9');
  });

  it('CLI --json: el error lleva el trabajo_id de la edición en curso', async () => {
    const r = await correr(['--json', 'editar', 'C1', '--estilo', 'S1'], () => EDICION_EN_CURSO);
    expect(r.codigo).toBe(1);
    expect(JSON.parse(r.errores)).toEqual({ error: { codigo: 'edicion_en_curso', mensaje: 'Este clip ya se está editando. Espera a que acabe.', trabajo_id: 'T9' } });
  });
});

describe('códigos de salida', () => {
  it('un error de uso (opción desconocida, falta un dato o sobra uno) sale con 2, como un comando desconocido, y no llama', async () => {
    for (const argv of [['editar', 'C1', '--estilo', 'S1', '--raro', 'x'], ['versiones'], ['marca', 'ver', 'sobra'], ['publicar']]) {
      const r = await correr(argv);
      expect(r.codigo, argv.join(' ')).toBe(2);
      expect(r.llamadas, argv.join(' ')).toHaveLength(0);
    }
  });
});

describe('escribir_guion · idioma (regla 12)', () => {
  it('MCP y CLI mandan idioma solo si se da', async () => {
    const { api: a, llamadas } = api();
    await ejecutarHerramienta('escribir_guion', { estructura_id: 'E1', tema: 'Vender más' }, a);
    await ejecutarHerramienta('escribir_guion', { estructura_id: 'E1', tema: 'Vender más', idioma: 'en' }, a);
    expect(llamadas.map((l) => l.cuerpo)).toEqual([
      { estructura_id: 'E1', tema: 'Vender más' },
      { estructura_id: 'E1', tema: 'Vender más', idioma: 'en' },
    ]);
    const r = await correr(['guion', '--estructura', 'E1', '--tema', "¿Por qué no venden? L'idea", '--idioma', 'es-ES']);
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas[0]).toMatchObject({ metodo: 'POST', ruta: '/api/guiones', cuerpo: { estructura_id: 'E1', tema: "¿Por qué no venden? L'idea", idioma: 'es-ES' } });
  });
});

describe('buscar_competencia · tope de créditos (FR-012)', () => {
  const competencia = (cuerpo: unknown) => (l: { ruta: string }) =>
    l.ruta === '/api/competencia' ? { cuerpo: { competencia: [{ id: 'CC1', usuario: 'rival' }] } } : { cuerpo };

  it('con confirmar_tope (MCP true / CLI «si») lo manda junto al token; sin él, no', async () => {
    const { api: a, llamadas } = api(competencia({ ok: true }));
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', token_confirmacion: 'tok', confirmar_tope: true }, a);
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', token_confirmacion: 'tok' }, a);
    const buscar = llamadas.filter((l) => l.ruta === '/api/competencia/CC1/buscar');
    expect(buscar.map((l) => l.cuerpo)).toEqual([
      { confirmar: true, token_confirmacion: 'tok', confirmar_tope: true },
      { confirmar: true, token_confirmacion: 'tok' },
    ]);
    const r = await correr(['competencia', 'buscar', 'rival', '--confirmar', 'tok', '--confirmar-tope', 'si'], competencia({ ok: true }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas.at(-1)?.cuerpo).toEqual({ confirmar: true, token_confirmacion: 'tok', confirmar_tope: true });
  });

  it('confirmar_tope sin token no gasta: pide la vista previa', async () => {
    const { api: a, llamadas } = api(competencia({ ok: true }));
    await ejecutarHerramienta('buscar_competencia', { usuario: 'rival', confirmar_tope: true }, a);
    expect(llamadas.at(-1)?.ruta).toBe('/api/competencia/CC1/buscar/vista-previa');
  });

  it('la vista previa que pide confirmación extra enseña el comando con --confirmar-tope si', async () => {
    const vista = { que_pasara: 'Buscar reels de @rival', coste_creditos: 1, avisos: ['Alcanzarías el tope'], token_confirmacion: 'tok-t', caduca_en: 'x', requiere_confirmacion_extra: true };
    const r = await correr(['competencia', 'buscar', 'rival'], competencia(vista));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.salida).toContain('mclips competencia buscar rival --confirmar tok-t --confirmar-tope si');
  });
});

// H17 (2026-12-13): los mismos comandos desde el CLI, y en la ayuda.
describe('mclips · H17: competencia, vídeos y publicaciones', () => {
  it('«mclips competencia», «mclips competencia videos [--cuenta]» y «mclips publicaciones» hacen un GET cada uno', async () => {
    const casos: [string[], string, Record<string, string>][] = [
      [['competencia'], '/api/competencia', {}],
      [['competencia', 'videos'], '/api/videos-competencia', {}],
      [['competencia', 'videos', '--cuenta', 'CC1'], '/api/videos-competencia', { cuenta: 'CC1' }],
      [['publicaciones'], '/api/publicaciones', {}],
    ];
    for (const [argv, ruta, query] of casos) {
      const r = await correr(argv);
      expect(r.codigo, `${argv.join(' ')}: ${r.errores}`).toBe(0);
      expect(r.llamadas.map((l) => [l.metodo, l.ruta, l.query]), argv.join(' ')).toEqual([['GET', ruta, query]]);
    }
  });

  it('«mclips competencia buscar» sigue yendo a buscar_competencia (no a la lista)', async () => {
    const r = await correr(['competencia', 'buscar', 'rival'], (l) =>
      l.ruta === '/api/competencia' ? { cuerpo: { competencia: [{ id: 'CC1', usuario: 'rival' }] } } : { cuerpo: { coste: 1 } },
    );
    expect(r.llamadas.map((l) => `${l.metodo} ${l.ruta}`)).toEqual(['GET /api/competencia', 'POST /api/competencia/CC1/buscar/vista-previa']);
  });

  it('lo que sobra es error de uso (salida 2) y no llama', async () => {
    for (const argv of [['competencia', 'rival'], ['publicaciones', 'P1'], ['competencia', 'videos', '--borrar', 'si']]) {
      const r = await correr(argv);
      expect(r.codigo, argv.join(' ')).toBe(2);
      expect(r.llamadas, argv.join(' ')).toHaveLength(0);
    }
  });

  it('la ayuda los enseña', async () => {
    const r = await correr(['ayuda']);
    // Cada uso en su línea, seguido del relleno y la descripción (así «mclips competencia buscar …» no cuenta como «mclips competencia»).
    for (const uso of [/^ {2}mclips competencia {2,}Lista/m, /^ {2}mclips competencia videos \[--cuenta <id>\] {2,}Lista/m, /^ {2}mclips publicaciones {2,}Lista/m]) {
      expect(r.salida).toMatch(uso);
    }
  });
});

// Competencia 18-dic (diseño §3.4, §8): coste «hasta 3 + 36», la búsqueda por la cola y las cuatro acciones de un reel.
describe('mclips · Competencia 18-dic (T11)', () => {
  const CUENTAS = { competencia: [{ id: 'CI', usuario: 'rival', red: 'instagram' }, { id: 'CT', usuario: 'rival', red: 'tiktok' }] };
  const VISTA = {
    que_pasara: 'Se leerán hasta 3 páginas…',
    coste_creditos: 3,
    fotos_max: 36,
    coste_max: 39,
    coste_estimado: 3,
    avisos: [],
    token_confirmacion: 'tok-b',
    caduca_en: 'x',
    requiere_confirmacion_extra: false,
  };

  it('la vista previa de la búsqueda dice «hasta 3 + 36 créditos; lo normal, 3» y el comando con --red', async () => {
    const r = await correr(['competencia', 'buscar', 'rival', '--red', 'tiktok'], (l) => (l.ruta === '/api/competencia' ? { cuerpo: CUENTAS } : { cuerpo: VISTA }));
    expect(r.codigo, r.errores).toBe(0);
    expect(r.llamadas.at(-1)?.ruta).toBe('/api/competencia/CT/buscar/vista-previa');
    expect(r.salida).toContain('Coste en créditos: hasta 3 + 36; lo normal, 3');
    expect(r.salida).toContain('mclips competencia buscar rival --red tiktok --confirmar tok-b');
    const ig = await correr(['competencia', 'buscar', 'rival'], (l) => (l.ruta === '/api/competencia' ? { cuerpo: CUENTAS } : { cuerpo: { ...VISTA, coste_estimado: 7 } }));
    expect(ig.salida).toContain('Coste en créditos: hasta 3 + 36; la última vez, 7');
    expect(ig.salida).toContain('mclips competencia buscar rival --confirmar tok-b\n');
  });

  it('un sin_conexion del trabajo sale como antes: el mensaje, salida 1 y, con --json, su código', async () => {
    const fallo = (l: { ruta: string }) =>
      l.ruta === '/api/competencia'
        ? { cuerpo: CUENTAS }
        : l.ruta.endsWith('/buscar')
          ? { status: 202, cuerpo: { trabajo_id: 'TB1' } }
          : { cuerpo: { id: 'TB1', estado: 'fallido', resultado: { error: 'Sin conexión: no se pudo llegar a ScrapeCreators.', codigo: 'sin_conexion' } } };
    const r = await correr(['competencia', 'buscar', 'rival', '--confirmar', 'tok'], fallo);
    expect(r.codigo).toBe(1);
    expect(r.errores).toBe('Sin conexión: no se pudo llegar a ScrapeCreators.\n');
    const j = await correr(['competencia', 'buscar', 'rival', '--confirmar', 'tok', '--json'], fallo);
    expect(JSON.parse(j.errores).error).toMatchObject({ codigo: 'sin_conexion' });
  });

  it('gancho, guion, texto y clonar: los comandos y el «Para hacerlo» de su vista previa', async () => {
    const vista = { que_pasara: 'Se pedirá su transcripción (1 crédito).', coste_creditos: 1, llamadas_claude: 2, avisos: [], token_confirmacion: 'tk', caduca_en: 'x', requiere_confirmacion_extra: true };
    const casos: [string[], string, string][] = [
      [['competencia', 'gancho', 'VC1'], '/api/videos-competencia/VC1/contenido/vista-previa', 'mclips competencia gancho VC1 --confirmar tk --confirmar-tope si'],
      [['competencia', 'guion', 'VC1', '--gancho', 'Mi gancho'], '/api/videos-competencia/VC1/contenido/vista-previa', 'mclips competencia guion VC1 --gancho "Mi gancho" --confirmar tk --confirmar-tope si'],
      [['competencia', 'texto', 'VC1'], '/api/videos-competencia/VC1/contenido/vista-previa', 'mclips competencia texto VC1 --confirmar tk --confirmar-tope si'],
      [['competencia', 'clonar', 'VC1'], '/api/videos-competencia/VC1/clonar/vista-previa', 'mclips competencia clonar VC1 --confirmar tk --confirmar-tope si'],
    ];
    for (const [argv, ruta, comando] of casos) {
      const r = await correr(argv, () => ({ cuerpo: vista }));
      expect(r.codigo, `${argv.join(' ')}: ${r.errores}`).toBe(0);
      expect(r.llamadas.map((l) => l.ruta)).toEqual([ruta]);
      expect(r.salida).toContain(comando);
      expect(r.salida).toContain('Llamadas a Claude: 2');
    }
  });

  it('tope_alcanzado en las acciones nuevas dice --confirmar-tope si', async () => {
    for (const argv of [['competencia', 'clonar', 'VC1', '--confirmar', 'tk'], ['competencia', 'guion', 'VC1', '--confirmar', 'tk']]) {
      const r = await correr(argv, () => ({ status: 409, cuerpo: { error: { codigo: 'tope_alcanzado', mensaje: 'Tope.' } } }));
      expect(r.codigo).toBe(1);
      expect(r.errores, argv.join(' ')).toContain('--confirmar-tope si');
    }
  });
});
