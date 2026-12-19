// Transporte común de los clientes externos (contracts/integraciones.md).
// - Una sola llamada por petición: NUNCA reintenta solo (FR-028b).
// - Con MCLIPS_SIMULAR=1 responde con respuestas grabadas y no sale a internet.
// - La clave solo viaja en la cabecera; nunca se escribe en un error ni en un log.

export interface Grabada {
  /** De dónde sale la respuesta (documentación, prueba real con fecha, inventada para un caso de error). */
  _origen: string;
  status: number;
  cuerpo: unknown;
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class ErrorIntegracion extends Error {
  readonly servicio: string;
  readonly codigo: string;
  readonly status: number | null;
  /** Extracto (ya sin la clave) de lo que respondió el servicio, para error_app. */
  readonly detalle: string | null;
  /** Regla 41: el mismo mensaje en inglés, si el cliente lo da. */
  readonly mensaje_en?: string;

  constructor(servicio: string, codigo: string, mensaje: string, status: number | null = null, detalle: string | null = null, mensaje_en?: string) {
    super(mensaje);
    this.name = 'ErrorIntegracion';
    this.servicio = servicio;
    this.codigo = codigo;
    this.status = status;
    this.detalle = detalle;
    this.mensaje_en = mensaje_en;
  }
}

export function simulandoPorEntorno(): boolean {
  return process.env.MCLIPS_SIMULAR === '1';
}

export interface Peticion {
  metodo: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Ruta dentro de la base del servicio (p. ej. /v1/posts). */
  ruta?: string;
  /** URL completa fuera del servicio (p. ej. la URL firmada del almacén). No lleva la clave. */
  urlExterna?: string;
  /** Clave de la respuesta grabada cuando la URL es externa. */
  claveGrabada?: string;
  query?: Record<string, string | number | undefined>;
  json?: unknown;
  binario?: { datos: Uint8Array; tipo: string };
  cabeceras?: Record<string, string>;
}

export interface Respuesta {
  status: number;
  cuerpo: unknown;
}

export interface OpcionesTransporte {
  servicio: string;
  /** Nombre que ve la persona en los mensajes («Zernio», «ScrapeCreators»). */
  nombre: string;
  base: string;
  /** Cabeceras de autenticación a partir de la clave. */
  autenticar: (clave: string) => Record<string, string>;
  clave: () => string | undefined;
  grabadas: Record<string, Grabada>;
  fetch?: Fetch;
  simular?: boolean;
  /** Tiempo máximo de cada petición (por defecto 2 min; las subidas de archivos, 15 min). */
  tiempoMaximoMs?: number;
  /** Traduce un status de error (y su cuerpo) a código y mensaje en español; en inglés, si lo hay. */
  traducirError: (status: number, cuerpo: unknown) => { codigo: string; mensaje: string; mensaje_en?: string };
}

const MAX_DETALLE = 300;

function tapar(texto: string, clave: string | undefined): string {
  let t = texto;
  if (clave && clave.length >= 4) t = t.split(clave).join('***');
  return t.length > MAX_DETALLE ? `${t.slice(0, MAX_DETALLE)}…` : t;
}

export function crearTransporte(o: OpcionesTransporte) {
  const simular = o.simular ?? simulandoPorEntorno();

  return async function peticion(p: Peticion): Promise<Respuesta> {
    const claveGrabada = p.claveGrabada ?? `${p.metodo} ${p.ruta}`;
    let status: number;
    let cuerpo: unknown;
    let clave: string | undefined;

    if (simular) {
      const g = o.grabadas[claveGrabada];
      if (!g) throw new ErrorIntegracion(o.servicio, 'sin_grabada', `Modo simulado: no hay respuesta grabada de ${o.nombre} para «${claveGrabada}».`);
      status = g.status;
      cuerpo = structuredClone(g.cuerpo);
    } else {
      const cabeceras: Record<string, string> = { ...(p.cabeceras ?? {}) };
      let url: string;
      if (p.urlExterna) {
        url = p.urlExterna; // almacén firmado: nunca se le manda la clave del servicio
      } else {
        clave = o.clave()?.trim();
        if (!clave) throw new ErrorIntegracion(o.servicio, 'sin_clave', `Falta la clave de ${o.nombre}. Configúrala en Ajustes → Conexiones.`);
        Object.assign(cabeceras, o.autenticar(clave));
        const u = new URL(o.base + p.ruta);
        for (const [k, v] of Object.entries(p.query ?? {})) if (v !== undefined && v !== '') u.searchParams.set(k, String(v));
        url = u.href;
      }
      let body: BodyInit | undefined;
      if (p.json !== undefined) {
        cabeceras['Content-Type'] = 'application/json';
        body = JSON.stringify(p.json);
      } else if (p.binario) {
        cabeceras['Content-Type'] = p.binario.tipo;
        body = p.binario.datos as unknown as BodyInit;
      }
      const f = o.fetch ?? (globalThis.fetch as Fetch);
      let r: Response;
      const limite = p.binario ? Math.max(o.tiempoMaximoMs ?? 0, 15 * 60_000) : (o.tiempoMaximoMs ?? 120_000);
      try {
        r = await f(url, { method: p.metodo, headers: cabeceras, body, signal: AbortSignal.timeout(limite) });
      } catch (e) {
        if ((e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError') {
          throw new ErrorIntegracion(o.servicio, 'sin_respuesta', `${o.nombre} no ha respondido a tiempo. No sé si recibió la petición.`);
        }
        throw new ErrorIntegracion(o.servicio, 'sin_conexion', `Sin conexión a internet: no se pudo conectar con ${o.nombre}. Revisa la conexión y pulsa Reintentar.`);
      }
      status = r.status;
      const texto = await r.text();
      try {
        cuerpo = texto ? JSON.parse(texto) : null;
      } catch {
        cuerpo = texto;
      }
    }

    if (status < 200 || status > 299) {
      const { codigo, mensaje, mensaje_en } = o.traducirError(status, cuerpo);
      const detalle = cuerpo == null ? null : tapar(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), clave);
      throw new ErrorIntegracion(o.servicio, codigo, mensaje, status, detalle, mensaje_en);
    }
    return { status, cuerpo };
  };
}

/** Errores HTTP comunes; cada cliente añade los suyos. */
export function errorComun(nombre: string, status: number): { codigo: string; mensaje: string } {
  if (status === 401) return { codigo: 'clave_invalida', mensaje: `${nombre} no acepta la clave. Revísala en Ajustes → Conexiones.` };
  if (status === 403) return { codigo: 'sin_permiso', mensaje: `${nombre} no da permiso para esta acción con esta clave.` };
  if (status === 404) return { codigo: 'no_encontrado', mensaje: `${nombre} no encuentra lo que se ha pedido.` };
  if (status === 429) return { codigo: 'demasiadas_peticiones', mensaje: `${nombre} pide esperar: demasiadas peticiones seguidas. Prueba en un minuto.` };
  if (status >= 500) return { codigo: 'servicio_caido', mensaje: `${nombre} está fallando ahora mismo (error ${status}). Prueba más tarde.` };
  return { codigo: 'error_servicio', mensaje: `${nombre} rechazó la petición (error ${status}).` };
}
