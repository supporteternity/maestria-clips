// Contrato CLI ↔ app para las filas de mcp-y-cli.md añadidas o cambiadas la noche del 2026-12-11/12:
// `palabra` en editar_clip, `confirmar_tope` en buscar_competencia, `reintentar_id` en vista_previa_publicacion e `idioma`
// en escribir_guion. El `mclips` de verdad contra la app compilada (next start) con MCLIPS_SIMULAR=1 y MCLIPS_SEMILLA=1:
// ScrapeCreators, Zernio y Claude simulados, sin red ni gasto. Igual que contrato-app.test.ts, todo queda PENDIENTE (skip)
// si falta app/.next/BUILD_ID o alguna ruta. Nada lanza un motor pesado: cada caso se para en una comprobación de la app.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { arrancarApp, DESPLAZAMIENTO_CONTRATO, motivoSinApp, rutasQueFaltan, type AppArrancada } from './arnes-app.ts';

const sinApp = motivoSinApp();

function conRutas(rutas: string[], nombre: string, fn: () => Promise<void> | void, timeout = 30_000) {
  const faltan = rutasQueFaltan(...rutas);
  const motivo = sinApp ?? (faltan.length ? `faltan en la app: ${faltan.map((r) => `/api/${r}`).join(', ')}` : null);
  if (motivo) it.skip(`${nombre} [PENDIENTE: ${motivo}]`, fn);
  else it(nombre, fn, timeout);
}

const BASE = ['claves-cli'];
const necesitaArranque = !sinApp && !rutasQueFaltan(...BASE).length;

let app: AppArrancada;

/** Ids fijos que siembra la app con MCLIPS_SEMILLA=1 (app/src/lib/simulacion.ts). */
const SEMILLA = { clip: 'CLIP_SIMULADO', version: 'VERSION_SIMULADA', cuenta: 'CUENTA_SIMULADA' };

