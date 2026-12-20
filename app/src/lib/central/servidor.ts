// F1b · servidor de la agencia (V2-FR-090–095): cada agencia prepara su propio Supabase desde Ajustes con un token
// personal (`sbp_…`) y la API de gestión. Aquí: comprobar el token, la vista previa, «Preparar» / «Actualizar mi
// Supabase» y lo que se guarda en este equipo (URL, `anon` y el token SOLO cifrado con la clave maestra del llavero).
import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { ErrorApiLocal } from "../api";
import { cifrar, descifrar, claveMaestra } from "../cifrado";
import { ARCHIVO_SERVIDOR, leerServidorGuardado, rutaServidorGuardado, type ServidorGuardado } from "./config";
import { createClient } from "@supabase/supabase-js";
import {
  apiGestionSimulada,
  crearClienteGestion,
  ErrorGestion,
  PERMISOS,
  SQL_HAY_DESTINO,
  type ApiSimulada,
  type ArchivoFuncion,
  type ClienteGestion,
  type ConfigAuth,
  type Permiso,
  type Sobra,
} from "./gestion-supabase";

export { ARCHIVO_SERVIDOR };

// ---------------------------------------------------------------------------------------------------------------
// Paquete: lo que la app lleva dentro (central/supabase/migrations y functions).

export interface MigracionPaquete {
  nombre: string;
  sql: string;
  huella: string;
}
export interface FuncionPaquete {
  slug: string;
  carpeta: string;
  rutas: string[];
  huella: string;
}
export interface Paquete {
  migraciones: MigracionPaquete[];
  funciones: FuncionPaquete[];
}

const PATRON_MIGRACION = /^\d{14}_[a-z0-9_]+\.sql$/i;
const ES_PRUEBA = /(_test|\.test)\.(ts|js)$/;
// El deno.json de una función solo sirve a sus pruebas (mcp: `@/` → app/src, que no existe en el servidor).
const NO_SE_SUBE = /^deno\.jsonc?$/;

const sha256 = (datos: string | Buffer) => createHash("sha256").update(datos).digest("hex");

function archivosDe(carpeta: string, base = carpeta): string[] {
  const salida: string[] = [];
  for (const e of fs.readdirSync(carpeta, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name.startsWith(".")) continue;
    const ruta = path.join(carpeta, e.name);
    if (e.isDirectory()) salida.push(...archivosDe(ruta, base));
    else if (e.isFile() && !ES_PRUEBA.test(e.name) && !NO_SE_SUBE.test(e.name)) salida.push(path.relative(base, ruta).split(path.sep).join("/"));
  }
  return salida;
}

/** Lee `<supabase>/migrations` (ordenadas por nombre) y `<supabase>/functions/<slug>` (sin las de `_` ni las pruebas). */
export function leerPaquete(carpetaSupabase: string): Paquete {
  const carpetaMig = path.join(carpetaSupabase, "migrations");
  const migraciones = fs
    .readdirSync(carpetaMig)
    .filter((f) => PATRON_MIGRACION.test(f))
    .sort()
    .map((nombre) => {
      const sql = fs.readFileSync(path.join(carpetaMig, nombre), "utf8");
      return { nombre, sql, huella: sha256(sql) };
    });
  const carpetaFn = path.join(carpetaSupabase, "functions");
  const funciones: FuncionPaquete[] = [];
  if (fs.existsSync(carpetaFn)) {
    for (const e of fs.readdirSync(carpetaFn, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || e.name.startsWith("_") || e.name.startsWith(".")) continue;
      const carpeta = path.join(carpetaFn, e.name);
      const rutas = archivosDe(carpeta);
      if (!rutas.includes("index.ts")) continue;
      const huella = sha256(rutas.map((r) => `${r}\n${sha256(fs.readFileSync(path.join(carpeta, r)))}`).join("\n"));
      funciones.push({ slug: e.name, carpeta, rutas, huella });
    }
  }
  return { migraciones, funciones };
}

