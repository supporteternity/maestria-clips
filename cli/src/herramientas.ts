// Las herramientas de contracts/mcp-y-cli.md (las 17 primeras y las añadidas después, hasta los carruseles del 2026-12-14), en su orden. El CLI y el MCP salen de esta misma tabla.
// Cada una es una llamada (o dos) a la API local: aquí no hay lógica de negocio.
// Las rutas y los cuerpos los aprobó el orquestador y están en contracts/api-local.md (2026-12-08).
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { ErrorMclips, type Api } from './api.ts';

export { ErrorMclips };

type Args = Record<string, unknown>;

interface Propiedad {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';
  description: string;
  enum?: string[];
  items?: { type: 'object' | 'integer' };
}

export interface Herramienta {
  nombre: string;
  /** Tal cual la columna «Comando CLI» del contrato. */
  uso: string;
  descripcion: string;
  confirmacion: 'no' | 'si_gasta' | 'siempre';
  esquema: { type: 'object'; properties: Record<string, Propiedad>; required?: string[]; additionalProperties: false };
  /** Cómo se rellenan los argumentos desde la línea de comandos. */
  cli: { posicionales?: string[]; opciones?: Record<string, string> };
  ejecutar(api: Api, a: Args): Promise<unknown>;
}

const MENSAJE_SIN_TOKEN =
  'Sin token de confirmación no se publica. Pide antes la vista previa (vista_previa_publicacion o «mclips publicar --vista-previa …»), ' +
  'enséñasela a la persona y, solo si dice que sí, usa su token_confirmacion (caduca a los 10 minutos).';

function dato(a: Args, k: string): string {
  const v = a[k];
  if (typeof v !== 'string' || !v.trim()) throw new ErrorMclips('falta_dato', `Falta «${k}».`);
  return v.trim();
}
/** Las listas llegan envueltas ({ competencia: [...] }, api-local.md regla 6); también se acepta un array. */
function listaDe(r: unknown, clave: string): unknown[] {
  if (Array.isArray(r)) return r;
  const v = (r as Record<string, unknown> | null)?.[clave];
  return Array.isArray(v) ? v : [];
}
const opcional = (a: Args, k: string) => (typeof a[k] === 'string' && (a[k] as string).trim() ? (a[k] as string).trim() : undefined);
/** Id para un trozo de la ruta: «.» y «..» no se codifican y la URL los resolvería como carpetas (saltaría a otra ruta). */
const id = (a: Args, k: string) => {
  const v = dato(a, k);
  if (v === '.' || v === '..') throw new ErrorMclips('dato_malo', `«${k}» no es un id válido.`);
  return encodeURIComponent(v);
};

/** Sí o no: booleano desde el MCP; «si»/«sí»/«no» desde el CLI. Cualquier otra cosa es un error. */
function siNo(a: Args, k: string): boolean {
  const v = a[k];
  if (v === undefined || v === false) return false;
  if (v === true) return true;
  if (typeof v === 'string' && ['si', 'sí'].includes(v.trim().toLowerCase())) return true;
  if (typeof v === 'string' && v.trim().toLowerCase() === 'no') return false;
  throw new ErrorMclips('dato_malo', `«${k}» debe ser sí o no (en el CLI, «si»).`);
}

const TIPOS_CAPTURA: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

async function archivoDe(ruta: string, tipo: string): Promise<File | null> {
  try {
    if (!(await stat(ruta)).isFile()) return null;
    return new File([await readFile(ruta)], path.basename(ruta), { type: tipo });
  } catch {
    return null;
  }
}

/** Arma el multipart de la regla 26 desde una carpeta local. Comprueba solo lo que hace falta para leerla; lo demás lo valida la app. */
async function formularioEstilo(carpeta: string, nombre: string): Promise<FormData> {
  if (!path.isAbsolute(carpeta)) throw new ErrorMclips('dato_malo', 'Escribe la ruta completa de la carpeta del estilo, empezando por «/».');
  try {
    if (!(await stat(carpeta)).isDirectory()) throw new Error();
  } catch {
    throw new ErrorMclips('no_encontrado', `No encuentro la carpeta ${carpeta} en este equipo.`);
  }
  const spec = await archivoDe(path.join(carpeta, 'spec.json'), 'application/json');
  if (!spec) throw new ErrorMclips('falta_dato', 'Falta spec.json en la carpeta del estilo.');
  const muestra = await archivoDe(path.join(carpeta, 'muestra.mp4'), 'video/mp4');
  if (!muestra) throw new ErrorMclips('falta_dato', 'Falta muestra.mp4 en la carpeta del estilo.');
  const form = new FormData();
  form.append('nombre', nombre);
  form.append('motor', 'reelkit');
  form.append('spec', spec);
  form.append('muestra', muestra);
  const transcripcion = await archivoDe(path.join(carpeta, 'transcripcion.json'), 'application/json');
  if (transcripcion) form.append('transcripcion', transcripcion);
  let nombres: string[] = [];
  try {
    nombres = (await readdir(path.join(carpeta, 'capturas'))).filter((n) => !n.startsWith('.')).sort();
  } catch {
    // Sin carpeta de capturas: van 0.
  }
  for (const n of nombres) {
    const tipo = TIPOS_CAPTURA[path.extname(n).toLowerCase()];
    const f = tipo ? await archivoDe(path.join(carpeta, 'capturas', n), tipo) : null;
    if (f) form.append('capturas', f);
  }
  return form;
}

const IDIOMAS = ['neutro', 'latino', 'es-ES', 'en'];
/** Regla 42: estados de un clip en GET /api/clips. */
const ESTADOS_CLIP = ['sin_versiones', 'con_versiones', 'publicado'];

/** Añade al cuerpo los textos opcionales que vengan con algo. */
function conOpcionales(cuerpo: Record<string, unknown>, a: Args, claves: string[]): Record<string, unknown> {
  for (const k of claves) {
    const v = opcional(a, k);
    if (v !== undefined) cuerpo[k] = v;
  }
  return cuerpo;
}

/** Número desde el MCP (number) o desde el CLI (texto). */
function numero(a: Args, k: string): number {
  const v = a[k];
  if (v === undefined || (typeof v === 'string' && !v.trim())) throw new ErrorMclips('falta_dato', `Falta «${k}».`);
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim()) : Number.NaN;
  if (!Number.isFinite(n)) throw new ErrorMclips('dato_malo', `«${k}» debe ser un número.`);
  return n;
}

/** max_clips de recortar_largo: entero de 1 a 20 (número desde el MCP, texto desde el CLI); undefined si no se da. */
function maxClips(a: Args): number | undefined {
  const v = a.max_clips;
  if (v === undefined) return undefined;
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.trim()) : Number.NaN;
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new ErrorMclips('dato_malo', '«max_clips» debe ser un número entero de 1 a 20.');
  return n;
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Regla 54: filtros de GET /api/galeria. */
const ESTADOS_GALERIA = ['todos', 'publicado', 'versiones', 'editando', 'editado', 'sin_editar'];
const ORDENES_GALERIA = ['recientes', 'gancho', 'cortos'];
const MAX_BUSQUEDA_GALERIA = 200;
/** Regla 54: POST /api/ediciones/:id/cambios acepta hasta 20 cambios. */
const MAX_CAMBIOS = 20;

/** Un filtro opcional que solo admite ciertos valores; se ve antes de llamar a la app. */
function deLista(a: Args, k: string, valores: string[]): string | undefined {
  const v = opcional(a, k);
  if (v !== undefined && !valores.includes(v)) throw new ErrorMclips('dato_malo', `«${k}» debe ser ${valores.join(', ')}.`, k);
  return v;
}

/** `cambios` de cambiar_edicion: lista desde el MCP; desde el CLI, el JSON de --cambios. De 1 a 20 objetos (las operaciones
 *  del §4 del diseño; si valen o no lo decide la app con su 422). */
function cambiosDe(a: Args): Record<string, unknown>[] {
  let v = a.cambios;
  const malo = (m: string) => new ErrorMclips('dato_malo', `«cambios» ${m}`, 'cambios');
  if (v === undefined || (typeof v === 'string' && !v.trim())) throw new ErrorMclips('falta_dato', 'Falta «cambios».', 'cambios');
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      throw malo('no es un JSON válido. Escribe una lista: [{ "op": "poner", "clave": "cta.keyword", "valor": "GRATIS" }].');
    }
  }
  if (!Array.isArray(v)) throw malo('debe ser una lista JSON ([…]) de cambios.');
  if (!v.length) throw malo('está vacía: pon al menos un cambio.');
  if (v.length > MAX_CAMBIOS) throw malo(`admite como mucho ${MAX_CAMBIOS} cambios (hay ${v.length}).`);
  if (!v.every(esObjeto)) throw malo('debe ser una lista de objetos ({ "op": … }).');
  return v;
}

/** spec de editar_clip (regla 14): objeto desde el MCP; desde el CLI, «--spec» da spec_archivo y aquí se lee el JSON. */
/** FR-043 (regla 46): `paginas` de editar_clip. Objeto { hueco: página } desde el MCP; «hueco=pagina,…» desde el CLI. */
function paginasDe(a: Args): Record<string, string> | undefined {
  const v = a.paginas;
  if (v === undefined) return undefined;
  const malo = () => new ErrorMclips('dato_malo', '«paginas» es { hueco: página } (en el CLI, «producto=p1,precios=p2»).');
  const r: Record<string, string> = {};
  if (typeof v === 'string') {
    for (const trozo of v.split(',')) {
      const m = /^\s*([^=\s]+)\s*=\s*([^=\s]+)\s*$/.exec(trozo);
      if (!m || m[1] in r) throw malo();
      r[m[1]] = m[2];
    }
    return r;
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw malo();
  for (const [hueco, pid] of Object.entries(v as Record<string, unknown>)) {
    if (typeof pid !== 'string' || !pid.trim()) throw malo();
    r[hueco] = pid.trim();
  }
  return r;
}

/** Lee un objeto JSON de un archivo de este equipo (lo que rellenan «--spec» y «--ficha» del CLI). */
async function objetoDeArchivo(archivo: string, que: string): Promise<Record<string, unknown>> {
  const ruta = path.resolve(archivo);
  let texto: string;
  try {
    texto = await readFile(ruta, 'utf8');
  } catch {
    throw new ErrorMclips('no_encontrado', `No encuentro el archivo ${ruta} en este equipo.`);
  }
  let v: unknown;
  try {
    v = JSON.parse(texto);
  } catch {
    throw new ErrorMclips('dato_malo', `${path.basename(ruta)} no es un JSON válido.`);
  }
  if (!esObjeto(v)) throw new ErrorMclips('dato_malo', `${que} de ${path.basename(ruta)} debe ser un objeto JSON ({ … }).`);
  return v;
}

async function specDe(a: Args): Promise<Record<string, unknown> | undefined> {
  const archivo = opcional(a, 'spec_archivo');
  if (archivo !== undefined) return objetoDeArchivo(archivo, 'El spec');
  if (!('spec' in a)) return undefined;
  if (!esObjeto(a.spec)) throw new ErrorMclips('dato_malo', '«spec» debe ser un objeto (el spec.json de reelkit).');
  return a.spec;
}

// Carruseles (regla 56 de api-local.md).

/** Entero ≥ 1 desde el MCP (number) o desde el CLI (texto): el número de slide, un tope… */
function enteroPositivo(a: Args, k: string): number {
  const v = a[k];
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) throw new ErrorMclips('falta_dato', `Falta «${k}».`, k);
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : Number.NaN;
  if (!Number.isInteger(n) || n < 1) throw new ErrorMclips('dato_malo', `«${k}» debe ser un número entero de 1 en adelante.`, k);
  return n;
}

