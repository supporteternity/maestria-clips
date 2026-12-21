// mclips: lee la línea de comandos, la convierte en una herramienta de herramientas.ts y la ejecuta contra la API local.
import path from 'node:path';
import { crearApi, ErrorMclips, lineasMotivos, urlPorDefecto, type DetallesError } from './api.ts';
import { HERRAMIENTAS, ejecutarHerramienta, type Herramienta } from './herramientas.ts';
import { ejecutarCentral, leerLogin, login, logout } from './central.ts';

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface EntornoCli {
  env: Record<string, string | undefined>;
  fetch?: Fetch;
  salida: (t: string) => void;
  error: (t: string) => void;
  leerClave?: (pregunta: string) => Promise<string | null>;
}

/** Palabras de comando de un uso: «mclips errores arreglar <id> --por claude» → [errores, arreglar]. */
function palabras(uso: string): string[] {
  const out: string[] = [];
  for (const t of uso.split(/\s+/).slice(1)) {
    if (/^(<|--|…|"|\[)/.test(t)) break;
    out.push(t);
  }
  return out;
}

export function ayuda(): string {
  const ancho = Math.max(...HERRAMIENTAS.map((h) => h.uso.length));
  return [
    'mclips · Maestria Clips desde la terminal (habla con la app abierta en este equipo)',
    '',
    ...HERRAMIENTAS.map((h) => `  ${h.uso.padEnd(ancho)}  ${h.descripcion.split('. ')[0].replace(/\.$/, '')}`),
    '',
    'Opciones: --json (salida para máquinas) · --url <http://127.0.0.1:4317> (o MCLIPS_URL / MCLIPS_PUERTO)',
    'La clave va en la variable MCLIPS_CLAVE (créala en la app: Sistema → Claves de mclips y del MCP).',
    'Publicar va siempre en dos pasos: «mclips publicar --vista-previa --version <id> --cuenta <id>» y luego «mclips publicar --confirmar <token>».',
    'Limpiar lo publicado, igual: «mclips limpiar --vista-previa» y luego «mclips limpiar --confirmar <token>».',
    'Los restos (ediciones huérfanas, trabajos fallidos), igual: «mclips restos --vista-previa» y luego «mclips restos --confirmar <token>».',
    'Lo que gasta (competencia, estilos desde enlace, carruseles) enseña antes una vista previa con el gasto y se confirma con --confirmar <token>.',
    '',
  ].join('\n');
}

const DOS_PASOS: Record<string, { vista: string; confirmar: string; aviso: string }> = {
  publicar: {
    vista: 'vista_previa_publicacion',
    confirmar: 'publicar',
    aviso: 'Publicar va en dos pasos: primero «mclips publicar --vista-previa …» y luego «mclips publicar --confirmar <token>».',
  },
  limpiar: {
    vista: 'vista_previa_limpieza',
    confirmar: 'limpiar_publicado',
    aviso: 'Limpiar va en dos pasos: primero «mclips limpiar --vista-previa» y luego «mclips limpiar --confirmar <token>».',
  },
  restos: {
    vista: 'vista_previa_restos',
    confirmar: 'limpiar_restos',
    aviso: 'Limpiar restos va en dos pasos: primero «mclips restos --vista-previa» y luego «mclips restos --confirmar <token>».',
  },
};

function elegir(resto: string[]): { h: Herramienta; usadas: number } | null {
  // publicar, limpiar y restos: el mismo comando con dos herramientas; decide la bandera.
  const dosPasos = DOS_PASOS[resto[0]];
  if (dosPasos) {
    const confirmar = resto.includes('--confirmar');
    const vista = resto.includes('--vista-previa');
    if (confirmar && vista) throw new ErrorMclips('uso', 'Usa --vista-previa o --confirmar, no los dos a la vez.');
    if (!confirmar && !vista) throw new ErrorMclips('uso', dosPasos.aviso);
    return { h: HERRAMIENTAS.find((x) => x.nombre === (confirmar ? dosPasos.confirmar : dosPasos.vista))!, usadas: 1 };
  }
  let mejor: { h: Herramienta; usadas: number } | null = null;
  for (const h of HERRAMIENTAS) {
    const p = palabras(h.uso);
    if (p.every((w, i) => resto[i] === w) && (!mejor || p.length > mejor.usadas)) mejor = { h, usadas: p.length };
  }
  return mejor;
}

function leerArgumentos(h: Herramienta, tokens: string[]): Record<string, string> {
  const args: Record<string, string> = {};
  const posicionales = [...(h.cli.posicionales ?? [])];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--vista-previa') continue;
    if (t.startsWith('--')) {
      const destino = h.cli.opciones?.[t];
      if (!destino) throw new ErrorMclips('uso', `Opción desconocida para «${h.uso}»: ${t}`);
      const v = tokens[i + 1];
      if (v === undefined || v.startsWith('--')) throw new ErrorMclips('uso', `Falta el valor de ${t}.`);
      args[destino] = v;
      i++;
    } else {
      const destino = posicionales.shift();
      if (!destino) throw new ErrorMclips('uso', `Sobra «${t}» en «${h.uso}».`);
      args[destino] = t;
    }
  }
  for (const r of h.esquema.required ?? []) if (!args[r]?.trim()) throw new ErrorMclips('falta_dato', `Falta «${r}». Uso: ${h.uso}`);
  return args;
}

function formatear(v: unknown, sangria = ''): string {
  if (v === null || v === undefined) return 'no disponible';
  if (typeof v !== 'object') return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return '(nada)';
    return v
      .map((x) => (x && typeof x === 'object' ? `\n${sangria}- ${formatear(x, sangria + '  ').trimStart()}` : `\n${sangria}- ${formatear(x)}`))
      .join('');
  }
  return Object.entries(v as Record<string, unknown>)
    .map(([k, x]) => {
      const f = formatear(x, sangria + '  ');
      return `\n${sangria}${k}:${f.startsWith('\n') ? f : ` ${f}`}`;
    })
    .join('');
}