/** La última migración del paquete (la versión de esquema que pide la app), sin leer los archivos. */
export function versionPaquete(carpetaSupabase: string): string | null {
  return fs.readdirSync(path.join(carpetaSupabase, "migrations")).filter((f) => PATRON_MIGRACION.test(f)).sort().at(-1) ?? null;
}

/** `central/supabase` del repo: MCLIPS_CENTRAL_PAQUETE o, si no, subiendo desde la carpeta de trabajo. */
export function carpetaPaquete(desde = process.cwd()): string {
  if (process.env.MCLIPS_CENTRAL_PAQUETE) return process.env.MCLIPS_CENTRAL_PAQUETE;
  let dir = path.resolve(desde);
  for (let i = 0; i < 8; i++) {
    const candidata = path.join(dir, "central", "supabase");
    if (fs.existsSync(path.join(candidata, "migrations"))) return candidata;
    const arriba = path.dirname(dir);
    if (arriba === dir) break;
    dir = arriba;
  }
  throw new ErrorApiLocal("servidor_sin_paquete", "No encuentro las migraciones del central dentro de la app.", 500, {
    mensaje_en: "I can't find the central server migrations inside the app.",
  });
}

// ---------------------------------------------------------------------------------------------------------------
// SQL troceado: por sentencias, sin partir comillas, $etiqueta$ ni comentarios.

function fines(sql: string): number[] {
  const cortes: number[] = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const sig = sql[i + 1];
    if (c === "-" && sig === "-") {
      const fin = sql.indexOf("\n", i);
      i = fin === -1 ? sql.length : fin + 1;
    } else if (c === "/" && sig === "*") {
      const fin = sql.indexOf("*/", i + 2);
      i = fin === -1 ? sql.length : fin + 2;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length && !(sql[j] === c && sql[j + 1] !== c)) j += sql[j] === c ? 2 : 1;
      i = j + 1;
    } else if (c === "$") {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      if (m) {
        const fin = sql.indexOf(m[0], i + m[0].length);
        i = fin === -1 ? sql.length : fin + m[0].length;
      } else i++;
    } else if (c === ";") {
      cortes.push(i + 1);
      i++;
    } else i++;
  }
  return cortes;
}

/** Parte `sql` en trozos de sentencias enteras de hasta `maxBytes` (una sentencia mayor va sola). Juntos dan el original. */
export function trocearSql(sql: string, maxBytes: number): string[] {
  const sentencias: string[] = [];
  let desde = 0;
  for (const corte of fines(sql)) {
    sentencias.push(sql.slice(desde, corte));
    desde = corte;
  }
  if (desde < sql.length) sentencias.push(sql.slice(desde));
  const trozos: string[] = [];
  let actual = "";
  for (const s of sentencias) {
    if (actual && Buffer.byteLength(actual + s) > maxBytes) {
      trozos.push(actual);
      actual = "";
    }
    actual += s;
  }
  if (actual) trozos.push(actual);
  return trozos;
}

// ---------------------------------------------------------------------------------------------------------------
// Comprobaciones y textos de error (los mensajes nunca llevan el token).

export const NOMBRE_PERMISO: Record<Permiso, { es: string; en: string }> = {
  database: { es: "Database (lectura y escritura)", en: "Database (read and write)" },
  migrations: { es: "Migrations (lectura y escritura)", en: "Migrations (read and write)" },
  edge_functions: { es: "Edge Functions (lectura y escritura)", en: "Edge Functions (read and write)" },
  secrets: { es: "Edge function secrets (lectura y escritura)", en: "Edge function secrets (read and write)" },
  api_keys: { es: "API keys y API key secrets (solo lectura)", en: "API keys and API key secrets (read only)" },
};

const REF = /^[a-z]{20}$/;
const TOKEN = /^sbp_[A-Za-z0-9_]{20,}$/;