/** `orden` de elegir_slides: lista de enteros ≥ 1 desde el MCP; «3,1,2» desde el CLI. */
function ordenDe(a: Args): number[] {
  const v = a.orden;
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) throw new ErrorMclips('falta_dato', 'Falta «orden».', 'orden');
  const trozos: unknown[] = typeof v === 'string' ? v.split(',').map((t) => t.trim()) : Array.isArray(v) ? v : [];
  const malo = () => new ErrorMclips('dato_malo', '«orden» es una lista de números de slide de 1 en adelante (en el CLI, «3,1,2»).', 'orden');
  if (!trozos.length) throw malo();
  return trozos.map((t) => {
    const n = typeof t === 'number' ? t : typeof t === 'string' && /^\d+$/.test(t) ? Number(t) : Number.NaN;
    if (!Number.isInteger(n) || n < 1) throw malo();
    return n;
  });
}

/** «--guion <archivo|texto>»: si es un archivo de este equipo, su contenido; si no, el texto tal cual. */
async function textoOArchivo(v: string): Promise<string> {
  if (!v.includes('\n')) {
    const ruta = path.resolve(v);
    try {
      if ((await stat(ruta)).isFile()) return (await readFile(ruta, 'utf8')).trim();
    } catch {
      // No es un archivo: es el texto del guion (o un archivo que no está, si lo parece).
    }
    if (/\.(txt|md)$/i.test(v)) throw new ErrorMclips('no_encontrado', `No encuentro el archivo ${ruta} en este equipo.`, 'guion');
  }
  return v;
}

const MAX_CAMBIO_SLIDE = 500;
/** Ruta de un carrusel: /api/carruseles/:id. */
const rutaCarrusel = (a: Args) => `/api/carruseles/${id(a, 'carrusel_id')}`;

/** Espera de los trabajos que el CLI sigue hasta el final (buscar_competencia). Exportado para que las pruebas no esperen. */
export const ESPERA_TRABAJO = { pausa_ms: 1000, max_ms: 15 * 60_000 };

/** Sigue un trabajo de la cola hasta que acaba: hecho → su resultado; fallido → el error con el código del trabajo (el mismo
 *  que daba la ruta cuando era síncrona). Si pasa de la espera máxima, devuelve el trabajo para seguirlo con ver_trabajo. */
async function seguirTrabajo(api: Api, trabajo_id: string): Promise<unknown> {
  const fin = Date.now() + ESPERA_TRABAJO.max_ms;
  for (;;) {
    const t = (await api.llamar('GET', `/api/trabajos/${encodeURIComponent(trabajo_id)}`)) as { estado?: string; resultado?: unknown } | null;
    if (t?.estado === 'hecho') return { trabajo_id, ...(t.resultado && typeof t.resultado === 'object' ? (t.resultado as object) : {}) };
    if (t?.estado === 'fallido') {
      const e = (t.resultado ?? {}) as { error?: unknown; codigo?: unknown };
      throw new ErrorMclips(typeof e.codigo === 'string' ? e.codigo : 'trabajo_fallido', typeof e.error === 'string' ? e.error : 'El trabajo falló. Los detalles están en Logs.');
    }
    if (Date.now() >= fin) return { trabajo_id, estado: t?.estado ?? 'en_curso', aviso: `Sigue en marcha: mira cómo va con «mclips trabajo ${trabajo_id}».` };
    await new Promise((r) => setTimeout(r, ESPERA_TRABAJO.pausa_ms));
  }
}

/** Cuerpo del paso 2 de lo que gasta: confirmar, el token y confirmar_tope solo si se da. */
function cuerpoConfirmado(a: Args, confirmarTope: boolean, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...extra, confirmar: true, token_confirmacion: token(a), ...(confirmarTope ? { confirmar_tope: true } : {}) };
}

/** Pasar un reel de la competencia a contenido (diseño 2026-12-18 §7): sin token, la vista previa; si esa no da token (no
 *  gasta créditos, como en la app: sin caja de confirmación), lo hace ya; con token, confirma. */
async function contenidoCompetencia(api: Api, a: Args, accion: 'texto' | 'gancho' | 'guion'): Promise<unknown> {
  const confirmarTope = siNo(a, 'confirmar_tope');
  const ruta = `/api/videos-competencia/${id(a, 'video_competencia_id')}/contenido`;
  const gancho = accion === 'guion' ? opcional(a, 'gancho') : undefined;
  const base = { accion, ...(gancho !== undefined ? { gancho } : {}) };
  if (opcional(a, 'token_confirmacion') !== undefined) return api.llamar('POST', ruta, { cuerpo: cuerpoConfirmado(a, confirmarTope, base) });
  const vista = (await api.llamar('POST', `${ruta}/vista-previa`, { cuerpo: { accion } })) as { token_confirmacion?: unknown } | null;
  if (vista && typeof vista === 'object' && typeof vista.token_confirmacion === 'string') return vista;
  return api.llamar('POST', ruta, { cuerpo: base });
}

/** Dos pasos de la regla 56: sin token, la vista previa (no gasta); con él, la ruta con { confirmar, token }. */
function dosPasos(api: Api, a: Args, ruta: string, cuerpoVista: Record<string, unknown> = {}): Promise<unknown> {
  if (opcional(a, 'token_confirmacion') === undefined) return api.llamar('POST', `${ruta}/vista-previa`, { cuerpo: cuerpoVista });
  return api.llamar('POST', ruta, { cuerpo: { confirmar: true, token_confirmacion: token(a) } });
}

const MENSAJE_SIN_TOKEN_RESTOS =
  'Sin token de confirmación no se borra nada. Pide antes la vista previa (vista_previa_restos o «mclips restos --vista-previa»), ' +
  'enséñasela a la persona y, solo si dice que sí, usa su token_confirmacion (caduca a los 10 minutos).';
const MENSAJE_SIN_TOKEN_LIMPIEZA =
  'Sin token de confirmación no se borra nada. Pide antes la vista previa (vista_previa_limpieza o «mclips limpiar --vista-previa»), ' +
  'enséñasela a la persona y, solo si dice que sí, usa su token_confirmacion (caduca a los 10 minutos).';

/** El token es obligatorio, sin excepción: no hay ninguna forma de saltarlo. */
function token(a: Args, mensaje = MENSAJE_SIN_TOKEN): string {
  const t = a.token_confirmacion;
  if (typeof t !== 'string' || !t.trim()) throw new ErrorMclips('sin_confirmacion', mensaje);
  return t.trim();
}

const s = (description: string, extra: Partial<Propiedad> = {}): Propiedad => ({ type: 'string', description, ...extra });
const esquema = (properties: Record<string, Propiedad> = {}, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false as const,
});
const CARRUSEL_ID = s('Id del carrusel (de listar_carruseles).');
const TOKEN_CARRUSEL = s('Token de la vista previa, solo si la persona ya vio el gasto y dijo que sí.');
const REDES_COMPETENCIA = ['instagram', 'tiktok'];
const VIDEO_COMPETENCIA = s('Id del vídeo de la competencia (de listar_videos_competencia).');
const TOKEN_GASTO = s('Token de la vista previa, solo si la persona ya vio el gasto y dijo que sí.');
const CONFIRMAR_TOPE = { type: 'boolean' as const, description: 'true solo si la persona acepta alcanzar o pasar el tope de créditos del mes (con el token).' };
const OPCIONES_GASTO = { '--confirmar': 'token_confirmacion', '--confirmar-tope': 'confirmar_tope' };

