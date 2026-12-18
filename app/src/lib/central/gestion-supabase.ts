// Cliente de la API de gestión de Supabase (https://api.supabase.com) con un token personal `sbp_…` (V2-FR-090).
// OAuth no vale: pide client_secret y el programa de partners. `fetch` inyectable: las pruebas y MCLIPS_SIMULAR=1 usan
// la API simulada de abajo (apiGestionSimulada) y nunca salen a internet.
// El token solo viaja en la cabecera Authorization: nunca se escribe en un error, un log ni una respuesta.
//
// Formas de las respuestas, de la referencia pública (supabase.com/docs/reference/api, leída el 15-dic):
// - POST /v1/projects/{ref}/database/query {query, read_only?} → 201 con las filas de la última sentencia (beta; el
//   esquema de la respuesta sale vacío en la documentación: que sea un array de filas está [sin comprobar]).
// - POST /v1/projects/{ref}/functions/deploy?slug=… multipart con `metadata` (JSON) y `file` (uno por archivo) → 201
//   {id, slug, name, status, version}. Los campos de `metadata` (entrypoint_path, name, verify_jwt) [sin comprobar].
// - GET /v1/projects/{ref}/api-keys → [{name, api_key, type: legacy|publishable|secret}].
// - GET /v1/projects/{ref}/secrets → [{name, value}] (value es un resumen, no el secreto) [sin comprobar].
// - POST /v1/projects/{ref}/secrets [{name, value}] → 201 (crea o reemplaza) [sin comprobar contra un proyecto real].
// - Permisos del token de grano fino: database_read|write, edge_functions_read|write, secrets_read|write,
//   api_gateway_keys_read (+ _secret_read). No hay endpoint para leerlos: se sondean con lecturas (403 = falta).

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const BASE_GESTION = "https://api.supabase.com";

/** Permisos que pide V2-FR-090 (lectura y escritura salvo api_keys, solo lectura). */
export const PERMISOS = ["database", "migrations", "edge_functions", "secrets", "api_keys"] as const;
export type Permiso = (typeof PERMISOS)[number];
export type Sobra = "organizacion" | "otros_proyectos";

export type CodigoGestion = "token_invalido" | "sin_permiso" | "sin_proyecto" | "demasiado_grande" | "sql" | "limite" | "red" | "otro";

export class ErrorGestion extends Error {
  readonly codigo: CodigoGestion;
  readonly status: number | null;
  constructor(codigo: CodigoGestion, mensaje: string, status: number | null = null) {
    super(mensaje);
    this.name = "ErrorGestion";
    this.codigo = codigo;
    this.status = status;
  }
}

export interface ArchivoFuncion {
  ruta: string;
  contenido: Buffer;
}

export interface ClaveApi {
  name: string;
  api_key: string | null;
  type?: string | null;
}

export interface ClienteGestion {
  /** 200 si el token ve el proyecto; lanza sin_proyecto (403/404) o token_invalido (401). */
  verProyecto(ref: string): Promise<void>;
  /** ¿El token tiene este permiso? Solo lecturas: 403 = no. */
  tienePermiso(ref: string, permiso: Permiso): Promise<boolean>;
  /** Lo que el token ve de más (organizaciones, otros proyectos). */
  sobrantes(ref: string): Promise<Sobra[]>;
  consulta<T = Record<string, unknown>>(ref: string, sql: string, soloLectura?: boolean): Promise<T[]>;
  desplegarFuncion(ref: string, slug: string, archivos: ArchivoFuncion[]): Promise<void>;
  claves(ref: string): Promise<ClaveApi[]>;
  secretos(ref: string): Promise<string[]>;
  /** Crea o reemplaza secretos de las funciones de Edge. El valor solo viaja en el cuerpo: nunca en un error ni un log. */
  guardarSecretos(ref: string, secretos: { name: string; value: string }[]): Promise<void>;
  /** GET /config/auth: ¿confirma Auth el email (mailer_autoconfirm = false) y tiene SMTP propio? */
  configAuth(ref: string): Promise<ConfigAuth>;
}

export interface ConfigAuth {
  mailer_autoconfirm: boolean;
  smtp_host: string | null;
}

const MAX_DETALLE = 300;