/** Formato del token y de la referencia, antes de llamar a nada. */
export function validarDatosServidor(token: unknown, ref: unknown): { token: string; ref: string } {
  const t = typeof token === "string" ? token.trim() : "";
  const r = typeof ref === "string" ? ref.trim() : "";
  if (!TOKEN.test(t)) {
    throw new ErrorApiLocal("datos_invalidos", "El token tiene que ser un token personal de Supabase (empieza por sbp_).", 400, {
      mensaje_en: "The token must be a Supabase personal access token (it starts with sbp_).",
      campo: "token",
    });
  }
  if (!REF.test(r)) {
    throw new ErrorApiLocal("datos_invalidos", "La referencia del proyecto son 20 letras minúsculas (está en la URL del panel de Supabase).", 400, {
      mensaje_en: "The project reference is 20 lowercase letters (it's in the Supabase dashboard URL).",
      campo: "ref",
    });
  }
  return { token: t, ref: r };
}

function traducir(e: unknown, permiso: Permiso | null, que: { es: string; en: string }): never {
  if (!(e instanceof ErrorGestion)) throw e;
  switch (e.codigo) {
    case "token_invalido":
      throw new ErrorApiLocal("servidor_token_invalido", "Supabase no acepta el token. Créalo de nuevo y pégalo otra vez.", 400, {
        mensaje_en: "Supabase doesn't accept the token. Create it again and paste it.",
      });
    case "sin_proyecto":
      throw new ErrorApiLocal("servidor_otro_proyecto", "El token no ve ese proyecto: ¿es de otro proyecto o está mal la referencia?", 400, {
        mensaje_en: "The token can't see that project: is it for another project, or is the reference wrong?",
      });
    case "sin_permiso":
      if (permiso) {
        throw new ErrorApiLocal("servidor_sin_permiso", `Al token le falta el permiso «${NOMBRE_PERMISO[permiso].es}».`, 400, {
          mensaje_en: `The token is missing the "${NOMBRE_PERMISO[permiso].en}" permission.`,
        });
      }
      break;
    case "limite":
      throw new ErrorApiLocal("servidor_limite", "Supabase pide esperar un poco. Vuelve a intentarlo en un minuto.", 429, {
        mensaje_en: "Supabase asks to wait a bit. Try again in a minute.",
      });
    case "red":
      throw new ErrorApiLocal("servidor_sin_red", "No puedo hablar con Supabase. Comprueba la conexión.", 503, {
        mensaje_en: "I can't reach Supabase. Check the connection.",
      });
  }
  throw new ErrorApiLocal("servidor_fallo", `${que.es}: ${e.message}`, 502, { mensaje_en: `${que.en}: ${e.message}` });
}

/**
 * V2-FR-091: los permisos de escritura no se pueden sondear sin cambiar algo en el proyecto (solo hay lecturas inocuas).
 * Los que no faltan ya se comprobarán al preparar; la pantalla lo dice en vez de darlos por buenos.
 */
export function escrituraSinComprobar(faltan: Permiso[]): Permiso[] {
  return (["database", "migrations", "edge_functions", "secrets"] as const).filter((p) => !faltan.includes(p));
}

export interface ResultadoToken {
  faltan: Permiso[];
  sobran: Sobra[];
}

/** V2-FR-091: el token ve el proyecto y tiene los permisos (dice cuáles faltan o sobran). Solo lecturas. */
export async function comprobarToken(c: ClienteGestion, ref: string): Promise<ResultadoToken> {
  const que = { es: "No pude comprobar el token", en: "I couldn't check the token" };
  try {
    await c.verProyecto(ref);
  } catch (e) {
    traducir(e, null, que);
  }
  const faltan: Permiso[] = [];
  for (const p of PERMISOS) {
    try {
      if (!(await c.tienePermiso(ref, p))) faltan.push(p);
    } catch (e) {
      traducir(e, p, que);
    }
  }
  let sobran: Sobra[] = [];
  try {
    sobran = await c.sobrantes(ref);
  } catch (e) {
    traducir(e, null, que);
  }
  return { faltan, sobran };
}