describe('Contrato CLI ↔ app: filas nuevas de la noche 11→12 dic (simulado)', () => {
  beforeAll(async () => {
    if (necesitaArranque) app = await arrancarApp(DESPLAZAMIENTO_CONTRATO['contrato-app-noche']);
  }, 120_000);
  afterAll(() => app?.parar());

  conRutas([...BASE, 'estilos', 'clips/[id]/editar'], 'editar_clip: --palabra llega a la app (regla 48)', async () => {
    // El estilo de serie (validado, con el relleno «PALABRA») lo crea la app al listar los estilos.
    const l = app.mclips(['estilos', '--json']);
    expect(l.codigo, l.errores).toBe(0);
    const deSerie = (JSON.parse(l.salida).estilos as { id: string; nombre: string; estado: string }[]).find((e) => e.nombre === 'Maestria (de serie)');
    expect(deSerie, 'la app no creó el estilo de serie').toBeTruthy();
    expect(deSerie!.estado).toBe('validado');

    // Sin palabra: 400 con campo palabra, y el CLI dice dónde se corrige.
    const sin = app.mclips(['editar', SEMILLA.clip, '--estilo', deSerie!.id]);
    expect(sin.codigo).toBe(1);
    expect(sin.errores).toMatch(/Escribe la palabra que la gente comentará/);
    expect(sin.errores).toMatch(/--palabra/);

    // Palabra demasiado larga: la valida la app (no el CLI).
    const larga = app.mclips(['editar', SEMILLA.clip, '--estilo', deSerie!.id, '--palabra', 'x'.repeat(31)]);
    expect(larga.codigo).toBe(1);
    expect(larga.errores).toMatch(/como mucho 30 caracteres/);

    // Con una palabra válida pasa esa comprobación y se para en la siguiente (el bruto de la semilla no está transcrito): no encola nada.
    const con = app.mclips(['editar', SEMILLA.clip, '--estilo', deSerie!.id, '--palabra', 'GUIA']);
    expect(con.codigo).toBe(1);
    expect(con.errores).toMatch(/todavía no está transcrito/);
  });

  conRutas(
    [...BASE, 'marca', 'competencia', 'competencia/[id]/buscar', 'competencia/[id]/buscar/vista-previa'],
    'buscar_competencia: con el tope alcanzado, el token solo no basta y --confirmar-tope si lo deja seguir (FR-012)',
    async () => {
      expect((await app.pedir('PUT', '/api/marca', { tope_creditos_mes: 1 }, { cookie: app.cookie })).status).toBe(200);
      expect((await app.pedir('POST', '/api/competencia', { red: 'instagram', usuario: 'rival_tope' }, { cookie: app.cookie })).status).toBe(201);

      const v = app.mclips(['competencia', 'buscar', '@rival_tope', '--json']);
      expect(v.codigo, v.errores).toBe(0);
      const previa = JSON.parse(v.salida) as { token_confirmacion: string; requiere_confirmacion_extra: boolean };
      expect(previa.requiere_confirmacion_extra).toBe(true);

      const sinTope = app.mclips(['competencia', 'buscar', 'rival_tope', '--confirmar', previa.token_confirmacion]);
      expect(sinTope.codigo).toBe(1);
      expect(sinTope.errores).toMatch(/tope mensual de créditos/);

      // El 409 no gasta el token: con --confirmar-tope si y el mismo token, busca (ScrapeCreators simulado).
      const conTope = app.mclips(['competencia', 'buscar', 'rival_tope', '--confirmar', previa.token_confirmacion, '--confirmar-tope', 'si', '--json']);
      expect(conTope.codigo, conTope.errores).toBe(0);
      // Desde el 2026-12-18 la búsqueda va por la cola: mclips sigue el trabajo y da lo gastado de verdad (páginas + fotos).
      const hecho = JSON.parse(conTope.salida) as { trabajo_id: string; creditos: number; fotos_pagadas: number };
      expect(hecho.trabajo_id).toBeTruthy();
      expect(hecho.creditos).toBeGreaterThanOrEqual(1);
      expect(typeof hecho.fotos_pagadas).toBe('number');
    },
  );

  conRutas(
    [...BASE, 'publicaciones', 'publicaciones/vista-previa'],
    'vista_previa_publicacion: --reintentar va como reintentar_id, sin pedir --version ni --cuenta (FR-028b)',
    async () => {
      // Una que no existe: el 404 es el de la app.
      const nada = app.mclips(['publicar', '--vista-previa', '--reintentar', 'PUBLICACION_QUE_NO_EXISTE']);
      expect(nada.codigo).toBe(1);
      expect(nada.errores).toMatch(/No existe esa publicación/);

      // Una publicada (Zernio simulado) no se puede reintentar: 409 no_reintentable.
      const v = app.mclips(['publicar', '--vista-previa', '--version', SEMILLA.version, '--cuenta', SEMILLA.cuenta, '--json']);
      expect(v.codigo, v.errores).toBe(0);
      const p = app.mclips(['publicar', '--confirmar', JSON.parse(v.salida).token_confirmacion, '--json']);
      expect(p.codigo, p.errores).toBe(0);
      const publicacion = JSON.parse(p.salida).publicacion as { id: string; estado: string };
      expect(publicacion.estado).toBe('publicada');
      const otra = app.mclips(['publicar', '--vista-previa', '--reintentar', publicacion.id]);
      expect(otra.codigo).toBe(1);
      expect(otra.errores).toMatch(/Solo se pueden reintentar las publicaciones fallidas/);
    },
  );

  conRutas([...BASE, 'guiones'], 'escribir_guion: --idioma llega a la app y la app lo valida (regla 12)', () => {
    // La app valida el idioma antes de buscar la estructura: así se ve que el campo llega sin necesitar una estructura.
    const malo = app.mclips(['guion', '--estructura', 'ESTRUCTURA_QUE_NO_EXISTE', '--tema', 'Ventas', '--idioma', 'klingon']);
    expect(malo.codigo).toBe(1);
    expect(malo.errores).toMatch(/Idioma no válido/);
    expect(malo.errores).toMatch(/--idioma/);

    const bueno = app.mclips(['guion', '--estructura', 'ESTRUCTURA_QUE_NO_EXISTE', '--tema', 'Ventas', '--idioma', 'latino']);
    expect(bueno.codigo).toBe(1);
    expect(bueno.errores).toMatch(/No existe esa estructura/);
  });

  // ---------- FR-025 (huecos P7/P20 de la matriz de A1): el CLI y la ruta directa dan lo mismo ----------
  // Un bruto transcrito propio (no se toca la semilla: el caso de editar de arriba cuenta con que su bruto no lo está),
  // con un clip y una versión, sembrados en la base temporal de la app.
  // H45: un clip con una edición en curso no se edita otra vez; por eso la ruta edita otro clip del mismo bruto (`clip_b`)
  // y el caso H45 usa el suyo (`clip_h45`), libre de las ediciones reales de los demás casos.
  const A7 = { bruto: 'BRUTO_A7_FR025', clip: 'CLIP_A7_FR025', clip_b: 'CLIP_A7_FR025_B', clip_h45: 'CLIP_A7_H45', version: 'VERSION_A7_FR025' };

  function sembrarTranscrito() {
    const rel = 'simulacion/a7-transcripcion.json';
    mkdirSync(path.join(app.datos, 'simulacion'), { recursive: true });
    const palabras = 'Hoy te cuento cómo vender más con reels cortos y una oferta clara'.split(' ').map((texto, i) => ({ texto, inicio: i, fin: i + 0.9 }));
    writeFileSync(path.join(app.datos, rel), JSON.stringify({ palabras }));
    const db = new DatabaseSync(path.join(app.datos, 'maestria.db'));
    db.exec('PRAGMA busy_timeout = 5000');
    const { marca_id, persona_id, ruta } = db.prepare("SELECT marca_id, persona_id, ruta FROM clip WHERE id = 'CLIP_SIMULADO'").get() as Record<string, string>;
    const ahora = new Date().toISOString();
    db.prepare("INSERT OR IGNORE INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?,?,?,'archivo',?,?,?,?)").run(A7.bruto, marca_id, persona_id, ruta, rel, ahora, ahora);
    for (const clip of [A7.clip, A7.clip_b, A7.clip_h45]) {
      db.prepare('INSERT OR IGNORE INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?,?,?,?,0,30,?,?,?)').run(clip, marca_id, persona_id, A7.bruto, ruta, ahora, ahora);
    }
    db.prepare("INSERT OR IGNORE INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en) VALUES (?,?,?,?,'vertical_completo',?,1,?,?)").run(A7.version, marca_id, persona_id, A7.clip, ruta, ahora, ahora);
    db.close();
  }

  /** entrada_json del trabajo tal cual lo guardó la app (el efecto en la base). */
  function entradaDe(trabajo_id: string): any {
    const db = new DatabaseSync(path.join(app.datos, 'maestria.db'));
    db.exec('PRAGMA busy_timeout = 5000');
    const f = db.prepare('SELECT entrada_json FROM trabajo WHERE id = ?').get(trabajo_id) as { entrada_json: string };
    db.close();
    return JSON.parse(f.entrada_json);
  }

  const directo = async (metodo: string, ruta: string, cuerpo?: unknown) => app.pedir(metodo, ruta, cuerpo, { cookie: app.cookie });
  const cliJson = (args: string[]) => {
    const r = app.mclips([...args, '--json']);
    expect(r.codigo, `${args.join(' ')}: ${r.errores}`).toBe(0);
    return JSON.parse(r.salida);
  };
  /** Lo que no depende del momento: el trabajo puede avanzar entre una lectura y otra. */
  const fijo = (t: any) => ({ id: t.id, tipo: t.tipo, dominio: t.dominio, creado_en: t.creado_en });

  conRutas(
    [...BASE, 'estilos', 'clips/[id]/editar', 'trabajos/[id]'],
    'FR-025 editar con el estilo de serie y --palabra: mismo trabajo (tipo, dominio) y la palabra en el spec de la edición, por CLI y por la ruta',
    async () => {
      sembrarTranscrito();
      const deSerie = (cliJson(['estilos']).estilos as { id: string; nombre: string }[]).find((e) => e.nombre === 'Maestria (de serie)')!;
      const porCli = cliJson(['editar', A7.clip, '--estilo', deSerie.id, '--palabra', 'GUÍA']);
      const porRuta = await directo('POST', `/api/clips/${A7.clip_b}/editar`, { estilo_id: deSerie.id, palabra: 'GUÍA' });
      expect(porRuta.status).toBe(202);
      expect(Object.keys(porCli)).toEqual(Object.keys(porRuta.datos));

      for (const [id, clip] of [[porCli.trabajo_id, A7.clip], [porRuta.datos.trabajo_id, A7.clip_b]]) {
        // trabajo por id: el CLI ve lo mismo que la ruta, con el dominio nuevo.
        const t = cliJson(['trabajo', id]);
        const r = await directo('GET', `/api/trabajos/${id}`);
        expect(fijo(t)).toEqual(fijo(r.datos));
        expect(t.tipo).toBe('reelkit');
        expect(t.dominio).toEqual({ clip_id: clip, estilo_id: deSerie.id });
        const spec = JSON.parse(readFileSync(entradaDe(id).entradas.spec, 'utf8'));
        expect(spec.cta.keyword).toBe('GUÍA');
      }
    },
    60_000,
  );

  conRutas(
    [...BASE, 'estilos', 'clips/[id]/editar'],
    'H45: con una edición en curso del clip, el CLI y la ruta dan el mismo 409 edicion_en_curso con su trabajo_id, sin encolar otra',
    async () => {
      sembrarTranscrito();
      const deSerie = (cliJson(['estilos']).estilos as { id: string; nombre: string }[]).find((e) => e.nombre === 'Maestria (de serie)')!;
      // Una edición en curso del clip, metida en la base (en_curso: la cola de la app no la despacha).
      const db = new DatabaseSync(path.join(app.datos, 'maestria.db'));
      db.exec('PRAGMA busy_timeout = 5000');
      const { marca_id, persona_id } = db.prepare('SELECT marca_id, persona_id FROM clip WHERE id = ?').get(A7.clip_h45) as Record<string, string>;
      const ahora = new Date().toISOString();
      const enCurso = 'TRABAJO_H45_EN_CURSO';
      db.prepare("INSERT OR IGNORE INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?,?,?,'reelkit',1,'en_curso',?,?,?)").run(
        enCurso, marca_id, persona_id, JSON.stringify({ entradas: {}, opciones: {}, dominio: { clip_id: A7.clip_h45, estilo_id: deSerie.id } }), ahora, ahora,
      );
      const contar = () => (db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'reelkit'").get() as { n: number }).n;
      const antes = contar();
      try {
        const porRuta = await directo('POST', `/api/clips/${A7.clip_h45}/editar`, { estilo_id: deSerie.id, palabra: 'GUÍA' });
        expect(porRuta.status).toBe(409);
        expect(porRuta.datos.error).toMatchObject({ codigo: 'edicion_en_curso', trabajo_id: enCurso });
        const porCli = app.mclips(['editar', A7.clip_h45, '--estilo', deSerie.id, '--palabra', 'GUÍA', '--json']);
        expect(porCli.codigo).toBe(1);
        expect(JSON.parse(porCli.errores).error).toEqual({ codigo: 'edicion_en_curso', mensaje: porRuta.datos.error.mensaje, trabajo_id: enCurso });
        const texto = app.mclips(['editar', A7.clip_h45, '--estilo', deSerie.id, '--palabra', 'GUÍA']);
        expect(texto.errores).toContain(`mclips trabajo ${enCurso}`);
        expect(contar()).toBe(antes);
      } finally {
        db.prepare("UPDATE trabajo SET estado = 'fallido' WHERE id = ?").run(enCurso);
        db.close();
      }
    },
  );

  conRutas(
    [...BASE, 'clips/[id]/versiones', 'trabajos/[id]'],
    'FR-025 versiones con --titulo: la misma entrada (titulo_texto) y el mismo dominio que la ruta',
    async () => {
      sembrarTranscrito();
      const porCli = cliJson(['versiones', A7.clip, '--titulo', "Cómo vender más: L'idea"]);
      // D3-5: una tanda por clip (409 versiones_en_curso); se da por acabada la de la CLI para que la ruta pueda encolar.
      const db = new DatabaseSync(path.join(app.datos, 'maestria.db'));
      db.exec('PRAGMA busy_timeout = 5000');
      db.prepare("UPDATE trabajo SET estado = 'fallido' WHERE id = ?").run(porCli.trabajo_id);
      db.close();
      const porRuta = await directo('POST', `/api/clips/${A7.clip}/versiones`, { titulo: 'Cómo vender más: otra' });
      expect(porRuta.status).toBe(202);
      const [eCli, eRuta] = [entradaDe(porCli.trabajo_id), entradaDe(porRuta.datos.trabajo_id)];
      expect(eCli.opciones).toEqual({ titulo_texto: "Cómo vender más: L'idea" });
      expect(eRuta.opciones).toEqual({ titulo_texto: 'Cómo vender más: otra' });
      expect(eCli.dominio).toEqual(eRuta.dominio);
      const t = cliJson(['trabajo', porCli.trabajo_id]);
      expect(fijo(t)).toEqual(fijo((await directo('GET', `/api/trabajos/${porCli.trabajo_id}`)).datos));
      expect(t).toMatchObject({ tipo: 'versiones', dominio: { clip_id: A7.clip } });
    },
    60_000,
  );

  conRutas(
    [...BASE, 'clips/[id]/descripciones', 'clips/[id]/versiones'],
    'FR-025 descripciones: la respuesta del CLI tiene la forma de la ruta y lo guardado se lee igual por los dos',
    async () => {
      sembrarTranscrito();
      const porCli = cliJson(['descripciones', A7.clip, '--tema', 'Vender más', '--idioma', 'latino']);
      const leidoCli = cliJson(['versiones', 'listar', A7.clip]);
      const porRuta = await directo('POST', `/api/clips/${A7.clip}/descripciones`, { tema: 'Vender más', idioma: 'latino' });
      expect(porRuta.status, JSON.stringify(porRuta.datos)).toBe(200);
      expect(Object.keys(porCli).sort()).toEqual(Object.keys(porRuta.datos).sort());
      expect(porCli.hashtags).toHaveLength(5);
      expect(porCli.versiones.map((v: any) => [v.id, v.formato])).toEqual(porRuta.datos.versiones.map((v: any) => [v.id, v.formato]));
      // Lo que guardó el CLI es lo que la ruta GET devuelve (y lo mismo tras la ruta directa).
      const v = leidoCli.versiones.find((x: any) => x.id === A7.version);
      expect(v.descripcion).toBe(porCli.versiones.find((x: any) => x.id === A7.version).descripcion);
      expect(cliJson(['versiones', 'listar', A7.clip])).toEqual((await directo('GET', `/api/clips/${A7.clip}/versiones`)).datos);
    },
    60_000,
  );

  conRutas([...BASE, 'clips'], 'FR-025 listar clips con --estado: lo mismo que GET /api/clips?estado= (y todos sin filtro)', async () => {
    sembrarTranscrito();
    for (const estado of ['sin_versiones', 'con_versiones', 'publicado']) {
      const cli = cliJson(['clips', '--estado', estado]);
      const ruta = await directo('GET', `/api/clips?estado=${estado}`);
      expect(cli, estado).toEqual(ruta.datos);
      for (const c of cli.clips) expect(c.estado).toBe(estado);
    }
    expect(cliJson(['clips', '--estado', 'con_versiones']).clips.map((c: any) => c.id)).toContain(A7.clip);
    expect(cliJson(['clips'])).toEqual((await directo('GET', '/api/clips')).datos);
    expect(cliJson(['clips', A7.bruto])).toEqual((await directo('GET', `/api/brutos/${A7.bruto}/clips`)).datos);
    const malo = app.mclips(['clips', '--estado', 'todos']);
    expect(malo.codigo).toBe(2);
  });
});