function tapar(texto: string, token: string): string {
  let t = texto;
  if (token.length >= 4) t = t.split(token).join("***");
  // Cualquier otro token personal que se cuele en un mensaje, también fuera.
  t = t.replace(/sbp_[A-Za-z0-9_]+/g, "sbp_***");
  return t.length > MAX_DETALLE ? `${t.slice(0, MAX_DETALLE)}…` : t;
}

function mensajeDe(cuerpo: unknown): string {
  if (cuerpo && typeof cuerpo === "object") {
    const o = cuerpo as { message?: unknown; error?: unknown; msg?: unknown };
    for (const v of [o.message, o.error, o.msg]) if (typeof v === "string" && v) return v;
  }
  return typeof cuerpo === "string" ? cuerpo : "";
}

const GRANDE = /too large|payload|exceed|maximum.*size|demasiado grande/i;

function errorDeStatus(status: number, detalle: string): ErrorGestion {
  if (status === 401) return new ErrorGestion("token_invalido", "La API de gestión no acepta el token.", status);
  if (status === 403) return new ErrorGestion("sin_permiso", detalle || "El token no tiene permiso para esto.", status);
  if (status === 404) return new ErrorGestion("sin_proyecto", detalle || "No existe ese proyecto o el token no lo ve.", status);
  if (status === 413 || (status === 400 && GRANDE.test(detalle))) return new ErrorGestion("demasiado_grande", detalle || "La consulta es demasiado grande.", status);
  if (status === 429) return new ErrorGestion("limite", "La API de gestión pide esperar (demasiadas peticiones).", status);
  if (status >= 400 && status < 500) return new ErrorGestion("sql", detalle || `Petición rechazada (${status}).`, status);
  return new ErrorGestion("otro", detalle || `La API de gestión respondió ${status}.`, status);
}