// ---------------------------------------------------------------------------------------------------------------
// Versión del esquema en el propio proyecto (tabla public.version_esquema, migración 20261216007100).

/** Mismo DDL que la migración 20261216007100: se manda antes de la primera migración. Repetirlo no cambia nada. */
export const SQL_VERSION_ESQUEMA = `create table if not exists public.version_esquema (
  nombre text primary key,
  tipo text not null check (tipo in ('migracion', 'funcion')),
  huella text not null,
  aplicada_en timestamptz not null default now()
);
alter table public.version_esquema enable row level security;
revoke all on public.version_esquema from anon, authenticated;`;

const comilla = (s: string) => `'${s.replace(/'/g, "''")}'`;

function sqlApuntar(nombre: string, tipo: "migracion" | "funcion", huella: string): string {
  return `insert into public.version_esquema (nombre, tipo, huella) values (${comilla(nombre)}, '${tipo}', ${comilla(huella)}) on conflict (nombre) do update set huella = excluded.huella, aplicada_en = now();`;
}

interface Remoto {
  hayTabla: boolean;
  versiones: Map<string, string>;
}

async function leerRemoto(c: ClienteGestion, ref: string): Promise<Remoto> {
  const hay = await c.consulta<{ hay: boolean }>(ref, "select to_regclass('public.version_esquema') is not null as hay", true);
  const versiones = new Map<string, string>();
  if (!hay[0]?.hay) return { hayTabla: false, versiones };
  for (const f of await c.consulta<{ nombre: string; tipo: string; huella: string }>(ref, "select nombre, tipo, huella from public.version_esquema order by nombre", true)) {
    versiones.set(f.nombre, f.huella);
  }
  return { hayTabla: true, versiones };
}

const claveFuncion = (slug: string) => `funcion:${slug}`;

function pendientes(p: Paquete, r: Remoto) {
  return {
    migraciones: p.migraciones.filter((m) => !r.versiones.has(m.nombre)),
    funciones: p.funciones.filter((f) => r.versiones.get(claveFuncion(f.slug)) !== f.huella),
  };
}

function sinComentarios(sql: string): string {
  return sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
}

function todos(sql: string, patron: RegExp, dar: (m: RegExpMatchArray) => string): string[] {
  return [...sinComentarios(sql).matchAll(patron)].map(dar);
}

const unicos = (xs: string[]) => [...new Set(xs)];

// ---------------------------------------------------------------------------------------------------------------
// Lectura horaria (metricas-hora): pg_cron la llama con la clave guardada en Vault (fijar_destino_metricas) y la
// función la acepta si coincide con su secreto METRICAS_HORA_CLAVE. Preparar deja los dos con la misma clave.

export const SECRETO_METRICAS = "METRICAS_HORA_CLAVE";
const FUNCION_METRICAS = "metricas-hora";

/** Dirección por defecto de la función. Un proyecto con dominio propio usaría otra [sin comprobar con uno real]. */
export const destinoMetricas = (ref: string) => `https://${ref}.supabase.co/functions/v1/${FUNCION_METRICAS}`;

/** Lo que la vista previa no puede saber sin un proyecto real (la pantalla lo enseña). */
export const METRICAS_SIN_COMPROBAR = ["dominio", "api_secretos", "vault"] as const;

export interface LecturaHoraria {
  destino: string;
  secreto: string;
  pendiente: boolean;
  sin_comprobar: (typeof METRICAS_SIN_COMPROBAR)[number][];
}

function llevaLecturaHoraria(p: Paquete): boolean {
  return p.funciones.some((f) => f.slug === FUNCION_METRICAS) && p.migraciones.some((m) => /function\s+public\.fijar_destino_metricas\b/.test(m.sql));
}