export const HERRAMIENTAS: Herramienta[] = [
  {
    nombre: 'ver_marca',
    uso: 'mclips marca ver',
    descripcion: 'Lee el perfil de «Mi marca»: nombre, tono, cliente ideal, oferta, competencia e idioma de los textos.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/marca'),
  },
  {
    nombre: 'listar_cuentas',
    uso: 'mclips cuentas',
    descripcion: 'Lista las cuentas propias (conectadas a Zernio) y las cuentas de la competencia.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: async (api) => ({ propias: await api.llamar('GET', '/api/cuentas'), competencia: await api.llamar('GET', '/api/competencia') }),
  },
  {
    nombre: 'buscar_competencia',
    uso: 'mclips competencia buscar <usuario> [--red instagram|tiktok] [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Trae los reels más virales de una cuenta de la competencia (Instagram o TikTok) con la foto del gancho. Gasta créditos de ScrapeCreators ' +
      '(hasta 3 + 36 créditos; lo normal, 3): sin token devuelve una vista previa con el coste; con el token_confirmacion de esa vista previa busca ' +
      'y espera a que acabe (devuelve creditos, fotos_pagadas, portadas y virales). Si la vista previa trae requiere_confirmacion_extra ' +
      '(se puede pasar el tope del mes), hace falta además confirmar_tope: true, solo si la persona acepta pasarse del tope.',
    confirmacion: 'si_gasta',
    esquema: esquema(
      {
        usuario: s('Usuario de la cuenta de la competencia (con o sin @).'),
        red: s('Red de la cuenta (opcional; sin ella, la de Instagram si hay dos con el mismo usuario).', { enum: REDES_COMPETENCIA }),
        token_confirmacion: s('Token de la vista previa, solo si la persona ya dijo que sí.'),
        confirmar_tope: CONFIRMAR_TOPE,
      },
      ['usuario'],
    ),
    cli: { posicionales: ['usuario'], opciones: { '--red': 'red', ...OPCIONES_GASTO } },
    ejecutar: async (api, a) => {
      const usuario = dato(a, 'usuario').replace(/^@/, '').toLowerCase();
      // Regla 7: un confirmar_tope o una red mal escritos son errores de uso; se ven antes de llamar a la app.
      const confirmarTope = siNo(a, 'confirmar_tope');
      const red = deLista(a, 'red', REDES_COMPETENCIA);
      const lista = listaDe(await api.llamar('GET', '/api/competencia'), 'competencia') as { id: string; usuario?: string; red?: string }[];
      const mismas = lista.filter((c) => (c.usuario ?? '').replace(/^@/, '').toLowerCase() === usuario && (!red || (c.red ?? 'instagram') === red));
      const cuenta = mismas.find((c) => (c.red ?? 'instagram') === 'instagram') ?? mismas[0];
      if (!cuenta) throw new ErrorMclips('no_encontrado', `@${usuario} no está en tu competencia${red ? ` de ${red === 'tiktok' ? 'TikTok' : 'Instagram'}` : ''}. Añádela antes en la app (Competencia).`);
      const ruta = `/api/competencia/${encodeURIComponent(cuenta.id)}/buscar`;
      if (opcional(a, 'token_confirmacion') === undefined) return api.llamar('POST', `${ruta}/vista-previa`);
      const r = (await api.llamar('POST', ruta, { cuerpo: cuerpoConfirmado(a, confirmarTope) })) as { trabajo_id?: unknown } | null;
      // Desde el 2026-12-18 la búsqueda va por la cola (202 { trabajo_id }): se sigue hasta el final.
      return typeof r?.trabajo_id === 'string' ? seguirTrabajo(api, r.trabajo_id) : r;
    },
  },
  {
    nombre: 'transcribir',
    uso: 'mclips transcribir <bruto>',
    descripcion: 'Transcribe un vídeo en bruto con Whisper en este equipo (no gasta créditos). Devuelve el trabajo para seguir su progreso.',
    confirmacion: 'no',
    esquema: esquema({ video: s('Id del vídeo en bruto (de listar_brutos).') }, ['video']),
    cli: { posicionales: ['video'] },
    ejecutar: (api, a) => api.llamar('POST', '/api/transcripciones', { cuerpo: { video: dato(a, 'video') } }),
  },
  {
    nombre: 'extraer_estructura',
    uso: 'mclips estructura <video_competencia>',
    descripcion: 'Saca la estructura (gancho, desarrollo, prueba y CTA) de un vídeo de la competencia.',
    confirmacion: 'no',
    esquema: esquema({ video_competencia_id: s('Id del vídeo de la competencia.') }, ['video_competencia_id']),
    cli: { posicionales: ['video_competencia_id'] },
    ejecutar: (api, a) => api.llamar('POST', '/api/estructuras', { cuerpo: { video_competencia_id: dato(a, 'video_competencia_id') } }),
  },
  {
    nombre: 'escribir_guion',
    uso: 'mclips guion --estructura <id> --tema "…" [--idioma …]',
    descripcion: 'Escribe un guion a partir de una estructura y un tema, con el tono de la marca. Sin idioma, el de la marca.',
    confirmacion: 'no',
    esquema: esquema(
      { estructura_id: s('Id de la estructura.'), tema: s('Tema del guion.'), idioma: s('Idioma del guion (opcional).', { enum: IDIOMAS }) },
      ['estructura_id', 'tema'],
    ),
    cli: { opciones: { '--estructura': 'estructura_id', '--tema': 'tema', '--idioma': 'idioma' } },
    ejecutar: (api, a) =>
      api.llamar('POST', '/api/guiones', { cuerpo: conOpcionales({ estructura_id: dato(a, 'estructura_id'), tema: dato(a, 'tema') }, a, ['idioma']) }),
  },
  {
    nombre: 'recortar_largo',
    uso: 'mclips recortar <bruto> [--max-clips <n>]',
    descripcion:
      'Recorta un vídeo largo en clips verticales puntuados (como mucho max_clips, de 1 a 20, si se da). Devuelve el trabajo para seguir su progreso.',
    confirmacion: 'no',
    esquema: esquema(
      { bruto_id: s('Id del vídeo en bruto.'), max_clips: { type: 'integer', description: 'Cuántos clips como mucho (opcional, de 1 a 20).' } },
      ['bruto_id'],
    ),
    cli: { posicionales: ['bruto_id'], opciones: { '--max-clips': 'max_clips' } },
    ejecutar: (api, a) => {
      const max_clips = maxClips(a);
      return api.llamar('POST', `/api/brutos/${id(a, 'bruto_id')}/recortar`, max_clips === undefined ? undefined : { cuerpo: { max_clips } });
    },
  },
  {
    nombre: 'editar_clip',
    uso: 'mclips editar <clip> --estilo <id> [--spec <archivo.json>] [--paginas <hueco>=<pagina>,…] [--palabra "…"]',
    descripcion:
      'Edita un clip con un estilo validado (reelkit). Con spec (el spec.json de reelkit) se usa ese en vez del de la carpeta del estilo. ' +
      'Con paginas ({ hueco: id de página }, de listar_paginas), la captura de esa página oficial sustituye a la del estilo en ese hueco ' +
      '(los huecos de cada estilo salen en listar_estilos). Con palabra (una línea, hasta 30 caracteres), el cierre dice «Comenta: <palabra> y te mando el link por DM»; ' +
      'es obligatoria si el estilo aún lleva el relleno «PALABRA» (el de serie, «Maestria (de serie)»). Devuelve el trabajo para seguir su progreso.',
    confirmacion: 'no',
    esquema: esquema(
      {
        clip_id: s('Id del clip.'),
        estilo_id: s('Id del estilo (debe estar validado).'),
        spec: { type: 'object', description: 'spec.json de reelkit (opcional; sin él, el del estilo).' },
        paginas: { type: 'object', description: 'Opcional: { hueco: id de página (p1, p2…) } para poner la captura de una página oficial en un hueco del estilo.' },
        palabra: s('Palabra que la gente comentará, sale en el cierre del reel (una línea, hasta 30 caracteres). Obligatoria con el estilo de serie.'),
      },
      ['clip_id', 'estilo_id'],
    ),
    cli: { posicionales: ['clip_id'], opciones: { '--estilo': 'estilo_id', '--spec': 'spec_archivo', '--paginas': 'paginas', '--palabra': 'palabra' } },
    ejecutar: async (api, a) => {
      const cuerpo: Record<string, unknown> = { estilo_id: dato(a, 'estilo_id') };
      const paginas = paginasDe(a);
      const spec = await specDe(a);
      if (spec !== undefined) cuerpo.spec = spec;
      if (paginas !== undefined) cuerpo.paginas = paginas;
      // Regla 48: la palabra viaja tal cual; la app comprueba la longitud y si el estilo la exige.
      if (a.palabra !== undefined && typeof a.palabra !== 'string') throw new ErrorMclips('dato_malo', '«palabra» debe ser texto.');
      conOpcionales(cuerpo, a, ['palabra']);
      return api.llamar('POST', `/api/clips/${id(a, 'clip_id')}/editar`, { cuerpo });
    },
  },
  {
    nombre: 'crear_versiones',
    uso: 'mclips versiones <clip> [--titulo "…"]',
    descripcion:
      'Crea las 5 versiones de un clip (con título dibujado en las cuatro que lo llevan, si se da `titulo`: 1 a 120 caracteres). ' +
      'Devuelve el trabajo para seguir su progreso. Con «Ganchos que aprenden» encendido, gasta 1 llamada a Claude por clip (2 si la primera respuesta no vale) ' +
      '(cuenta en el tope diario); apagado, 0.',
    confirmacion: 'no',
    esquema: esquema({ clip_id: s('Id del clip.'), titulo: s('Título para las versiones (opcional, 1 a 120 caracteres).') }, ['clip_id']),
    cli: { posicionales: ['clip_id'], opciones: { '--titulo': 'titulo' } },
    ejecutar: (api, a) => {
      if (a.titulo !== undefined && typeof a.titulo !== 'string') throw new ErrorMclips('falta_dato', '«titulo» debe ser texto.');
      const titulo = opcional(a, 'titulo');
      return api.llamar('POST', `/api/clips/${id(a, 'clip_id')}/versiones`, titulo ? { cuerpo: { titulo } } : undefined);
    },
  },
  {
    nombre: 'vista_previa_publicacion',
    uso: 'mclips publicar --vista-previa …',
    descripcion:
      'Paso 1 de 2 para publicar: dice qué se enviaría a Zernio, avisos (4 días, 10 al día, 30-45 min) y un token_confirmacion ' +
      'que caduca a los 10 minutos. No publica nada. Enséñasela a la persona antes de llamar a «publicar». ' +
      'Para reintentar una publicación fallida o dudosa basta reintentar_id (la app repite su versión, su cuenta y su tipo). ' +
      'Para un carrusel cerrado, carrusel_id en lugar de version_id (siempre tipo normal; sin texto, su descripción).',
    confirmacion: 'no',
    esquema: esquema({
      version_id: s('Id de la versión de vídeo (no hace falta con reintentar_id).'),
      carrusel_id: s('Id de un carrusel cerrado, en lugar de version_id (opcional).'),
      cuenta_social_id: s('Id de la cuenta propia donde publicar (no hace falta con reintentar_id).'),
      tipo: s('trial (Trial Reel, por defecto) o normal.', { enum: ['trial', 'normal'] }),
      texto: s('Texto de la publicación (opcional; sin él, la descripción de la versión).'),
      programada_para: s('Fecha ISO para programarla (opcional).'),
      reintentar_id: s('Id de una publicación fallida o dudosa para volver a intentarla (opcional).'),
    }),
    cli: {
      opciones: {
        '--version': 'version_id',
        '--carrusel': 'carrusel_id',
        '--cuenta': 'cuenta_social_id',
        '--tipo': 'tipo',
        '--texto': 'texto',
        '--programada': 'programada_para',
        '--reintentar': 'reintentar_id',
      },
    },
    ejecutar: (api, a) => {
      const reintentar = opcional(a, 'reintentar_id');
      // Regla 56: un carrusel cerrado va con carrusel_id en lugar de version_id, y siempre como publicación normal.
      const carrusel = opcional(a, 'carrusel_id');
      if (carrusel !== undefined) {
        if (opcional(a, 'version_id') !== undefined || reintentar !== undefined) {
          throw new ErrorMclips('dato_malo', '«carrusel_id» (en el CLI, --carrusel) va solo: sin «version_id» (--version) ni «reintentar_id» (--reintentar).', 'carrusel_id');
        }
        const tipo = opcional(a, 'tipo') ?? 'normal';
        if (tipo !== 'normal') throw new ErrorMclips('dato_malo', 'Un carrusel no puede ir como Trial Reel: se publica siempre con tipo normal.', 'tipo');
        if (opcional(a, 'cuenta_social_id') === undefined) throw new ErrorMclips('falta_dato', 'Falta «cuenta_social_id» (en el CLI, --cuenta).', 'cuenta_social_id');
        return api.llamar('POST', '/api/publicaciones/vista-previa', {
          cuerpo: conOpcionales({ carrusel_id: carrusel, tipo }, a, ['cuenta_social_id', 'texto', 'programada_para']),
        });
      }
      if (reintentar === undefined && (!opcional(a, 'version_id') || !opcional(a, 'cuenta_social_id'))) {
        throw new ErrorMclips('falta_dato', 'Falta «version_id» y «cuenta_social_id» (en el CLI, --version y --cuenta), o «reintentar_id» (--reintentar) para reintentar una publicación.');
      }
      const cuerpo: Record<string, unknown> = reintentar === undefined ? { tipo: opcional(a, 'tipo') ?? 'trial' } : {};
      return api.llamar('POST', '/api/publicaciones/vista-previa', {
        cuerpo: conOpcionales(cuerpo, a, ['version_id', 'cuenta_social_id', 'tipo', 'texto', 'programada_para', 'reintentar_id']),
      });
    },
  },
  {
    nombre: 'publicar',
    uso: 'mclips publicar --confirmar <token>',
    descripcion:
      'Paso 2 de 2: publica en Zernio. SIEMPRE exige el token_confirmacion que devolvió vista_previa_publicacion (menos de 10 min) ' +
      'y solo debe usarse cuando la persona ha visto la vista previa y ha dicho que sí. Sin token no hace nada.',
    confirmacion: 'siempre',
    esquema: esquema({ token_confirmacion: s('Token de vista_previa_publicacion.') }, ['token_confirmacion']),
    cli: { opciones: { '--confirmar': 'token_confirmacion' } },
    // Solo viajan confirmar:true y el token; cualquier otro argumento se ignora.
    ejecutar: (api, a) => api.llamar('POST', '/api/publicaciones', { cuerpo: { confirmar: true, token_confirmacion: token(a) } }),
  },
  {
    nombre: 'leer_metricas',
    uso: 'mclips metricas <publicacion>',
    descripcion: 'Lecturas de métricas de una publicación (vistas, likes, comentarios, compartidos, guardados, retención; null = no disponible).',
    confirmacion: 'no',
    esquema: esquema({ publicacion_id: s('Id de la publicación.') }, ['publicacion_id']),
    cli: { posicionales: ['publicacion_id'] },
    ejecutar: (api, a) => api.llamar('GET', '/api/metricas', { query: { publicacion: dato(a, 'publicacion_id') } }),
  },
  {
    nombre: 'listar_ganadores',
    uso: 'mclips ganadores',
    descripcion: 'Vídeos ganadores: top 20 % de vistas (P80) con 48 h de vida y los marcados a mano.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/ganadores'),
  },
  {
    nombre: 'crear_carrusel',
    uso: 'mclips carrusel --guion <archivo|texto> --titulo "…" | --enlace <url> [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Crea un carrusel de Instagram. Desde un guion (titulo y guion en bloques «SLIDE 1», «SLIDE 2»…): lo crea al momento con su ficha, sin gastar. ' +
      'Desde un post de Instagram (enlace): gasta 1 crédito de ScrapeCreators y 1 llamada a Claude; sin token devuelve la vista previa con el gasto; ' +
      'con el token_confirmacion de esa vista previa baja el original y redacta la ficha (devuelve trabajo_id y carrusel_id). Si la vista previa trae ' +
      'requiere_confirmacion_extra, hace falta además confirmar_tope: true. Las imágenes se hacen después con generar_carrusel.',
    confirmacion: 'si_gasta',
    esquema: esquema({
      titulo: s('Título del carrusel (con guion).'),
      guion: s('Texto del guion en bloques «SLIDE 1», «SLIDE 2»… (con titulo).'),
      enlace: s('Enlace de un post de carrusel de Instagram (instagram.com/p/…) para copiarlo.'),
      token_confirmacion: TOKEN_CARRUSEL,
      confirmar_tope: { type: 'boolean', description: 'true solo si la persona acepta alcanzar o pasar el tope de créditos del mes (con el token).' },
    }),
    // --enlace y no --url: --url es la opción global con la dirección de la app. --guion admite un archivo o el texto.
    cli: { opciones: { '--guion': 'guion_cli', '--titulo': 'titulo', '--enlace': 'enlace', '--confirmar': 'token_confirmacion', '--confirmar-tope': 'confirmar_tope' } },
    ejecutar: async (api, a) => {
      const confirmarTope = siNo(a, 'confirmar_tope');
      const cli = opcional(a, 'guion_cli');
      const guion = cli !== undefined ? await textoOArchivo(cli) : opcional(a, 'guion');
      const enlace = opcional(a, 'enlace');
      const tok = opcional(a, 'token_confirmacion');
      if (guion !== undefined && enlace !== undefined) {
        throw new ErrorMclips('dato_malo', 'Un carrusel sale de un guion o de un enlace de Instagram, no de los dos.', 'enlace');
      }
      if (enlace === undefined && (guion !== undefined || opcional(a, 'titulo') !== undefined)) {
        if (tok !== undefined) throw new ErrorMclips('dato_malo', 'Un carrusel desde un guion no gasta: no lleva token de confirmación.', 'token_confirmacion');
        if (guion === undefined) throw new ErrorMclips('falta_dato', 'Falta «guion» (en el CLI, --guion con un archivo o el texto).', 'guion');
        return api.llamar('POST', '/api/carruseles', { cuerpo: { modo: 'guion', titulo: dato(a, 'titulo'), guion } });
      }
      // Instagram: el enlace va en la vista previa y queda en el token; el paso 2 solo lleva el token.
      if (tok !== undefined) {
        const cuerpo: Record<string, unknown> = { modo: 'instagram', confirmar: true, token_confirmacion: token(a) };
        if (confirmarTope) cuerpo.confirmar_tope = true;
        return api.llamar('POST', '/api/carruseles', { cuerpo });
      }
      if (enlace === undefined) {
        throw new ErrorMclips('falta_dato', 'Falta «titulo» y «guion» (en el CLI, --titulo y --guion), o «enlace» (--enlace) para copiar un carrusel de Instagram.');
      }
      return api.llamar('POST', '/api/carruseles/vista-previa', { cuerpo: { modo: 'instagram', enlace } });
    },
  },
  {
    nombre: 'ver_actividad',
    uso: 'mclips actividad',
    descripcion: 'Registro de actividad (quién hizo qué y cuándo).',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/actividad'),
  },
  {
    nombre: 'ver_errores',
    uso: 'mclips errores',
    descripcion: 'Errores de la app, con cuántas veces han pasado y si ya están arreglados.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/errores'),
  },
  {
    nombre: 'marcar_error_arreglado',
    uso: 'mclips errores arreglar <id> --por claude',
    descripcion: 'Marca un error como arreglado.',
    confirmacion: 'no',
    esquema: esquema({ error_id: s('Id del error.'), por: s('Quién lo arregló: claude (por defecto: Claude, por este canal), claude_mcp, claude_cli o sistema. «persona» solo lo puede decir la persona desde la app.') }, ['error_id']),
    cli: { posicionales: ['error_id'], opciones: { '--por': 'por' } },
    ejecutar: (api, a) => api.llamar('POST', `/api/errores/${id(a, 'error_id')}/arreglado`, { cuerpo: { por: opcional(a, 'por') ?? 'claude' } }),
  },
  // Añadidas el 2026-12-09 (P2: FR-035, FR-025, SC-006): cada una llama a una ruta que ya existe, tal cual.
  {
    nombre: 'subir_bruto',
    uso: 'mclips brutos subir --archivo <ruta> | --carpeta <ruta> | --enlace <url> [--aceptar-grande si]',
    descripcion:
      'Sube un vídeo en bruto: un archivo o una carpeta de este equipo (ruta completa) o un enlace para descargarlo (trabajo largo). ' +
      'Exactamente uno de archivo, carpeta o url. Con más de 5 GB la app responde archivo_grande: repítelo con aceptar_grande si la persona quiere seguir.',
    confirmacion: 'no',
    esquema: esquema({
      archivo: s('Ruta completa de un vídeo de este equipo.'),
      carpeta: s('Ruta completa de una carpeta de vídeos de este equipo.'),
      url: s('Enlace http(s) del vídeo para descargarlo.'),
      aceptar_grande: { type: 'boolean', description: 'true para seguir con un vídeo de más de 5 GB.' },
    }),
    cli: { opciones: { '--archivo': 'archivo', '--carpeta': 'carpeta', '--enlace': 'url', '--aceptar-grande': 'aceptar_grande' } },
    ejecutar: (api, a) => {
      const dados = (['archivo', 'carpeta', 'url'] as const).filter((k) => opcional(a, k) !== undefined);
      if (dados.length !== 1) throw new ErrorMclips('falta_dato', 'Indica exactamente uno: archivo, carpeta o url (en el CLI, --archivo, --carpeta o --enlace).');
      const cuerpo: Record<string, unknown> = { [dados[0]]: opcional(a, dados[0]) };
      if (siNo(a, 'aceptar_grande')) cuerpo.aceptar_grande = true;
      return api.llamar('POST', '/api/brutos', { cuerpo });
    },
  },
  {
    nombre: 'listar_brutos',
    uso: 'mclips brutos',
    descripcion: 'Lista los vídeos en bruto subidos.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/brutos'),
  },
  {
    nombre: 'listar_clips',
    uso: 'mclips clips [<bruto>] [--estado sin_versiones|con_versiones|publicado]',
    descripcion:
      'Lista los clips con su puntuación: los de un vídeo en bruto, o todos (el más nuevo primero). Con estado, solo los ' +
      'sin versiones, con versiones o ya publicados (cada clip trae su estado).',
    confirmacion: 'no',
    esquema: esquema({
      bruto_id: s('Id del vídeo en bruto (opcional).'),
      estado: s('Filtro (opcional).', { enum: ESTADOS_CLIP }),
    }),
    cli: { posicionales: ['bruto_id'], opciones: { '--estado': 'estado' } },
    // Solo con el bruto, la ruta de siempre (404 si no existe); con estado o sin nada, GET /api/clips (regla 42).
    ejecutar: (api, a) => {
      const estado = opcional(a, 'estado');
      if (estado !== undefined && !ESTADOS_CLIP.includes(estado)) throw new ErrorMclips('dato_malo', `«estado» debe ser ${ESTADOS_CLIP.join(', ')}.`);
      const bruto = opcional(a, 'bruto_id');
      if (bruto !== undefined && estado === undefined) return api.llamar('GET', `/api/brutos/${id(a, 'bruto_id')}/clips`);
      return api.llamar('GET', '/api/clips', { query: { bruto_id: bruto, estado } });
    },
  },
  {
    nombre: 'listar_versiones',
    uso: 'mclips versiones listar <clip>',
    descripcion: 'Lista las versiones de un clip (id, formato, gancho y descripción). Solo lee.',
    confirmacion: 'no',
    esquema: esquema({ clip_id: s('Id del clip.') }, ['clip_id']),
    cli: { posicionales: ['clip_id'] },
    ejecutar: (api, a) => api.llamar('GET', `/api/clips/${id(a, 'clip_id')}/versiones`),
  },
  {
    nombre: 'ver_trabajo',
    uso: 'mclips trabajo <id>',
    descripcion: 'Estado y progreso de un trabajo (recortar, editar, versiones, transcribir, descargar…).',
    confirmacion: 'no',
    esquema: esquema({ trabajo_id: s('Id del trabajo.') }, ['trabajo_id']),
    cli: { posicionales: ['trabajo_id'] },
    ejecutar: (api, a) => api.llamar('GET', `/api/trabajos/${id(a, 'trabajo_id')}`),
  },
  {
    nombre: 'listar_estilos',
    uso: 'mclips estilos',
    descripcion: 'Lista los estilos de edición (borrador o validado). Solo los validados sirven para editar.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/estilos'),
  },
  {
    nombre: 'validar_estilo',
    uso: 'mclips estilos validar <id>',
    descripcion: 'Prueba un estilo con una muestra corta y, si sale bien, lo deja validado.',
    confirmacion: 'no',
    esquema: esquema({ estilo_id: s('Id del estilo.') }, ['estilo_id']),
    cli: { posicionales: ['estilo_id'] },
    ejecutar: (api, a) => api.llamar('POST', `/api/estilos/${id(a, 'estilo_id')}/validar`),
  },
  {
    nombre: 'anadir_estilo',
    uso: 'mclips estilos anadir <carpeta> --nombre "…"',
    descripcion:
      'Añade un estilo (motor reelkit, en borrador) desde una carpeta de este equipo: spec.json y muestra.mp4 obligatorios; ' +
      'transcripcion.json y capturas/*.png|jpg|jpeg|webp si están. Sin transcripción, la app la saca con un trabajo. No lo valida.',
    confirmacion: 'no',
    esquema: esquema({ carpeta: s('Ruta completa de la carpeta del estilo.'), nombre: s('Nombre del estilo (1 a 60 caracteres).') }, ['carpeta', 'nombre']),
    cli: { posicionales: ['carpeta'], opciones: { '--nombre': 'nombre' } },
    ejecutar: async (api, a) => {
      const carpeta = dato(a, 'carpeta');
      const nombre = dato(a, 'nombre');
      return api.llamar('POST', '/api/estilos', { formulario: await formularioEstilo(carpeta, nombre) });
    },
  },
  {
    nombre: 'escribir_descripciones',
    uso: 'mclips descripciones <clip> [--tema "…"] [--idioma …]',
    descripcion:
      'Escribe el gancho y la descripción con 5 hashtags de cada versión de un clip (con Claude en este equipo, sin créditos) y los guarda. ' +
      'Sin idioma, el de la marca.',
    confirmacion: 'no',
    esquema: esquema(
      { clip_id: s('Id del clip.'), tema: s('Tema (opcional).'), idioma: s('Idioma de los textos (opcional).', { enum: IDIOMAS }) },
      ['clip_id'],
    ),
    cli: { posicionales: ['clip_id'], opciones: { '--tema': 'tema', '--idioma': 'idioma' } },
    ejecutar: (api, a) =>
      api.llamar('POST', `/api/clips/${id(a, 'clip_id')}/descripciones`, { cuerpo: conOpcionales({}, a, ['tema', 'idioma']) }),
  },
  {
    nombre: 'rehacer_guion',
    uso: 'mclips guion rehacer <guion> --accion otro_gancho|acortar|reforzar_cta [--idioma …]',
    descripcion: 'Rehace un guion (otro gancho, más corto o con un CTA más fuerte) y lo guarda como versión nueva; el original no cambia.',
    confirmacion: 'no',
    esquema: esquema(
      {
        guion_id: s('Id del guion.'),
        accion: s('Qué cambiar.', { enum: ['otro_gancho', 'acortar', 'reforzar_cta'] }),
        idioma: s('Idioma del guion nuevo (opcional).', { enum: IDIOMAS }),
      },
      ['guion_id', 'accion'],
    ),
    cli: { posicionales: ['guion_id'], opciones: { '--accion': 'accion', '--idioma': 'idioma' } },
    ejecutar: (api, a) =>
      api.llamar('POST', `/api/guiones/${id(a, 'guion_id')}/rehacer`, { cuerpo: conOpcionales({ accion: dato(a, 'accion') }, a, ['idioma']) }),
  },
  {
    nombre: 'marcar_ganador',
    uso: 'mclips ganadores marcar <publicacion>',
    descripcion: 'Marca a mano una publicación como ganadora.',
    confirmacion: 'no',
    esquema: esquema({ publicacion_id: s('Id de la publicación.') }, ['publicacion_id']),
    cli: { posicionales: ['publicacion_id'] },
    ejecutar: (api, a) => api.llamar('POST', '/api/ganadores', { cuerpo: { publicacion_id: dato(a, 'publicacion_id') } }),
  },
  {
    nombre: 'leer_metricas_ahora',
    uso: 'mclips metricas leer-ahora',
    descripcion: 'Lee ya las métricas de las publicaciones en Zernio, sin esperar a la lectura programada. No gasta créditos.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('POST', '/api/metricas/leer-ahora'),
  },
  {
    nombre: 'anadir_cuenta',
    uso: 'mclips cuentas anadir <usuario> [--zernio <id>]',
    descripcion: 'Añade una cuenta propia de Instagram. --zernio es su id de cuenta en Zernio; en modo central solo lo da dirección o el admin de clippers: un clipper la añade sin él.',
    confirmacion: 'no',
    esquema: esquema({ usuario: s('Usuario de Instagram.'), zernio_cuenta_id: s('Id de la cuenta en Zernio (opcional).') }, ['usuario']),
    cli: { posicionales: ['usuario'], opciones: { '--zernio': 'zernio_cuenta_id' } },
    ejecutar: (api, a) =>
      api.llamar('POST', '/api/cuentas', { cuerpo: conOpcionales({ red: 'instagram', usuario: dato(a, 'usuario') }, a, ['zernio_cuenta_id']) }),
  },
  {
    nombre: 'listar_ubicaciones',
    uso: 'mclips ubicaciones',
    descripcion: 'Lista las ubicaciones guardadas (la que se escribe en el vídeo al publicar).',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/ubicaciones'),
  },
  {
    nombre: 'crear_ubicacion',
    uso: 'mclips ubicaciones crear --ciudad "…" --pais "…" --latitud <n> --longitud <n> [--estado "…"] [--codigo "…"]',
    descripcion: 'Guarda una ubicación (ciudad, país y coordenadas) para escribirla en los vídeos al publicar.',
    confirmacion: 'no',
    esquema: esquema(
      {
        ciudad: s('Ciudad.'),
        pais: s('País.'),
        latitud: { type: 'number', description: 'Latitud, de -90 a 90.' },
        longitud: { type: 'number', description: 'Longitud, de -180 a 180.' },
        estado: s('Estado o provincia (opcional).'),
        codigo: s('Código postal (opcional).'),
      },
      ['ciudad', 'pais', 'latitud', 'longitud'],
    ),
    cli: {
      opciones: { '--ciudad': 'ciudad', '--pais': 'pais', '--latitud': 'latitud', '--longitud': 'longitud', '--estado': 'estado', '--codigo': 'codigo' },
    },
    ejecutar: (api, a) => {
      const cuerpo = { ciudad: dato(a, 'ciudad'), pais: dato(a, 'pais'), latitud: numero(a, 'latitud'), longitud: numero(a, 'longitud') };
      return api.llamar('POST', '/api/ubicaciones', { cuerpo: conOpcionales(cuerpo, a, ['estado', 'codigo']) });
    },
  },
  {
    nombre: 'vista_previa_limpieza',
    uso: 'mclips limpiar --vista-previa',
    descripcion:
      'Paso 1 de 2 para limpiar lo publicado: dice qué vídeos ya publicados se borrarían del disco (y cuánto ocupan) y da un ' +
      'token_confirmacion que caduca a los 10 minutos. No borra nada. Enséñasela a la persona antes de llamar a «limpiar_publicado».',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('POST', '/api/sistema/limpiar/vista-previa', { cuerpo: {} }),
  },
  {
    nombre: 'limpiar_publicado',
    uso: 'mclips limpiar --confirmar <token>',
    descripcion:
      'Paso 2 de 2: borra del disco los vídeos de la vista previa (las métricas y los ganadores se quedan). SIEMPRE exige el ' +
      'token_confirmacion que devolvió vista_previa_limpieza (menos de 10 min) y solo debe usarse cuando la persona ha dicho que sí. Sin token no hace nada.',
    confirmacion: 'siempre',
    esquema: esquema({ token_confirmacion: s('Token de vista_previa_limpieza.') }, ['token_confirmacion']),
    cli: { opciones: { '--confirmar': 'token_confirmacion' } },
    // Solo viajan confirmar:true y el token; cualquier otro argumento se ignora.
    ejecutar: (api, a) =>
      api.llamar('POST', '/api/sistema/limpiar', { cuerpo: { confirmar: true, token_confirmacion: token(a, MENSAJE_SIN_TOKEN_LIMPIEZA) } }),
  },
  // Noche del 2026-12-09/10 (N8, FR-025: el Editor por botones o por Claude). Regla 29 de api-local.md, tal cual.
  {
    nombre: 'borrar_estilo',
    uso: 'mclips estilos borrar <id>',
    descripcion: 'Borra un estilo: deja de salir en la lista y ya no sirve para editar. Su carpeta se queda en el disco y su nombre queda libre.',
    confirmacion: 'no',
    esquema: esquema({ estilo_id: s('Id del estilo.') }, ['estilo_id']),
    cli: { posicionales: ['estilo_id'] },
    ejecutar: (api, a) => api.llamar('DELETE', `/api/estilos/${id(a, 'estilo_id')}`),
  },
  {
    nombre: 'transcribir_estilo',
    uso: 'mclips estilos transcribir <id>',
    descripcion:
      'Vuelve a transcribir la muestra de un estilo al que le falta transcripcion.json (Whisper en este equipo). No lo valida. ' +
      'Devuelve el trabajo para seguir su progreso.',
    confirmacion: 'no',
    esquema: esquema({ estilo_id: s('Id del estilo.') }, ['estilo_id']),
    cli: { posicionales: ['estilo_id'] },
    ejecutar: (api, a) => api.llamar('POST', `/api/estilos/${id(a, 'estilo_id')}/transcribir`),
  },
  // 2026-12-11 (FR-043, fase D). Regla 46 de api-local.md, tal cual.
  {
    nombre: 'buscar_paginas',
    uso: 'mclips paginas buscar <clip>',
    descripcion:
      'Busca la página oficial de lo que se menciona en un clip (Claude con búsqueda web en este equipo, sin créditos), hace una captura de cada una ' +
      'con el navegador y comprueba si lo dicho en el vídeo la contradice. Abre páginas de internet. Devuelve el trabajo para seguir su progreso.',
    confirmacion: 'no',
    esquema: esquema({ clip_id: s('Id del clip (su vídeo tiene que estar transcrito).') }, ['clip_id']),
    cli: { posicionales: ['clip_id'] },
    ejecutar: (api, a) => api.llamar('POST', `/api/clips/${id(a, 'clip_id')}/paginas`),
  },
  {
    nombre: 'listar_paginas',
    uso: 'mclips paginas listar <clip>',
    descripcion: 'Lista las páginas oficiales encontradas para un clip: nombre, URL, lo dicho en el vídeo, si hay captura y si lo contradice. Solo lee.',
    confirmacion: 'no',
    esquema: esquema({ clip_id: s('Id del clip.') }, ['clip_id']),
    cli: { posicionales: ['clip_id'] },
    ejecutar: (api, a) => api.llamar('GET', `/api/clips/${id(a, 'clip_id')}/paginas`),
  },
  // Añadidas el 2026-12-13 (H17): Claude consulta la competencia, sus vídeos y las publicaciones. Solo leen: un GET a una
  // ruta que ya existe, tal cual. Nada publica, borra ni gasta (FR-034).
  {
    nombre: 'listar_competencia',
    uso: 'mclips competencia',
    descripcion: 'Lista las cuentas de la competencia que vigilas (id, red, usuario y su media de vistas). Solo lee: no busca reels ni gasta créditos.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/competencia'),
  },
  {
    nombre: 'listar_videos_competencia',
    uso: 'mclips competencia videos [--cuenta <id>]',
    descripcion:
      'Lista los reels de la competencia ya guardados, los que más superan su media primero (vistas, veces sobre la media, duración, ' +
      'transcripción). Con cuenta_id, solo los de esa cuenta (su id sale en listar_competencia). Solo lee: no trae reels nuevos ni gasta créditos.',
    confirmacion: 'no',
    esquema: esquema({ cuenta_id: s('Id de la cuenta de la competencia (opcional).') }),
    cli: { opciones: { '--cuenta': 'cuenta_id' } },
    ejecutar: (api, a) => api.llamar('GET', '/api/videos-competencia', { query: { cuenta: opcional(a, 'cuenta_id') } }),
  },
  {
    nombre: 'listar_publicaciones',
    uso: 'mclips publicaciones',
    descripcion:
      'Lista las publicaciones (la más nueva primero): estado, tipo, versión, cuenta, cuándo se publicó y el error si falló. ' +
      'Solo lee: no publica ni reintenta nada.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/publicaciones'),
  },
  // Añadida el 2026-12-13 (estilo desde un enlace, docs/superpowers/specs/2026-12-13-estilo-desde-enlace-design.md).
  // Gasta 1 crédito de ScrapeCreators: dos pasos, como buscar_competencia. La muestra se elige después en la app.
  {
    nombre: 'crear_estilo_desde_enlace',
    uso: 'mclips estilos desde-enlace <url> --nombre "…" [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Crea un estilo de edición que copia cómo está editado un Reel de Instagram (instagram.com/reel/, /p/ o /tv/). Gasta 1 crédito de ' +
      'ScrapeCreators: sin token devuelve la vista previa con el coste; con el token_confirmacion de esa vista previa, encola el análisis ' +
      '(descarga, fotogramas, transcripción local y Claude) y devuelve trabajo_id y estilo_id. El estilo nace en borrador: en la app se ' +
      'elige una muestra y se valida. Si la vista previa trae requiere_confirmacion_extra, hace falta además confirmar_tope: true.',
    confirmacion: 'si_gasta',
    esquema: esquema(
      {
        url: s('Enlace del Reel de Instagram.'),
        nombre: s('Nombre del estilo nuevo (1 a 60 caracteres).'),
        token_confirmacion: s('Token de la vista previa, solo si la persona ya dijo que sí.'),
        confirmar_tope: { type: 'boolean', description: 'true solo si la persona acepta alcanzar o pasar el tope de créditos del mes (con el token).' },
      },
      ['url', 'nombre'],
    ),
    cli: { posicionales: ['url'], opciones: { '--nombre': 'nombre', '--confirmar': 'token_confirmacion', '--confirmar-tope': 'confirmar_tope' } },
    ejecutar: async (api, a) => {
      const confirmarTope = siNo(a, 'confirmar_tope');
      const url = dato(a, 'url');
      const nombre = dato(a, 'nombre');
      if (opcional(a, 'token_confirmacion') === undefined) return api.llamar('POST', '/api/estilos/enlace/vista-previa', { cuerpo: { url, nombre } });
      const cuerpo: Record<string, unknown> = { confirmar: true, token_confirmacion: token(a) };
      if (confirmarTope) cuerpo.confirmar_tope = true;
      return api.llamar('POST', '/api/estilos/enlace', { cuerpo });
    },
  },
  // Añadidas el 2026-12-13 (Versiones v2, F12; regla 54 de api-local.md). Cada una llama a una ruta que ya existe, tal cual.
  // Ninguna gasta créditos ni publica: cambiar_edicion y editar_con_chat crean una edición nueva y la renderizan (como editar_clip).
  {
    nombre: 'ver_galeria',
    uso: 'mclips galeria [--estado <estado>] [--orden recientes|gancho|cortos] [--buscar "…"]',
    descripcion:
      'Galería de Versiones: los vídeos en bruto con sus clips originales (estado, estilo, primera frase, gancho de 0 a 100, cuántas ediciones ' +
      'y la última edición hecha). Filtros opcionales: estado (todos, publicado, versiones, editando, editado o sin_editar), orden ' +
      '(recientes, gancho o cortos) y q (busca en la primera frase, hasta 200 caracteres). Solo lee.',
    confirmacion: 'no',
    esquema: esquema({
      estado: s('Filtro por estado (opcional).', { enum: ESTADOS_GALERIA }),
      orden: s('Orden (opcional; por defecto, recientes).', { enum: ORDENES_GALERIA }),
      q: s('Texto a buscar en la primera frase del clip (opcional, hasta 200 caracteres; sin acentos ni mayúsculas).'),
    }),
    cli: { opciones: { '--estado': 'estado', '--orden': 'orden', '--buscar': 'q' } },
    ejecutar: (api, a) => {
      const estado = deLista(a, 'estado', ESTADOS_GALERIA);
      const orden = deLista(a, 'orden', ORDENES_GALERIA);
      if (a.q !== undefined && typeof a.q !== 'string') throw new ErrorMclips('dato_malo', '«q» debe ser texto.', 'q');
      const q = opcional(a, 'q');
      if (q !== undefined && q.length > MAX_BUSQUEDA_GALERIA) throw new ErrorMclips('dato_malo', `«q» admite como mucho ${MAX_BUSQUEDA_GALERIA} caracteres.`, 'q');
      return api.llamar('GET', '/api/galeria', { query: { estado, orden, q } });
    },
  },
  {
    nombre: 'listar_ediciones',
    uso: 'mclips ediciones <clip>',
    descripcion:
      'Árbol de ediciones de un clip (número, padre, origen, pedido, estado, estilo, trabajo y la lista de cambios de cada una), su chat de edición con Claude ' +
      'y el uso del chat de hoy en toda la marca (hoy: usados y tope). ' +
      'Vale el clip original o uno editado (se resuelve al original). Solo lee.',
    confirmacion: 'no',
    esquema: esquema({ clip_id: s('Id del clip (original o editado).') }, ['clip_id']),
    cli: { posicionales: ['clip_id'] },
    ejecutar: (api, a) => api.llamar('GET', `/api/clips/${id(a, 'clip_id')}/ediciones`),
  },
  {
    nombre: 'ver_edicion',
    uso: 'mclips edicion <id>',
    descripcion:
      'Una edición: estado, lo que se puede cambiar (editable), cortes, recorte (con su margen de ±10 s), duración del Reel, palabras con ' +
      'sus tiempos, gráficos e imágenes que se pueden poner (con sus ids), calidad, vídeo y póster. Sirve para preparar cambiar_edicion o editar_con_chat. Solo lee.',
    confirmacion: 'no',
    esquema: esquema({ edicion_id: s('Id de la edición (de listar_ediciones o ver_galeria).') }, ['edicion_id']),
    cli: { posicionales: ['edicion_id'] },
    ejecutar: (api, a) => api.llamar('GET', `/api/ediciones/${id(a, 'edicion_id')}`),
  },
  {
    nombre: 'editar_con_chat',
    uso: 'mclips editar-chat <edicion> "<texto>"',
    descripcion:
      'Pide a Claude un cambio de una edición en lenguaje normal; gasta una llamada a Claude y hay un tope diario. ' +
      'El texto va de 1 a 500 caracteres. Claude lo traduce a cambios y la app crea una edición nueva y la renderiza (devuelve edicion_id ' +
      'y trabajo_id), o explica qué no se puede. La llamada usa la suscripción de este equipo, sin créditos. El tope es de mensajes por ' +
      'marca y día: al llegar, 429 tope_chat con reinicia_en. Si sabes exactamente qué cambiar, usa cambiar_edicion, que no usa Claude.',
    confirmacion: 'no',
    esquema: esquema({ edicion_id: s('Id de la edición de la que se parte.'), texto: s('Qué cambiar, en lenguaje normal (1 a 500 caracteres).') }, [
      'edicion_id',
      'texto',
    ]),
    cli: { posicionales: ['edicion_id', 'texto'] },
    ejecutar: (api, a) => {
      if (a.texto !== undefined && typeof a.texto !== 'string') throw new ErrorMclips('dato_malo', '«texto» debe ser texto.', 'texto');
      const ruta = `/api/ediciones/${id(a, 'edicion_id')}/chat`;
      return api.llamar('POST', ruta, { cuerpo: { texto: dato(a, 'texto') } });
    },
  },
  {
    nombre: 'cambiar_edicion',
    uso: "mclips cambiar-edicion <edicion> --cambios '<json>'",
    descripcion:
      'Aplica cambios directos a una edición, sin Claude: una lista JSON de 1 a 20 operaciones (poner, anadir, quitar, poner_par, quitar_par, ' +
      'quitar_tramo, recuperar_tramo, recorte, cambiar_apoyo, anadir_apoyo, quitar_apoyo, anadir_objeto, anadir_imagen, quitar_grafico), todo o nada. «poner» admite también captions.color y captions.color_resaltado (#RRGGBB), captions.letra y rotulo.letra (una letra del editor) ' +
      'y presenter.alejar (0.5–0.95); null los quita. Los ids de gráficos e imágenes salen de ver_edicion. Crea una edición nueva y la renderiza (devuelve edicion_id y trabajo_id); ' +
      'sin cambios reales, sin_cambios. Si un cambio no vale, 422 cambio_invalido con sus motivos.',
    confirmacion: 'no',
    esquema: esquema(
      {
        edicion_id: s('Id de la edición de la que se parte.'),
        cambios: { type: 'array', items: { type: 'object' }, description: 'Lista de 1 a 20 cambios, p. ej. [{ "op": "poner", "clave": "cta.keyword", "valor": "GRATIS" }].' },
      },
      ['edicion_id', 'cambios'],
    ),
    cli: { posicionales: ['edicion_id'], opciones: { '--cambios': 'cambios' } },
    ejecutar: (api, a) => {
      const cambios = cambiosDe(a);
      return api.llamar('POST', `/api/ediciones/${id(a, 'edicion_id')}/cambios`, { cuerpo: { cambios } });
    },
  },
  // Añadidas el 2026-12-14 (carruseles, F7: C6; regla 56 de api-local.md). Cada una llama a una ruta de la regla 56, tal cual.
  // Lo que gasta (Codex, Claude) va en dos pasos: sin token solo se pide la vista previa.
  {
    nombre: 'listar_carruseles',
    uso: 'mclips carruseles',
    descripcion: 'Lista los carruseles (el más reciente primero): título, origen, fase (ficha, generando, revision, elegir, cerrado o fallido), slides y trabajo. Solo lee.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/carruseles'),
  },
  {
    nombre: 'ver_carrusel',
    uso: 'mclips carrusel ver <carrusel>',
    descripcion:
      'Un carrusel: ficha (cabecera y slides), avisos de la ficha, imágenes, las que hay que elegir, descripción y variaciones, y su trabajo en curso. Solo lee.',
    confirmacion: 'no',
    esquema: esquema({ carrusel_id: CARRUSEL_ID }, ['carrusel_id']),
    cli: { posicionales: ['carrusel_id'] },
    ejecutar: (api, a) => api.llamar('GET', rutaCarrusel(a)),
  },
  {
    nombre: 'guardar_ficha_carrusel',
    uso: 'mclips carrusel ficha <carrusel> --ficha <archivo.json>',
    descripcion:
      'Guarda la ficha de un carrusel (la misma forma que devuelve ver_carrusel: { cabecera, slides }) y la comprueba; devuelve el carrusel con avisos_ficha. ' +
      'No gasta. Un carrusel cerrado no se puede cambiar.',
    confirmacion: 'no',
    esquema: esquema(
      { carrusel_id: CARRUSEL_ID, ficha: { type: 'object', description: 'Ficha completa: { cabecera: { … }, slides: [{ … }, …] }.' } },
      // ficha no va en required: en el CLI llega como archivo (--ficha), y su falta la dice la herramienta.
      ['carrusel_id'],
    ),
    cli: { posicionales: ['carrusel_id'], opciones: { '--ficha': 'ficha_archivo' } },
    ejecutar: async (api, a) => {
      const archivo = opcional(a, 'ficha_archivo');
      let ficha: Record<string, unknown>;
      if (archivo !== undefined) ficha = await objetoDeArchivo(archivo, 'La ficha');
      else if (a.ficha === undefined || a.ficha === null) throw new ErrorMclips('falta_dato', 'Falta «ficha» (en el CLI, --ficha con un archivo JSON).', 'ficha');
      else if (!esObjeto(a.ficha)) throw new ErrorMclips('dato_malo', '«ficha» debe ser un objeto { cabecera, slides }.', 'ficha');
      else ficha = a.ficha;
      return api.llamar('PUT', `${rutaCarrusel(a)}/ficha`, { cuerpo: { ficha } });
    },
  },
  {
    nombre: 'generar_carrusel',
    uso: 'mclips carrusel generar <carrusel> [--confirmar <token>]',
    descripcion:
      'Genera las imágenes de un carrusel con Codex (1 imagen por slide). Gasta: sin token devuelve la vista previa con las imágenes que pedirá ' +
      'y el cupo de las últimas 24 h; con el token_confirmacion de esa vista previa encola el trabajo (devuelve trabajo_id). Necesita el kit de marca ' +
      'completo (marca_carrusel) y una ficha sin fallos.',
    confirmacion: 'si_gasta',
    esquema: esquema({ carrusel_id: CARRUSEL_ID, token_confirmacion: TOKEN_CARRUSEL }, ['carrusel_id']),
    cli: { posicionales: ['carrusel_id'], opciones: { '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) => dosPasos(api, a, `${rutaCarrusel(a)}/generar`),
  },
  {
    nombre: 'corregir_slide',
    uso: 'mclips carrusel corregir <carrusel> <n> --cambio "…" [--rediseno si] [--confirmar <token>]',
    descripcion:
      'Rehace una slide de un carrusel con Codex (1 imagen). Gasta: sin token, con cambio (1 a 500 caracteres) y rediseno si se quiere otra composición, ' +
      'devuelve la vista previa; con el token_confirmacion de esa vista previa encola el trabajo (el cambio ya va en el token).',
    confirmacion: 'si_gasta',
    esquema: esquema(
      {
        carrusel_id: CARRUSEL_ID,
        n: { type: 'integer', description: 'Número de la slide (1, 2…).' },
        cambio: s('Qué cambiar en la slide (1 a 500 caracteres). Hace falta para la vista previa.'),
        rediseno: { type: 'boolean', description: 'true para rediseñarla entera en vez de retocarla (opcional).' },
        token_confirmacion: TOKEN_CARRUSEL,
      },
      ['carrusel_id', 'n'],
    ),
    cli: { posicionales: ['carrusel_id', 'n'], opciones: { '--cambio': 'cambio', '--rediseno': 'rediseno', '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) => {
      const ruta = `${rutaCarrusel(a)}/slides/${enteroPositivo(a, 'n')}/corregir`;
      const rediseno = siNo(a, 'rediseno');
      if (opcional(a, 'token_confirmacion') !== undefined) return dosPasos(api, a, ruta);
      if (a.cambio !== undefined && typeof a.cambio !== 'string') throw new ErrorMclips('dato_malo', '«cambio» debe ser texto.', 'cambio');
      const cambio = dato(a, 'cambio');
      if (cambio.length > MAX_CAMBIO_SLIDE) throw new ErrorMclips('dato_malo', `«cambio» admite como mucho ${MAX_CAMBIO_SLIDE} caracteres.`, 'cambio');
      return dosPasos(api, a, ruta, rediseno ? { cambio, rediseno: true } : { cambio });
    },
  },
  {
    nombre: 'elegir_slides',
    uso: 'mclips carrusel elegir <carrusel> --orden <n>,<n>,…',
    descripcion:
      'Cuando Codex rehízo imágenes (fase elegir), dice cuáles se quedan y en qué orden: la lista de números de para_elegir de ver_carrusel. No gasta. ' +
      'Devuelve el trabajo.',
    confirmacion: 'no',
    esquema: esquema(
      { carrusel_id: CARRUSEL_ID, orden: { type: 'array', items: { type: 'integer' }, description: 'Números en el orden final, p. ej. [3, 1, 2].' } },
      ['carrusel_id', 'orden'],
    ),
    cli: { posicionales: ['carrusel_id'], opciones: { '--orden': 'orden' } },
    ejecutar: (api, a) => {
      const orden = ordenDe(a);
      return api.llamar('POST', `${rutaCarrusel(a)}/elegir`, { cuerpo: { orden } });
    },
  },
  {
    nombre: 'describir_carrusel',
    uso: 'mclips carrusel descripcion <carrusel> [--confirmar <token>]',
    descripcion:
      'Escribe la descripción del carrusel con 5 hashtags y 5 variaciones (2 llamadas a Claude). Gasta: sin token devuelve la vista previa; ' +
      'con el token_confirmacion de esa vista previa encola el trabajo.',
    confirmacion: 'si_gasta',
    esquema: esquema({ carrusel_id: CARRUSEL_ID, token_confirmacion: TOKEN_CARRUSEL }, ['carrusel_id']),
    cli: { posicionales: ['carrusel_id'], opciones: { '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) => dosPasos(api, a, `${rutaCarrusel(a)}/descripcion`),
  },
  {
    nombre: 'cerrar_carrusel',
    uso: 'mclips carrusel cerrar <carrusel> [--confirmar <token>]',
    descripcion:
      'Cierra un carrusel: deja los JPG limpios de 1080×1350 con la ubicación por defecto de la marca, listo para publicar (vista_previa_publicacion ' +
      'con carrusel_id). No gasta, pero no tiene vuelta atrás: sin token devuelve la vista previa (qué pasará y gasto 0); con el token_confirmacion ' +
      'de esa vista previa encola el trabajo (devuelve trabajo_id). Úsalo con token solo cuando la persona haya dicho que sí.',
    // 'si_gasta' es el flujo de dos pasos de dosPasos (como generar_carrusel), aunque aquí el gasto sea 0.
    confirmacion: 'si_gasta',
    esquema: esquema({ carrusel_id: CARRUSEL_ID, token_confirmacion: TOKEN_CARRUSEL }, ['carrusel_id']),
    cli: { posicionales: ['carrusel_id'], opciones: { '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) => dosPasos(api, a, `${rutaCarrusel(a)}/cerrar`),
  },
  {
    nombre: 'marca_carrusel',
    uso: 'mclips carrusel marca [--handle "@…"] [--azul "#RRGGBB"] [--angulo "…"] [--ropa "…"] [--tope-imagenes <n>]',
    descripcion:
      'Kit de marca de los carruseles: sin cambios lo enseña (con lo que falta para generar); con alguno de handle, azul, angulo, ropa o ' +
      'tope_imagenes_dia cambia solo eso. Las fotos del personaje y las referencias de estilo no se suben desde aquí: se suben en la app (Carruseles → Kit de marca).',
    confirmacion: 'no',
    esquema: esquema({
      handle: s('Usuario de Instagram con @ que sale en las slides (opcional).'),
      azul: s('Color de la marca en #RRGGBB (opcional).'),
      angulo: s('Ángulo de cámara de las fotos del personaje (opcional).'),
      ropa: s('Ropa del personaje (opcional).'),
      tope_imagenes_dia: { type: 'integer', description: 'Imágenes de Codex como mucho en 24 h (opcional, entero de 1 en adelante).' },
    }),
    cli: { opciones: { '--handle': 'handle', '--azul': 'azul', '--angulo': 'angulo', '--ropa': 'ropa', '--tope-imagenes': 'tope_imagenes_dia' } },
    ejecutar: (api, a) => {
      const cuerpo = conOpcionales({}, a, ['handle', 'azul', 'angulo', 'ropa']);
      if (a.tope_imagenes_dia !== undefined && a.tope_imagenes_dia !== null) cuerpo.tope_imagenes_dia = enteroPositivo(a, 'tope_imagenes_dia');
      if (!Object.keys(cuerpo).length) return api.llamar('GET', '/api/carruseles/marca');
      return api.llamar('PUT', '/api/carruseles/marca', { cuerpo });
    },
  },
  {
    nombre: 'rehacer_ficha_carrusel',
    uso: 'mclips carrusel rehacer-ficha <carrusel> [--confirmar <token>]',
    descripcion:
      'Rehace la ficha de un carrusel copiado de Instagram con el original ya bajado, sin volver a bajarlo (1 llamada a Claude, 0 créditos de ' +
      'ScrapeCreators): para cuando falló la ficha tras bajar el original. Gasta: sin token devuelve la vista previa; con el token_confirmacion ' +
      'de esa vista previa encola el trabajo.',
    confirmacion: 'si_gasta',
    esquema: esquema({ carrusel_id: CARRUSEL_ID, token_confirmacion: TOKEN_CARRUSEL }, ['carrusel_id']),
    cli: { posicionales: ['carrusel_id'], opciones: { '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) => dosPasos(api, a, `${rutaCarrusel(a)}/ficha-ia`),
  },
  // H42 (2026-12-15): limpiar restos que nada borra solo; dos pasos con token, como limpiar_publicado.
  {
    nombre: 'vista_previa_restos',
    uso: 'mclips restos --vista-previa',
    descripcion:
      'Paso 1 de 2 para limpiar restos (ediciones huérfanas, trabajos fallidos, versiones borradas que no usa nadie): dice qué se ' +
      'borraría y cuánto ocupa, y da un token_confirmacion que caduca a los 10 minutos. No borra nada. Enséñasela a la persona antes de «limpiar_restos».',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: async (api) => {
      const r = (await api.llamar('GET', '/api/sistema/limpieza')) as {
        por_tipo?: Record<string, { elementos?: { ruta: string; bytes: number; motivo: string }[] }>;
        total_elementos?: number;
        total_bytes?: number;
        token_confirmacion?: string;
        caduca_en?: string;
      };
      const archivos = Object.values(r?.por_tipo ?? {}).flatMap((g) => g.elementos ?? []);
      const mb = ((r?.total_bytes ?? 0) / 1024 ** 2).toFixed(1).replace('.', ',');
      return {
        que_pasara: archivos.length ? `Borrar ${archivos.length} restos que nada usa (${mb} MB).` : 'No hay restos que borrar.',
        archivos,
        total_bytes: r?.total_bytes ?? 0,
        por_tipo: r?.por_tipo,
        token_confirmacion: r?.token_confirmacion,
        caduca_en: r?.caduca_en,
      };
    },
  },
  {
    nombre: 'limpiar_restos',
    uso: 'mclips restos --confirmar <token>',
    descripcion:
      'Paso 2 de 2: borra los restos de la vista previa que sigan siendo seguros. SIEMPRE exige el token_confirmacion de ' +
      'vista_previa_restos (menos de 10 min) y solo debe usarse cuando la persona ha dicho que sí. Sin token no hace nada.',
    confirmacion: 'siempre',
    esquema: esquema({ token_confirmacion: s('Token de vista_previa_restos.') }, ['token_confirmacion']),
    cli: { opciones: { '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) =>
      api.llamar('POST', '/api/sistema/limpieza', { cuerpo: { confirmar: true, token_confirmacion: token(a, MENSAJE_SIN_TOKEN_RESTOS) } }),
  },
  // Diseño 2026-12-13 estilo-desde-enlace §10 (2026-12-15): elegir la muestra sin abrir la app.
  {
    nombre: 'muestra_estilo',
    uso: 'mclips estilos muestra <estilo> --clip <id> | --bruto <id>',
    descripcion:
      'Pone un clip o un bruto tuyo como muestra de un estilo en borrador (p. ej. uno creado desde un enlace): copia los primeros ' +
      '15 s con su transcripción. Después se valida con validar_estilo. Uno y solo uno: clip_id o bruto_id.',
    confirmacion: 'no',
    esquema: esquema({ estilo_id: s('Id del estilo.'), clip_id: s('Id del clip que hará de muestra.'), bruto_id: s('Id del bruto que hará de muestra.') }, ['estilo_id']),
    cli: { posicionales: ['estilo_id'], opciones: { '--clip': 'clip_id', '--bruto': 'bruto_id' } },
    ejecutar: (api, a) => {
      const clip = opcional(a, 'clip_id');
      const bruto = opcional(a, 'bruto_id');
      if (!clip === !bruto) throw new ErrorMclips('dato_malo', 'Di qué vídeo hace de muestra: un clip (--clip) o un bruto (--bruto), solo uno.');
      return api.llamar('POST', `/api/estilos/${id(a, 'estilo_id')}/muestra`, { cuerpo: clip ? { clip_id: clip } : { bruto_id: bruto } });
    },
  },
  // Etiquetas de gancho (docs/superpowers/specs/2026-12-14-etiquetas-gancho-design.md): una llamada a Claude por vídeo.
  {
    nombre: 'ver_ganchos',
    uso: 'mclips ganchos',
    descripcion:
      'Tipos de gancho de los vídeos de la competencia transcritos y de tus reels de los últimos 90 días (null = sin etiquetar), ' +
      'con sus vistas, cuántos faltan por etiquetar y el tope de llamadas por vez. Solo lee: no llama a Claude.',
    confirmacion: 'no',
    esquema: esquema(),
    cli: {},
    ejecutar: (api) => api.llamar('GET', '/api/ganchos'),
  },
  {
    nombre: 'etiquetar_ganchos',
    uso: 'mclips ganchos etiquetar [--confirmar si]',
    descripcion:
      'Pide a Claude (la sesión de la persona) el tipo de gancho de cada vídeo sin etiquetar: una llamada por vídeo, como mucho el tope. ' +
      'Sin confirmar solo dice cuántos vídeos y cuántas llamadas haría: enséñaselo a la persona y, solo si dice que sí, repite con ' +
      'confirmar. Con confirmar devuelve el trabajo para seguir su progreso.',
    confirmacion: 'si_gasta',
    esquema: esquema({ confirmar: { type: 'boolean', description: 'Solo si la persona ya dijo que sí a las llamadas (en el CLI, «si»).' } }),
    cli: { opciones: { '--confirmar': 'confirmar' } },
    ejecutar: async (api, a) => {
      if (siNo(a, 'confirmar')) return api.llamar('POST', '/api/ganchos/etiquetar');
      const r = (await api.llamar('GET', '/api/ganchos')) as { pendientes?: { total?: number }; tope?: number };
      const videos = r?.pendientes?.total ?? 0;
      const llamadas = Math.min(videos, r?.tope ?? videos);
      return {
        que_pasara: videos
          ? `Etiquetar ${llamadas} de ${videos} vídeos sin etiquetar: ${llamadas} llamadas a Claude con tu sesión (una por vídeo).`
          : 'No queda ningún vídeo sin etiquetar.',
        videos,
        llamadas,
        pendientes: r?.pendientes,
      };
    },
  },
  {
    nombre: 'sacar_jugo',
    uso: 'mclips jugo <clip> [--confirmar <token>]',
    descripcion:
      'Saca todo el jugo de un clip: textos para cada red, 3 guiones nuevos y la ficha de un carrusel, con la sesión de Claude de la persona (0 créditos). ' +
      'Sin token devuelve la vista previa con las llamadas que gastará; con el token_confirmacion de esa vista previa devuelve jugo_id y trabajo_id.',
    confirmacion: 'si_gasta',
    esquema: esquema({ clip_id: s('Id del clip.'), token_confirmacion: TOKEN_CARRUSEL }, ['clip_id']),
    cli: { posicionales: ['clip_id'], opciones: { '--confirmar': 'token_confirmacion' } },
    ejecutar: (api, a) => {
      const clip_id = id(a, 'clip_id');
      if (opcional(a, 'token_confirmacion') === undefined) return api.llamar('POST', '/api/jugo', { cuerpo: { clip_id } });
      return api.llamar('POST', '/api/jugo', { cuerpo: { clip_id, confirmar: true, token_confirmacion: token(a) } });
    },
  },
  {
    nombre: 'ver_jugo',
    uso: 'mclips jugo ver <id>',
    descripcion: 'Estado de un paquete del jugo (cada parte), con sus textos por red y sus guiones. Solo lee: no llama a Claude.',
    confirmacion: 'no',
    esquema: esquema({ jugo_id: s('Id del paquete del jugo.') }, ['jugo_id']),
    cli: { posicionales: ['jugo_id'] },
    ejecutar: (api, a) => api.llamar('GET', `/api/jugo/${id(a, 'jugo_id')}`),
  },
  // Competencia 18-dic (docs/superpowers/specs/2026-12-18-competencia-visual-y-clonar-edicion-design.md §7, §8).
  // Pasar un reel a contenido gasta 1 crédito solo si aún no tiene texto; clonar la edición, siempre 1.
  {
    nombre: 'texto_desde_competencia',
    uso: 'mclips competencia texto <video_competencia> [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Saca el texto de un reel de la competencia con la transcripción de ScrapeCreators, sin bajar el vídeo (1 crédito si aún no lo tiene; ' +
      'no usa Claude). Sin token devuelve la vista previa con el coste; con su token_confirmacion lo hace y dice de dónde salió el texto ' +
      '(transcripcion, o pie si el reel dura más de 2 minutos). Si ya tiene texto no gasta y lo hace sin token.',
    confirmacion: 'si_gasta',
    esquema: esquema({ video_competencia_id: VIDEO_COMPETENCIA, token_confirmacion: TOKEN_GASTO, confirmar_tope: CONFIRMAR_TOPE }, ['video_competencia_id']),
    cli: { posicionales: ['video_competencia_id'], opciones: OPCIONES_GASTO },
    ejecutar: (api, a) => contenidoCompetencia(api, a, 'texto'),
  },
  {
    nombre: 'gancho_desde_competencia',
    uso: 'mclips competencia gancho <video_competencia> [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Escribe un gancho para tu marca con el mismo molde que el de un reel de la competencia (tu tono y tu oferta, nunca sus cifras ni historias). ' +
      'Usa 1 llamada a Claude con tu sesión y, si el reel aún no tiene texto, 1 crédito de ScrapeCreators: entonces, sin token, devuelve la vista ' +
      'previa con el coste y hace falta su token_confirmacion. Devuelve gancho y tipo; no se guarda.',
    confirmacion: 'si_gasta',
    esquema: esquema({ video_competencia_id: VIDEO_COMPETENCIA, token_confirmacion: TOKEN_GASTO, confirmar_tope: CONFIRMAR_TOPE }, ['video_competencia_id']),
    cli: { posicionales: ['video_competencia_id'], opciones: OPCIONES_GASTO },
    ejecutar: (api, a) => contenidoCompetencia(api, a, 'gancho'),
  },
  {
    nombre: 'guion_desde_competencia',
    uso: 'mclips competencia guion <video_competencia> [--gancho "…"] [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Escribe un guion completo para tu marca a partir de un reel de la competencia: saca su estructura y escribe tu versión (2 llamadas a Claude ' +
      'con tu sesión y, si el reel aún no tiene texto, 1 crédito de ScrapeCreators: entonces, sin token, devuelve la vista previa con el coste). ' +
      'Con gancho, el guion empieza por esa frase. Devuelve el trabajo (al acabar, guion_id y estructura_id).',
    confirmacion: 'si_gasta',
    esquema: esquema(
      { video_competencia_id: VIDEO_COMPETENCIA, gancho: s('Primera frase del guion (opcional, 1 a 200 caracteres; p. ej. la de gancho_desde_competencia).'), token_confirmacion: TOKEN_GASTO, confirmar_tope: CONFIRMAR_TOPE },
      ['video_competencia_id'],
    ),
    cli: { posicionales: ['video_competencia_id'], opciones: { '--gancho': 'gancho', ...OPCIONES_GASTO } },
    ejecutar: (api, a) => contenidoCompetencia(api, a, 'guion'),
  },
  {
    nombre: 'clonar_edicion_competencia',
    uso: 'mclips competencia clonar <video_competencia> [--confirmar <token>] [--confirmar-tope si]',
    descripcion:
      'Crea un estilo de edición que copia cómo está editado un reel de la competencia, con los colores, la letra y el logo de tu marca ' +
      '(«Edición de @usuario», carpeta Viral). Gasta 1 crédito de ScrapeCreators y hasta 2 llamadas a Claude: sin token devuelve la vista previa ' +
      '(o ya_clonado con el estilo si ya se hizo); con su token_confirmacion encola el análisis y devuelve trabajo_id y estilo_id.',
    confirmacion: 'si_gasta',
    esquema: esquema({ video_competencia_id: VIDEO_COMPETENCIA, token_confirmacion: TOKEN_GASTO, confirmar_tope: CONFIRMAR_TOPE }, ['video_competencia_id']),
    cli: { posicionales: ['video_competencia_id'], opciones: OPCIONES_GASTO },
    ejecutar: async (api, a) => {
      const confirmarTope = siNo(a, 'confirmar_tope');
      const ruta = `/api/videos-competencia/${id(a, 'video_competencia_id')}/clonar`;
      if (opcional(a, 'token_confirmacion') === undefined) return api.llamar('POST', `${ruta}/vista-previa`);
      return api.llamar('POST', ruta, { cuerpo: cuerpoConfirmado(a, confirmarTope) });
    },
  },
];

const POR_NOMBRE = new Map(HERRAMIENTAS.map((h) => [h.nombre, h]));

export async function ejecutarHerramienta(nombre: string, args: Args, api: Api): Promise<unknown> {
  const h = POR_NOMBRE.get(nombre);
  if (!h) throw new ErrorMclips('herramienta_desconocida', `No existe la herramienta «${nombre}».`);
  return h.ejecutar(api, args && typeof args === 'object' ? args : {});
}