export function crearClienteGestion(o: { token: string; fetch?: Fetch; base?: string }): ClienteGestion {
  const base = (o.base ?? BASE_GESTION).replace(/\/$/, "");
  const f: Fetch = o.fetch ?? ((url, init) => fetch(url, init));

  async function pedir(metodo: string, ruta: string, cuerpo?: { json?: unknown; form?: FormData }): Promise<unknown> {
    const cabeceras: Record<string, string> = { Authorization: `Bearer ${o.token}`, Accept: "application/json" };
    let body: BodyInit | undefined;
    if (cuerpo?.json !== undefined) {
      cabeceras["Content-Type"] = "application/json";
      body = JSON.stringify(cuerpo.json);
    } else if (cuerpo?.form) body = cuerpo.form;
    let r: Response;
    try {
      r = await f(`${base}${ruta}`, { method: metodo, headers: cabeceras, body, signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      throw new ErrorGestion("red", tapar(`No pude hablar con la API de gestión: ${(e as Error)?.message ?? e}`, o.token));
    }
    const texto = await r.text();
    let datos: unknown = texto;
    try {
      datos = texto ? JSON.parse(texto) : null;
    } catch {
      /* texto sin JSON */
    }
    if (!r.ok) throw errorDeStatus(r.status, tapar(mensajeDe(datos), o.token));
    return datos;
  }

  const proyecto = (ref: string) => `/v1/projects/${encodeURIComponent(ref)}`;

  async function puedeLeer(ruta: string, cuerpo?: { json?: unknown }, metodo = "GET"): Promise<boolean> {
    try {
      await pedir(metodo, ruta, cuerpo);
      return true;
    } catch (e) {
      if (e instanceof ErrorGestion && e.codigo === "sin_permiso") return false;
      throw e;
    }
  }

  return {
    async verProyecto(ref) {
      try {
        await pedir("GET", proyecto(ref));
      } catch (e) {
        // Un token limitado a otro proyecto recibe 403 o 404 aquí: para la persona es lo mismo.
        if (e instanceof ErrorGestion && (e.codigo === "sin_permiso" || e.codigo === "sin_proyecto")) {
          throw new ErrorGestion("sin_proyecto", "El token no ve ese proyecto.", e.status);
        }
        throw e;
      }
    },
    async tienePermiso(ref, permiso) {
      switch (permiso) {
        case "database":
          return puedeLeer(`${proyecto(ref)}/database/query`, { json: { query: "select 1", read_only: true } }, "POST");
        case "migrations":
          return puedeLeer(`${proyecto(ref)}/database/migrations`);
        case "edge_functions":
          return puedeLeer(`${proyecto(ref)}/functions`);
        case "secrets":
          return puedeLeer(`${proyecto(ref)}/secrets`);
        case "api_keys":
          return puedeLeer(`${proyecto(ref)}/api-keys`);
      }
    },
    async sobrantes(ref) {
      const sobran: Sobra[] = [];
      const leer = async (ruta: string): Promise<unknown[]> => {
        try {
          const d = await pedir("GET", ruta);
          return Array.isArray(d) ? d : [];
        } catch (e) {
          if (e instanceof ErrorGestion && (e.codigo === "sin_permiso" || e.codigo === "sin_proyecto")) return [];
          throw e;
        }
      };
      if ((await leer("/v1/organizations")).length) sobran.push("organizacion");
      const proyectos = (await leer("/v1/projects")) as { id?: string; ref?: string }[];
      if (proyectos.some((p) => (p.ref ?? p.id) !== ref)) sobran.push("otros_proyectos");
      return sobran;
    },
    async consulta<T>(ref: string, sql: string, soloLectura = false) {
      const d = await pedir("POST", `${proyecto(ref)}/database/query`, { json: soloLectura ? { query: sql, read_only: true } : { query: sql } });
      return (Array.isArray(d) ? d : []) as T[];
    },
    async desplegarFuncion(ref, slug, archivos) {
      const form = new FormData();
      form.append("metadata", JSON.stringify({ name: slug, entrypoint_path: "index.ts", verify_jwt: false }));
      for (const a of archivos) form.append("file", new Blob([new Uint8Array(a.contenido)], { type: "application/typescript" }), a.ruta);
      await pedir("POST", `${proyecto(ref)}/functions/deploy?slug=${encodeURIComponent(slug)}`, { form });
    },
    async claves(ref) {
      const d = await pedir("GET", `${proyecto(ref)}/api-keys`);
      return (Array.isArray(d) ? d : []) as ClaveApi[];
    },
    async secretos(ref) {
      const d = await pedir("GET", `${proyecto(ref)}/secrets`);
      return (Array.isArray(d) ? d : []).map((s) => String((s as { name?: unknown }).name ?? "")).filter(Boolean);
    },
    async configAuth(ref) {
      const d = (await pedir("GET", `${proyecto(ref)}/config/auth`)) as Record<string, unknown> | null;
      const host = d?.smtp_host;
      // Sin el dato, se toma lo peor: sin confirmación.
      return { mailer_autoconfirm: d?.mailer_autoconfirm !== false, smtp_host: typeof host === "string" && host.trim() ? host : null };
    },
    async guardarSecretos(ref, secretos) {
      try {
        await pedir("POST", `${proyecto(ref)}/secrets`, { json: secretos });
      } catch (e) {
        if (!(e instanceof ErrorGestion)) throw e;
        let m = e.message;
        for (const x of secretos) if (x.value.length >= 4) m = m.split(x.value).join("***");
        throw new ErrorGestion(e.codigo, m, e.status);
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// API de gestión SIMULADA: un proyecto en memoria que entiende justo las consultas que manda servidor.ts.
// La usan las pruebas y la app con MCLIPS_SIMULAR=1. Para probar contra Postgres de verdad, `ejecutarSql`.

export interface OpcionesSimulada {
  ref: string;
  token: string;
  faltan?: Permiso[];
  /** El token ve también la organización y otros proyectos. */
  sobra?: boolean;
  /** Consultas más grandes que esto (bytes) → 400 «Query is too large» [mensaje inventado]. */
  limiteBytes?: number;
  /** Si está, cada consulta va a Postgres de verdad (p. ej. el Supabase local) y devuelve sus filas. */
  ejecutarSql?: (sql: string) => Promise<{ filas: unknown[] } | { error: string }>;
}

export interface EstadoSimulado {
  sql: string[];
  versiones: Map<string, { tipo: string; huella: string }>;
  hayTabla: boolean;
  desplegadas: Map<string, { archivos: string[]; veces: number }>;
  secretos: Set<string>;
  /** Valor de cada secreto guardado con POST /secrets (solo en la simulación, para las pruebas). */
  valoresSecretos: Map<string, string>;
  /** Lo que fijó `select public.fijar_destino_metricas(url, clave)` en Vault (null = nada). */
  destinoMetricas: { url: string; clave: string } | null;
  anon: string;
  /** El proyecto ya tiene personas (alguien se registró antes): no hace falta «primera cuenta». */
  hayPersonas: boolean;
  /** Lo que da GET /config/auth (null = el token no puede leerlo: 403). Por defecto, con confirmación y SMTP. */
  auth: ConfigAuth | null;
}

export interface ApiSimulada {
  fetch: Fetch;
  estado: EstadoSimulado;
  /** Las llamadas que cambian algo en el proyecto (consultas que no son de lectura y despliegues). */
  escrituras(): string[];
}

/** Comprobación de lectura de servidor.ts: ¿hay ya destino de metricas-hora en Vault? */
export const SQL_HAY_DESTINO = "select exists (select 1 from vault.secrets where name = 'metricas_hora_clave') as hay";
const FIJAR_DESTINO = /select public\.fijar_destino_metricas\('([^']*)', '([^']*)'\)/;

const INSERTAR_VERSION = /insert into public\.version_esquema \(nombre, tipo, huella\) values \('([^']*)', '(migracion|funcion)', '([^']*)'\)/g;

function respuesta(status: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });
}

function esLectura(sql: string): boolean {
  const s = sql.trim().toLowerCase();
  return s === "select 1" || s.startsWith("select to_regclass(") || s.startsWith(SQL_HAY_DESTINO) || s.startsWith("select exists (select 1 from public.persona)") || s.startsWith("select nombre, tipo, huella from public.version_esquema");
}

export function apiGestionSimulada(o: OpcionesSimulada): ApiSimulada {
  const estado: EstadoSimulado = {
    sql: [],
    versiones: new Map(),
    hayTabla: false,
    desplegadas: new Map(),
    secretos: new Set(),
    valoresSecretos: new Map(),
    destinoMetricas: null,
    anon: `eyJhbGciOiJIUzI1NiJ9.anon-simulada-${o.ref}.firma`,
    hayPersonas: false,
    auth: { mailer_autoconfirm: false, smtp_host: "smtp.simulado.local" },
  };
  const escrituras: string[] = [];
  const falta = (p: Permiso) => (o.faltan ?? []).includes(p);
  const PROHIBIDO = { message: "Your access token does not have the required permission" }; // [inventado]

  async function consulta(sql: string, soloLectura: boolean): Promise<Response> {
    if (o.limiteBytes && Buffer.byteLength(sql) > o.limiteBytes) return respuesta(400, { message: "Query is too large" });
    if (!soloLectura && !esLectura(sql)) escrituras.push(`query:${sql.slice(0, 60)}`);
    if (o.ejecutarSql) {
      const r = await o.ejecutarSql(sql);
      if ("error" in r) return respuesta(400, { message: r.error });
      if (!esLectura(sql)) estado.sql.push(sql);
      return respuesta(201, r.filas);
    }
    const s = sql.trim();
    if (s === "select 1") return respuesta(201, [{ "?column?": 1 }]);
    if (s.startsWith("select to_regclass(")) return respuesta(201, [{ hay: estado.hayTabla }]);
    if (s.startsWith("select exists (select 1 from public.persona)")) return respuesta(201, [{ hay: estado.hayPersonas }]);
    if (s.startsWith(SQL_HAY_DESTINO)) return respuesta(201, [{ hay: estado.destinoMetricas !== null }]);
    if (s.startsWith("select nombre, tipo, huella from public.version_esquema")) {
      if (!estado.hayTabla) return respuesta(400, { message: 'relation "public.version_esquema" does not exist' });
      return respuesta(201, [...estado.versiones].map(([nombre, v]) => ({ nombre, ...v })));
    }
    const fallo = /select falla\(/.exec(s);
    if (fallo) return respuesta(400, { message: `ERROR: function falla(unknown) does not exist: ${s.slice(0, 120)}` });
    estado.sql.push(sql);
    if (/create table if not exists public\.version_esquema/.test(s)) estado.hayTabla = true;
    const destino = FIJAR_DESTINO.exec(s);
    if (destino) estado.destinoMetricas = { url: destino[1], clave: destino[2] };
    for (const m of s.matchAll(INSERTAR_VERSION)) estado.versiones.set(m[1], { tipo: m[2], huella: m[3] });
    return respuesta(201, []);
  }

  const f: Fetch = async (url, init) => {
    const u = new URL(url);
    const metodo = (init?.method ?? "GET").toUpperCase();
    const auth = new Headers(init?.headers).get("authorization");
    if (auth !== `Bearer ${o.token}`) return respuesta(401, { message: "Unauthorized" });
    const ruta = u.pathname;
    if (ruta === "/v1/organizations") return respuesta(200, o.sobra ? [{ id: "org", name: "Agencia" }] : []);
    if (ruta === "/v1/projects") return respuesta(200, o.sobra ? [{ id: o.ref }, { id: "otroproyectootroproy" }] : [{ id: o.ref }]);
    const m = /^\/v1\/projects\/([^/]+)(\/.*)?$/.exec(ruta);
    if (!m) return respuesta(404, { message: "Not found" });
    if (m[1] !== o.ref) return respuesta(403, { message: "You do not have permission to access this project" });
    const resto = m[2] ?? "";
    if (resto === "" && metodo === "GET") return respuesta(200, { id: o.ref, ref: o.ref, name: "Agencia", status: "ACTIVE_HEALTHY" });
    if (resto === "/database/query" && metodo === "POST") {
      if (falta("database")) return respuesta(403, PROHIBIDO);
      const cuerpo = JSON.parse(String(init?.body ?? "{}")) as { query?: string; read_only?: boolean };
      return consulta(String(cuerpo.query ?? ""), cuerpo.read_only === true);
    }
    if (resto === "/database/migrations" && metodo === "GET") return falta("migrations") ? respuesta(403, PROHIBIDO) : respuesta(200, []);
    if (resto === "/functions" && metodo === "GET") {
      return falta("edge_functions") ? respuesta(403, PROHIBIDO) : respuesta(200, [...estado.desplegadas.keys()].map((slug) => ({ slug, status: "ACTIVE" })));
    }
    if (resto === "/functions/deploy" && metodo === "POST") {
      if (falta("edge_functions")) return respuesta(403, PROHIBIDO);
      const slug = u.searchParams.get("slug") ?? "";
      const form = init?.body as FormData;
      const archivos = form.getAll("file").map((x) => (x as File).name);
      const antes = estado.desplegadas.get(slug);
      estado.desplegadas.set(slug, { archivos, veces: (antes?.veces ?? 0) + 1 });
      escrituras.push(`deploy:${slug}`);
      return respuesta(201, { id: slug, slug, name: slug, status: "ACTIVE", version: (antes?.veces ?? 0) + 1 });
    }
    if (resto === "/secrets" && metodo === "GET") {
      return falta("secrets") ? respuesta(403, PROHIBIDO) : respuesta(200, [...estado.secretos].map((name) => ({ name, value: "resumen" })));
    }
    if (resto === "/secrets" && metodo === "POST") {
      if (falta("secrets")) return respuesta(403, PROHIBIDO);
      const lista = JSON.parse(String(init?.body ?? "[]")) as { name?: string; value?: string }[];
      for (const x of lista) {
        estado.secretos.add(String(x.name));
        estado.valoresSecretos.set(String(x.name), String(x.value));
      }
      escrituras.push(`secrets:${lista.map((x) => x.name).join(",")}`);
      return respuesta(201, {});
    }
    if (resto === "/config/auth" && metodo === "GET") return estado.auth ? respuesta(200, estado.auth) : respuesta(403, PROHIBIDO);
    if (resto === "/api-keys" && metodo === "GET") {
      if (falta("api_keys")) return respuesta(403, PROHIBIDO);
      return respuesta(200, [
        { name: "anon", api_key: estado.anon, type: "legacy" },
        { name: "service_role", api_key: null, type: "legacy" },
      ]);
    }
    return respuesta(404, { message: "Not found" });
  };

  return { fetch: f, estado, escrituras: () => [...escrituras] };
}