/** ¿Ya hay destino en Vault? Si Vault o la tabla aún no existen, no lo hay. */
async function hayDestinoMetricas(c: ClienteGestion, ref: string): Promise<boolean> {
  try {
    const f = await c.consulta<{ hay: boolean }>(ref, SQL_HAY_DESTINO, true);
    return f[0]?.hay === true;
  } catch (e) {
    if (e instanceof ErrorGestion && e.codigo === "sql") return false;
    throw e;
  }
}

export interface VistaPrevia {
  version_actual: string | null;
  version_app: string | null;
  migraciones_pendientes: string[];
  funciones_edge: string[];
  tablas: string[];
  politicas: string[];
  funciones_sql: string[];
  cron: string[];
  secretos: string[];
  /** null si el paquete no trae metricas-hora. */
  lectura_horaria: LecturaHoraria | null;
  al_dia: boolean;
}

function versionActual(r: Remoto): string | null {
  const nombres = [...r.versiones.keys()].filter((n) => !n.startsWith("funcion:")).sort();
  return nombres.at(-1) ?? null;
}

/** V2-FR-092/095: lo que «Preparar» o «Actualizar» haría, sin cambiar nada en el proyecto. */
export async function vistaPrevia(c: ClienteGestion, ref: string, p: Paquete): Promise<VistaPrevia> {
  const que = { es: "No pude leer el proyecto", en: "I couldn't read the project" };
  let r: Remoto;
  let secretos: string[];
  try {
    r = await leerRemoto(c, ref);
  } catch (e) {
    traducir(e, "database", que);
  }
  try {
    secretos = await c.secretos(ref);
  } catch (e) {
    traducir(e, "secrets", que);
  }
  let lectura_horaria: LecturaHoraria | null = null;
  if (llevaLecturaHoraria(p)) {
    let hay: boolean;
    try {
      hay = secretos.includes(SECRETO_METRICAS) && (await hayDestinoMetricas(c, ref));
    } catch (e) {
      traducir(e, "database", que);
    }
    lectura_horaria = { destino: destinoMetricas(ref), secreto: SECRETO_METRICAS, pendiente: !hay, sin_comprobar: [...METRICAS_SIN_COMPROBAR] };
  }
  const pend = pendientes(p, r);
  const sql = pend.migraciones.map((m) => m.sql).join("\n");
  const tablas = todos(sql, /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?/gi, (m) => m[1]);
  if (!r.hayTabla) tablas.push("version_esquema");
  return {
    version_actual: versionActual(r),
    version_app: p.migraciones.at(-1)?.nombre ?? null,
    migraciones_pendientes: pend.migraciones.map((m) => m.nombre),
    funciones_edge: pend.funciones.map((f) => f.slug),
    tablas: unicos(tablas),
    politicas: unicos(todos(sql, /create\s+policy\s+(?:"([^"]+)"|([a-z0-9_]+))\s+on\s+(?:public\.)?"?([a-z0-9_]+)"?/gi, (m) => `${m[1] ?? m[2]} · ${m[3]}`)),
    funciones_sql: unicos(todos(sql, /create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z0-9_]+)"?/gi, (m) => m[1])),
    cron: unicos(todos(sql, /cron\.schedule\(\s*'([^']+)'/gi, (m) => m[1])),
    secretos,
    lectura_horaria,
    al_dia: pend.migraciones.length === 0 && pend.funciones.length === 0,
  };
}

export interface ResultadoPreparar {
  migraciones: string[];
  funciones: string[];
  url: string;
  anon: string;
  lectura_horaria: "fijada" | "ya_estaba" | "no_aplica";
}

/**
 * Deja lista la lectura horaria: una clave nueva va al secreto METRICAS_HORA_CLAVE de la función y a Vault
 * (fijar_destino_metricas). Si ya estaban los dos, no toca nada (así preparar dos veces no cambia la clave).
 */
async function fijarLecturaHoraria(c: ClienteGestion, ref: string, p: Paquete): Promise<ResultadoPreparar["lectura_horaria"]> {
  if (!llevaLecturaHoraria(p)) return "no_aplica";
  const que = { es: "No pude dejar lista la lectura horaria", en: "I couldn't set up the hourly reading" };
  let secretos: string[];
  try {
    secretos = await c.secretos(ref);
  } catch (e) {
    traducir(e, "secrets", que);
  }
  let hay: boolean;
  try {
    hay = await hayDestinoMetricas(c, ref);
  } catch (e) {
    traducir(e, "database", que);
  }
  if (hay && secretos.includes(SECRETO_METRICAS)) return "ya_estaba";
  const clave = randomBytes(32).toString("base64url");
  try {
    await c.guardarSecretos(ref, [{ name: SECRETO_METRICAS, value: clave }]);
  } catch (e) {
    traducir(e, "secrets", que);
  }
  try {
    await c.consulta(ref, `select public.fijar_destino_metricas(${comilla(destinoMetricas(ref))}, ${comilla(clave)});`);
  } catch (e) {
    // El mensaje de Postgres puede repetir la consulta: la clave nunca sale en un error.
    if (e instanceof ErrorGestion) traducir(new ErrorGestion(e.codigo, e.message.split(clave).join("***"), e.status), "database", que);
    throw e;
  }
  return "fijada";
}

/** Manda `texto`; si es demasiado grande, lo parte por sentencias en mitades hasta que cabe. */
async function enviar(c: ClienteGestion, ref: string, texto: string): Promise<void> {
  try {
    await c.consulta(ref, texto);
  } catch (e) {
    if (!(e instanceof ErrorGestion) || e.codigo !== "demasiado_grande") throw e;
    const partes = trocearSql(texto, Math.max(1, Math.floor(Buffer.byteLength(texto) / 2)));
    if (partes.length < 2) throw e;
    for (const parte of partes) await enviar(c, ref, parte);
  }
}

function leerArchivos(f: FuncionPaquete): ArchivoFuncion[] {
  return f.rutas.map((ruta) => ({ ruta, contenido: fs.readFileSync(path.join(f.carpeta, ruta)) }));
}

/**
 * Auditoría 18-dic: sin confirmación de email, quien se registre con el email de un invitado se queda con su rol (también
 * el de admin), y sin SMTP propio los emails de Supabase no llegan. Antes de tocar nada, Auth tiene que estar así.
 */
async function exigirAuthLista(c: ClienteGestion, ref: string): Promise<void> {
  let auth: ConfigAuth;
  try {
    auth = await c.configAuth(ref);
  } catch (e) {
    if (e instanceof ErrorGestion && e.codigo === "sin_permiso") {
      throw new ErrorApiLocal("servidor_auth_sin_leer", "El token no puede leer la configuración de Auth: dale el permiso de leer «Auth config» para comprobar la confirmación de email y el SMTP.", 400, {
        mensaje_en: "The token can't read the Auth configuration: give it permission to read «Auth config» so the email confirmation and SMTP can be checked.",
      });
    }
    traducir(e, null, { es: "No pude leer la configuración de Auth", en: "I couldn't read the Auth configuration" });
  }
  const falta: { es: string; en: string }[] = [];
  if (auth.mailer_autoconfirm) falta.push({ es: "enciende «Confirm email» (Authentication → Sign In / Providers → Email)", en: "turn on «Confirm email» (Authentication → Sign In / Providers → Email)" });
  if (!auth.smtp_host) falta.push({ es: "configura tu SMTP (Authentication → Emails → SMTP Settings)", en: "set up your SMTP (Authentication → Emails → SMTP Settings)" });
  if (falta.length) {
    throw new ErrorApiLocal("servidor_auth", `Antes de preparar, en Supabase ${falta.map((f) => f.es).join(" y ")}. Sin eso, quien se registre con el email de un invitado se queda con su rol.`, 400, {
      mensaje_en: `Before preparing, in Supabase ${falta.map((f) => f.en).join(" and ")}. Without it, whoever signs up with an invited email gets their role.`,
    });
  }
}

/**
 * V2-FR-092/095: aplica las migraciones que faltan (en orden, cada una con su apunte en la misma transacción), publica
 * las funciones nuevas o cambiadas y devuelve la URL y la `anon`. Lo ya apuntado no se repite: dos veces = una.
 * Si una migración no cabe en una consulta, va troceada (entonces ya no es atómica: se apunta al final).
 */
export async function preparar(c: ClienteGestion, ref: string, p: Paquete): Promise<ResultadoPreparar> {
  const que = { es: "No pude preparar el proyecto", en: "I couldn't prepare the project" };
  await exigirAuthLista(c, ref);
  let r: Remoto;
  try {
    r = await leerRemoto(c, ref);
    if (!r.hayTabla) await enviar(c, ref, SQL_VERSION_ESQUEMA);
  } catch (e) {
    traducir(e, "database", que);
  }
  const pend = pendientes(p, r);
  const hechas: string[] = [];
  for (const m of pend.migraciones) {
    const apunte = sqlApuntar(m.nombre, "migracion", m.huella);
    try {
      try {
        await c.consulta(ref, `begin;\n${m.sql}\n;\n${apunte}\ncommit;`);
      } catch (e) {
        if (!(e instanceof ErrorGestion) || e.codigo !== "demasiado_grande") throw e;
        await enviar(c, ref, m.sql);
        await c.consulta(ref, apunte);
      }
    } catch (e) {
      if (e instanceof ErrorGestion && e.codigo === "sql") {
        throw new ErrorApiLocal("servidor_migracion", `La migración ${m.nombre} falló: ${e.message}`, 502, {
          mensaje_en: `Migration ${m.nombre} failed: ${e.message}`,
        });
      }
      traducir(e, "database", que);
    }
    hechas.push(m.nombre);
  }
  const publicadas: string[] = [];
  for (const f of pend.funciones) {
    try {
      await c.desplegarFuncion(ref, f.slug, leerArchivos(f));
    } catch (e) {
      traducir(e, "edge_functions", { es: `No pude publicar la función ${f.slug}`, en: `I couldn't publish the function ${f.slug}` });
    }
    try {
      await c.consulta(ref, sqlApuntar(claveFuncion(f.slug), "funcion", f.huella));
    } catch (e) {
      traducir(e, "database", que);
    }
    publicadas.push(f.slug);
  }
  const lectura_horaria = await fijarLecturaHoraria(c, ref, p);
  let anon: string | undefined;
  try {
    const claves = await c.claves(ref);
    anon = (claves.find((k) => k.name === "anon" && k.api_key) ?? claves.find((k) => k.type === "publishable" && k.api_key))?.api_key ?? undefined;
  } catch (e) {
    traducir(e, "api_keys", que);
  }
  if (!anon) {
    throw new ErrorApiLocal("servidor_sin_anon", "Supabase no me da la clave pública (anon) del proyecto.", 502, {
      mensaje_en: "Supabase doesn't give me the project's public (anon) key.",
    });
  }
  return { migraciones: hechas, funciones: publicadas, url: `https://${ref}.supabase.co`, anon, lectura_horaria };
}

// ---------------------------------------------------------------------------------------------------------------
// Lo que se guarda en este equipo (V2-FR-093): URL y `anon` en claro (son públicas); el token, solo cifrado.

export function guardarServidor(cambios: Partial<Omit<ServidorGuardado, "actualizado_en">>): ServidorGuardado {
  const antes = leerServidorGuardado() ?? { ref: null, url: null, anon: null, token_cifrado: null, activo: false, primera_cuenta_pendiente: false, actualizado_en: "" };
  const nuevo: ServidorGuardado = { ...antes, ...cambios, actualizado_en: new Date().toISOString() };
  const ruta = rutaServidorGuardado();
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(nuevo, null, 2), { mode: 0o600 });
  fs.renameSync(temporal, ruta);
  return nuevo;
}

export function guardarToken(token: string, ref: string): ServidorGuardado {
  return guardarServidor({ ref, token_cifrado: cifrar(token, claveMaestra()) });
}

/** El token en claro, solo para hablar con la API de gestión. Nunca sale en una respuesta ni en un log. */
export function tokenGuardado(): string | null {
  const g = leerServidorGuardado();
  if (!g?.token_cifrado) return null;
  try {
    return descifrar(g.token_cifrado, claveMaestra());
  } catch {
    return null;
  }
}

export function borrarToken(): ServidorGuardado {
  return guardarServidor({ token_cifrado: null });
}

/** ¿El proyecto ya tiene alguna persona? Si no, tras preparar hace falta crear la primera cuenta (V2-FR-094). */
export async function hayPersonas(c: ClienteGestion, ref: string): Promise<boolean> {
  try {
    const f = await c.consulta<{ hay: boolean }>(ref, "select exists (select 1 from public.persona) as hay", true);
    return f[0]?.hay === true;
  } catch (e) {
    traducir(e, "database", { es: "No pude leer el proyecto", en: "I couldn't read the project" });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// De dónde sale el cliente de la API de gestión y cómo se registra la primera cuenta (inyectables en pruebas).

type FabricaGestion = (token: string, ref: string) => ClienteGestion;
let fabricaGestion: FabricaGestion | null = null;
const simuladas = new Map<string, ApiSimulada>();

/** Solo para pruebas: sustituye el cliente de la API de gestión (null = el de siempre). */
export function fijarFabricaGestion(f: ((token: string, ref: string) => ClienteGestion) | null): void {
  fabricaGestion = f;
}

/** Con MCLIPS_SIMULAR=1, un proyecto simulado en memoria por cada token y referencia (nunca sale a internet). */
export function clienteGestionPara(token: string, ref: string): ClienteGestion {
  if (fabricaGestion) return fabricaGestion(token, ref);
  if (process.env.MCLIPS_SIMULAR === "1") {
    const clave = `${ref}:${createHash("sha256").update(token).digest("hex")}`;
    let api = simuladas.get(clave);
    if (!api) {
      api = apiGestionSimulada({ ref, token });
      simuladas.set(clave, api);
    }
    return crearClienteGestion({ token, fetch: api.fetch });
  }
  return crearClienteGestion({ token });
}

export interface DatosRegistro {
  url: string;
  anon: string;
  email: string;
  contrasena: string;
  nombre: string;
}
type Registro = (d: DatosRegistro) => Promise<void>;

const registroReal: Registro = async (d) => {
  if (process.env.MCLIPS_SIMULAR === "1") return; // simulación: no se crea ninguna cuenta de verdad
  const sb = createClient(d.url, d.anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { error } = await sb.auth.signUp({ email: d.email, password: d.contrasena, options: { data: { nombre: d.nombre } } });
  if (error) {
    throw new ErrorApiLocal("servidor_registro", `Supabase no creó la cuenta: ${error.message}`, 400, { mensaje_en: `Supabase didn't create the account: ${error.message}` });
  }
};
let registro: Registro = registroReal;

/** Solo para pruebas: sustituye el alta de la primera cuenta (null = la real, con supabase-js y la `anon`). */
export function fijarRegistroCentral(r: Registro | null): void {
  registro = r ?? registroReal;
}

/**
 * Da de alta la primera cuenta. Devuelve false si fue simulada (MCLIPS_SIMULAR=1 sin registro inyectado): entonces la
 * app NO se pasa a ese servidor, que no existe (así un ensayo en el navegador nunca habla con *.supabase.co).
 */
export async function registrarPrimeraCuenta(d: DatosRegistro): Promise<boolean> {
  await registro(d);
  return !(registro === registroReal && process.env.MCLIPS_SIMULAR === "1");
}