/** Un valor para pegar en la shell tal cual: entre comillas simples (una URL con «?igsh=» falla sin ellas en zsh). */
const comillas = (v: string): string => `'${String(v).replaceAll("'", `'\\''`)}'`;

function comandoConfirmar(h: Herramienta, args: Record<string, string>, tokenConf: string, extra: boolean): string {
  const tope = extra ? ' --confirmar-tope si' : '';
  switch (h.nombre) {
    case 'buscar_competencia':
      return `mclips competencia buscar ${args.usuario}${args.red ? ` --red ${args.red}` : ''} --confirmar ${tokenConf}${tope}`;
    case 'texto_desde_competencia':
      return `mclips competencia texto ${args.video_competencia_id} --confirmar ${tokenConf}${tope}`;
    case 'gancho_desde_competencia':
      return `mclips competencia gancho ${args.video_competencia_id} --confirmar ${tokenConf}${tope}`;
    case 'guion_desde_competencia':
      return `mclips competencia guion ${args.video_competencia_id}${args.gancho ? ` --gancho ${JSON.stringify(args.gancho)}` : ''} --confirmar ${tokenConf}${tope}`;
    case 'clonar_edicion_competencia':
      return `mclips competencia clonar ${args.video_competencia_id} --confirmar ${tokenConf}${tope}`;
    case 'crear_estilo_desde_enlace':
      return `mclips estilos desde-enlace ${comillas(args.url)} --nombre ${JSON.stringify(args.nombre ?? '')} --confirmar ${tokenConf}${tope}`;
    case 'vista_previa_limpieza':
      return `mclips limpiar --confirmar ${tokenConf}`;
    case 'vista_previa_restos':
      return `mclips restos --confirmar ${tokenConf}`;
    case 'crear_carrusel':
      return `mclips carrusel --enlace ${comillas(args.enlace)} --confirmar ${tokenConf}${tope}`;
    case 'generar_carrusel':
      return `mclips carrusel generar ${args.carrusel_id} --confirmar ${tokenConf}`;
    case 'corregir_slide':
      return `mclips carrusel corregir ${args.carrusel_id} ${args.n} --confirmar ${tokenConf}`;
    case 'describir_carrusel':
      return `mclips carrusel descripcion ${args.carrusel_id} --confirmar ${tokenConf}`;
    case 'sacar_jugo':
      return `mclips jugo ${args.clip_id} --confirmar ${tokenConf}`;
    case 'rehacer_ficha_carrusel':
      return `mclips carrusel rehacer-ficha ${args.carrusel_id} --confirmar ${tokenConf}`;
    case 'cerrar_carrusel':
      return `mclips carrusel cerrar ${args.carrusel_id} --confirmar ${tokenConf}`;
    default:
      return `mclips publicar --confirmar ${tokenConf}`;
  }
}

/** Regla 56: el gasto de una vista previa de carruseles («1 crédito de ScrapeCreators, 6 imágenes de Codex»). */
interface Gasto {
  creditos_scrapecreators?: number;
  imagenes_codex?: number;
  llamadas_claude?: number;
  cupo?: { gastadas_24h?: number; tope?: number };
}
function lineasGasto(g: Gasto): string[] {
  const cuenta = (n: number | undefined, uno: string, varios: string) => (typeof n === 'number' && n > 0 ? [`${n} ${n === 1 ? uno : varios}`] : []);
  const partes = [
    ...cuenta(g.creditos_scrapecreators, 'crédito de ScrapeCreators', 'créditos de ScrapeCreators'),
    ...cuenta(g.imagenes_codex, 'imagen de Codex', 'imágenes de Codex'),
    ...cuenta(g.llamadas_claude, 'llamada a Claude', 'llamadas a Claude'),
  ];
  // J4: el máximo con reintentos (hasta 2N) ya lo dice «Qué pasará» del jugo; aquí no se repite.
  const lineas = [`Gasto: ${partes.length ? partes.join(', ') : 'nada'}`];
  if (g.cupo && typeof g.cupo.gastadas_24h === 'number' && typeof g.cupo.tope === 'number') {
    lineas.push(`Cupo de Codex: ${g.cupo.gastadas_24h} de ${g.cupo.tope} imágenes en las últimas 24 h`);
  }
  return lineas;
}

/** Coste de una vista previa; la búsqueda de competencia (diseño 2026-12-18 §3.4) dice «hasta 3 + 36» y lo normal o lo de la última vez. */
function lineaCoste(v: { coste_creditos?: number | null; fotos_max?: number; coste_estimado?: number }): string {
  if (typeof v.fotos_max !== 'number') return `Coste en créditos: ${v.coste_creditos ?? 'ninguno'}`;
  const estimado = v.coste_estimado ?? v.coste_creditos;
  return `Coste en créditos: hasta ${v.coste_creditos} + ${v.fotos_max}; ${estimado === v.coste_creditos ? 'lo normal' : 'la última vez'}, ${estimado}`;
}

const megas = (b: number) => `${(b / 1024 ** 2).toFixed(1)} MB`;

function mostrar(h: Herramienta, args: Record<string, string>, r: unknown): string {
  const v = r as {
    que_pasara?: string;
    token_confirmacion?: string;
    coste_creditos?: number | null;
    avisos?: string[];
    /** Jugo: un solo aviso (p. ej. la transcripción recortada). */
    aviso?: string | null;
    caduca_en?: string;
    archivos?: { ruta?: string; bytes?: number }[];
    total_bytes?: number;
    requiere_confirmacion_extra?: boolean;
    gasto?: Gasto;
    fotos_max?: number;
    coste_estimado?: number;
    llamadas_claude?: number;
  } | null;
  if (v && typeof v === 'object' && typeof v.token_confirmacion === 'string' && typeof v.que_pasara === 'string') {
    return [
      'VISTA PREVIA (no se ha hecho nada todavía)',
      `Qué pasará: ${v.que_pasara}`,
      ...(v.gasto && typeof v.gasto === 'object' ? lineasGasto(v.gasto) : [lineaCoste(v)]),
      ...(typeof v.llamadas_claude === 'number' && v.llamadas_claude > 0 ? [`Llamadas a Claude: ${v.llamadas_claude}`] : []),
      ...(v.avisos?.length ? ['Avisos:', ...v.avisos.map((a) => `  - ${a}`)] : []),
      ...(typeof v.aviso === 'string' && v.aviso ? [`Aviso: ${v.aviso}`] : []),
      ...(Array.isArray(v.archivos)
        ? [`Archivos que se borrarían: ${v.archivos.length} (${megas(v.total_bytes ?? 0)})`, ...v.archivos.map((x) => `  - ${x.ruta ?? '?'} (${megas(x.bytes ?? 0)})`)]
        : []),
      `Caduca: ${v.caduca_en ?? 'en 10 minutos'}`,
      `Para hacerlo: ${comandoConfirmar(h, args, v.token_confirmacion, v.requiere_confirmacion_extra === true)}`,
      '',
    ].join('\n');
  }
  return `${formatear(r).replace(/^\n/, '')}\n`;
}

/** Errores de uso (los comprueba mclips antes de llamar a la app): salen con 2, como un comando desconocido. */
const ERRORES_DE_USO = new Set(['uso', 'falta_dato', 'dato_malo']);

/** Los 409 que piden una confirmación más: cómo se da en mclips (la app nombra el campo del cuerpo). */
const CONFIRMACION_EXTRA: Record<string, { herramientas: string[]; opcion: string }> = {
  archivo_grande: { herramientas: ['subir_bruto'], opcion: '--aceptar-grande si' },
  tope_alcanzado: {
    herramientas: ['buscar_competencia', 'crear_estilo_desde_enlace', 'crear_carrusel', 'texto_desde_competencia', 'gancho_desde_competencia', 'guion_desde_competencia', 'clonar_edicion_competencia'],
    opcion: '--confirmar-tope si',
  },
};

/**
 * P3-7: los <huecos> de los argumentos posicionales tal como los enseña la ayuda (`uso`), en orden; no cuenta los que
 * van tras una opción (`--estilo <id>`). Así la pista dice «Revisa <bruto>.» aunque el argumento del MCP se llame `video`.
 */
export function huecosDelUso(uso: string): string[] {
  const fichas = uso.split(/\s+/);
  const esOpcion = (f: string | undefined) => (f ?? '').replace(/^[[|]+/, '').startsWith('--');
  return fichas.flatMap((f, i) => {
    const m = /<([^>]+)>/.exec(f);
    return m && !esOpcion(f) && !esOpcion(fichas[i - 1]) ? [m[1]] : [];
  });
}

/** Regla 54: qué hacer con los errores del chat y de los cambios de una edición. */
function pistaEdicion(err: ErrorMclips): string {
  if (err.codigo === 'tope_chat') {
    const tope = err.tope !== undefined ? ` (${err.tope} mensajes al día)` : '';
    const cuando = err.reinicia_en ? ` Se reinicia el ${err.reinicia_en}.` : '';
    return `\nTope diario del chat alcanzado${tope}.${cuando} Mientras, «mclips cambiar-edicion <edicion> --cambios '<json>'» no usa Claude.`;
  }
  if (err.codigo === 'chat_en_curso') return '\nEn mclips: espera a que Claude acabe la petición anterior de esta marca y repite.';
  if (err.codigo === 'sin_segmentos') return '\nEn mclips: parte de otra edición hecha; míralas con «mclips ediciones <clip>».';
  if (err.codigo === 'cambio_invalido') return lineasMotivos(err);
  return '';
}

/** Regla 56: qué hacer con los 409 de los carruseles. */
function pistaCarrusel(err: ErrorMclips): string {
  if (err.codigo === 'carrusel_ocupado' && err.trabajo_id) return `\nEn mclips: mira cómo va con «mclips trabajo ${err.trabajo_id}» y repite cuando acabe.`;
  if (err.codigo === 'marca_incompleta') {
    const falta = err.falta?.length ? `\nFalta: ${err.falta.join(', ')}.` : '';
    return `${falta}\nEn mclips: «mclips carrusel marca --handle "@…" --angulo "…"»; las fotos del personaje se suben en la app (Carruseles → Kit de marca).`;
  }
  if (err.codigo === 'ficha_con_fallos') {
    const avisos = (err.avisos_ficha ?? []).map((a) => `\n  - ${a}`).join('');
    return `${avisos}\nEn mclips: corrige la ficha con «mclips carrusel ficha <carrusel> --ficha <archivo.json>» (la de ahora sale en «mclips carrusel ver <carrusel> --json»).`;
  }
  return '';
}

/** Regla 41: si la app dice qué campo falla, dónde se corrige en mclips. */
function pistaCampo(h: Herramienta | undefined, err: ErrorMclips, args: Record<string, string>): string {
  // H45: el clip ya se está editando; la app da el trabajo de esa edición.
  if (err.codigo === 'edicion_en_curso' && err.trabajo_id) return `\nEn mclips: mira cómo va con «mclips trabajo ${err.trabajo_id}» y vuelve a editar cuando acabe.`;
  const edicion = pistaEdicion(err) || pistaCarrusel(err);
  if (edicion) return edicion;
  const extra = CONFIRMACION_EXTRA[err.codigo];
  if (extra && h && extra.herramientas.includes(h.nombre)) return `\nEn mclips: repite el mismo comando con ${extra.opcion} si la persona está de acuerdo.`;
  const campo = err.campo;
  if (!h || !campo) return '';
  if (h.nombre === 'anadir_estilo' && campo === 'capturas' && args.carpeta) return `\nPon las capturas en ${path.join(args.carpeta, 'capturas')} y repite.`;
  const opcion = Object.entries(h.cli.opciones ?? {}).find(([, destino]) => destino === campo)?.[0];
  if (opcion) return `\nEn mclips, eso va en ${opcion}.`;
  const i = h.cli.posicionales?.indexOf(campo) ?? -1;
  return i >= 0 ? `\nRevisa <${huecosDelUso(h.uso)[i] ?? campo}>.` : '';
}

export async function ejecutarCli(argv: string[], e: EntornoCli): Promise<number> {
  // v2 (F6): login con clave mc_live_ contra el central. Con login guardado, los comandos van al MCP remoto;
  // sin él (o tras «mclips logout»), todo sigue como en la v1 contra la app de este equipo.
  if (argv[0] === 'login') return login(argv.slice(1), e);
  if (argv[0] === 'logout') return logout(e);
  const loginCentral = leerLogin(e.env);
  if (loginCentral) return ejecutarCentral(argv, loginCentral, e);

  // Opciones generales
  const resto: string[] = [];
  let json = false;
  let clave = e.env.MCLIPS_CLAVE;
  let url = urlPorDefecto(e.env);
  let claveEnArgumentos = false;
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === '--json') json = true;
    else if (t === '--clave') {
      clave = argv[++i];
      claveEnArgumentos = true;
    } else if (t === '--url') url = argv[++i] ?? url;
    else {
      // «--clave=…» nunca se ha leído: da «Opción desconocida» y también avisa. La clave se tapa aquí mismo,
      // tenga la forma que tenga (tapar() abajo solo reconoce mclips_… o la clave que se está usando).
      if (t.startsWith('--clave=')) {
        claveEnArgumentos = true;
        resto.push('--clave=***');
      } else resto.push(t);
    }
  }
  // --clave está obsoleto: la clave queda en el historial del shell y en `ps`. Se acepta esta versión, con aviso.
  // Va solo a stderr (la salida --json sigue limpia) y no repite la clave.
  if (claveEnArgumentos) e.error('--clave está obsoleto: la clave queda en el historial. Usa la variable MCLIPS_CLAVE.\n');

  if (!resto.length || ['ayuda', '--ayuda', '-h', '--help'].includes(resto[0])) {
    e.salida(ayuda());
    return 0;
  }

  // Con --json, el error también sale en JSON (por stderr), con la forma de la API: { error: { codigo, mensaje, campo? } }.
  // A8: los errores repiten lo que se escribió («No conozco…», «Sobra…», «Opción desconocida…»); si ahí iba la clave
  // (--clave=…, o suelta), se tapa: el error lo lee Claude y puede acabar en un registro.
  const tapar = (t: string) => {
    const sinPatron = t.replace(/mclips_[A-Za-z0-9_-]{16,}/g, '***');
    return clave && clave.trim().length >= 8 ? sinPatron.split(clave.trim()).join('***') : sinPatron;
  };
  const fallar = (codigo: string, mensaje: string, texto: string, campo?: string, trabajo_id?: string, extra: DetallesError = {}) =>
    e.error(tapar(json ? `${JSON.stringify({ error: { codigo, mensaje, ...(campo ? { campo } : {}), ...(trabajo_id ? { trabajo_id } : {}), ...extra } }, null, 2)}\n` : texto));
  let h: Herramienta | undefined;
  let args: Record<string, string> = {};
  try {
    const elegido = elegir(resto);
    if (!elegido) {
      fallar('comando_desconocido', `No conozco «${resto.join(' ')}».`, `No conozco «${resto.join(' ')}».\n\n${ayuda()}`);
      return 2;
    }
    h = elegido.h;
    args = leerArgumentos(h, resto.slice(elegido.usadas));
    const api = crearApi({ base: url, clave, quien: 'claude_cli', fetch: e.fetch });
    const r = await ejecutarHerramienta(h.nombre, args, api);
    e.salida(json ? `${JSON.stringify(r, null, 2)}\n` : mostrar(h, args, r));
    return 0;
  } catch (err) {
    if (err instanceof ErrorMclips) {
      const extra: DetallesError = {
        ...(err.tope !== undefined ? { tope: err.tope } : {}),
        ...(err.reinicia_en !== undefined ? { reinicia_en: err.reinicia_en } : {}),
        ...(err.motivos !== undefined ? { motivos: err.motivos } : {}),
        ...(err.falta !== undefined ? { falta: err.falta } : {}),
        ...(err.avisos_ficha !== undefined ? { avisos_ficha: err.avisos_ficha } : {}),
      };
      fallar(err.codigo, err.message, `${err.message}${pistaCampo(h, err, args)}\n`, err.campo, err.trabajo_id, extra);
      return ERRORES_DE_USO.has(err.codigo) ? 2 : 1;
    }
    fallar('error_inesperado', 'Error inesperado en mclips.', 'Error inesperado en mclips.\n');
    return 1;
  }
}
