// MCP remoto de Maestria Clips (V2-FR-051): JSON-RPC por HTTP (transporte «Streamable HTTP» de MCP, sin sesión y
// siempre con respuesta JSON). Lo usan Claude Code («claude mcp add --transport http …») y `mclips` con login de central.
// - Authorization: Bearer mc_live_… → usar_clave_mcp: desconocida, revocada o caducada → 401; más de 60 por minuto → 429.
// - Cada herramienta actúa como la persona de la clave con el MENOR de los permisos de la clave y de su rol de ahora en
//   ese cliente (permisos.ts; Review Focus 5). El alcance de lo que lee lo pone aquí el rol, como la RLS.
// - Lo que cambia algo (publicar, crear versiones) devuelve una vista previa y solo se hace con `confirmar: true`; se
//   hace como `encargo` pendiente que ejecuta la app del clipper dueño (V2-FR-052).
// - Cada uso queda en `actividad` con quien = claude_mcp (o claude_cli) y el nombre de la clave.
// El almacén se inyecta: en pruebas uno en memoria; servida, almacen.ts (PostgREST con la clave de servicio).
import { type PermisoClave, permitido, type Rol } from "./permisos.ts";

export interface ClaveUsada {
  id: string;
  persona_id: string;
  nombre: string;
  permisos: string[];
  estado: "activa" | "revocada" | "caducada";
  usos_minuto: number;
}

export interface Actividad {
  cliente_id: string | null;
  persona_id: string;
  rol: string | null;
  quien: "claude_mcp" | "claude_cli";
  clave_nombre: string;
  tipo: string;
  donde: "mcp";
  resultado: string;
  detalle: Record<string, unknown> | null;
}

export interface EncargoNuevo {
  cliente_id: string;
  pedido_por: string;
  ejecuta: string;
  tipo: "publicar" | "crear_versiones";
  datos: Record<string, unknown>;
}

/** Una fila de `ganado_en`: lo que ganó la publicación en la ventana (no el total acumulado). */
export interface FilaMetrica {
  publicacion_id: string;
  tipo: string;
  persona_id: string;
  cuenta_social_id: string;
  publicada_en: string | null;
  vistas: number;
  likes: number;
  comentarios: number;
  compartidos: number;
}

/** Una publicación del central: `version_id` es el id LOCAL de la versión en el equipo que la publicó (V2-FR-002). */
export interface FilaPublicacion {
  publicacion_id: string;
  version_id: string;
  cuenta_social_id: string;
  persona_id: string;
  tipo: string;
  estado: string;
  publicada_en: string | null;
  creado_en: string;
}

/** Un encargo `crear_versiones` hecho, con su `resultado` tal cual lo dejó la app que lo ejecutó. */
export interface EncargoHecho {
  encargo_id: string;
  pedido_por: string;
  ejecuta: string;
  datos: Record<string, unknown>;
  resultado: Record<string, unknown> | null;
  hecho_en: string;
}

export interface Clipper {
  persona_id: string;
  nombre: string | null;
  en_prueba: boolean;
}

export interface EncargoVisto {
  id: string;
  cliente_id: string;
  pedido_por: string;
  ejecuta: string;
  tipo: string;
  estado: string;
  datos: Record<string, unknown>;
  resultado: Record<string, unknown> | null;
  creado_en: string;
  actualizado_en: string;
}

export interface Cuenta {
  id: string;
  cliente_id: string;
  red: string;
  usuario: string;
  clipper_id: string | null;
  compartida: boolean;
}

export interface Almacen {
  usarClave(clave: string): Promise<ClaveUsada | null>;
  persona(id: string): Promise<{ id: string; es_superadmin: boolean; estado: string } | null>;
  membresias(persona: string): Promise<{ cliente_id: string; rol: string; en_prueba: boolean }[]>;
  clientes(): Promise<{ id: string; nombre: string }[]>;
  /**
   * Lo GANADO por cada publicación publicada del cliente en [desde, hasta): `ganado_en` del central, la misma función que
   * usan kpis, metricas_por y la pantalla de Métricas. Con la clave de servicio no hay RLS: el alcance lo pone nucleo.
   */
  metricas(cliente: string, desde: string, hasta: string): Promise<FilaMetrica[]>;
  /** Clippers del cliente (persona_id, nombre, en_prueba); `responsable` = solo los de ese admin de clippers. */
  clippers(cliente: string, responsable: string | null): Promise<Clipper[]>;
  /** Publicaciones del cliente creadas desde `desde`, sin borrar; `personas` = solo las de esas personas. */
  publicaciones(cliente: string, desde: string, personas: string[] | null): Promise<FilaPublicacion[]>;
  /** Un encargo por id (sin borrar), o null. */
  encargo(id: string): Promise<EncargoVisto | null>;
  /** Encargos del cliente desde `desde` (los últimos 50); `persona` = solo los que pidió o ejecuta. */
  encargos(cliente: string, desde: string, persona: string | null): Promise<EncargoVisto[]>;
  /** Enlaces de brutos compartidos en el cliente (bruto_enlace). */
  brutosEnlace(cliente: string): Promise<Record<string, unknown>[]>;
  /** Encargos `crear_versiones` hechos desde `desde`; `soloPersona` = solo los que pidió o ejecuta esa persona. */
  encargosVersiones(cliente: string, desde: string, soloPersona: string | null): Promise<EncargoHecho[]>;
  /** Cuentas del cliente; `soloClipper` = solo las suyas y las compartidas. */
  cuentas(cliente: string, soloClipper: string | null): Promise<Cuenta[]>;
  cuenta(id: string): Promise<Cuenta | null>;
  logs(cliente: string): Promise<Record<string, unknown>[]>;
  crearEncargo(e: EncargoNuevo): Promise<{ id: string; estado: string }>;
  anotar(a: Actividad): Promise<void>;
}

export const LIMITE_POR_MINUTO = 60;
/** Intentos con una clave que no vale (desconocida, revocada o caducada) por minuto, por IP y por prefijo de clave. */
export const LIMITE_FALLOS_POR_MINUTO = 10;
/** El motor de versiones hace siempre 5 (app/src/lib/central/encargos.ts, VERSIONES_DEL_MOTOR). */
export const VERSIONES_DEL_MOTOR = 5;
const VERSIONES_MCP = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type Json = Record<string, unknown>;

class ErrorHerramienta extends Error {
  constructor(readonly codigo: string, mensaje: string, readonly resultado = "error") {
    super(mensaje);
  }
}

const respuesta = (cuerpo: unknown, estado = 200, cabeceras: Record<string, string> = {}) =>
  new Response(cuerpo === null ? null : JSON.stringify(cuerpo), {
    status: estado,
    headers: cuerpo === null ? cabeceras : { "Content-Type": "application/json", ...cabeceras },
  });

const errorHttp = (estado: number, codigo: string, mensaje: string, cabeceras: Record<string, string> = {}) =>
  respuesta({ error: { codigo, mensaje } }, estado, { ...cabeceras, ...(estado === 401 ? { "WWW-Authenticate": 'Bearer realm="maestria-clips"' } : {}) });

const errorRpc = (id: unknown, code: number, message: string, estado = 200) => respuesta({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, estado);

// ---------- herramientas ----------

const PROP_CLIENTE = { type: "string", description: "Cliente: su id o parte de su nombre (p. ej. «hugo»)." };
const PROP_CONFIRMAR = { type: "boolean", description: "Sin esto solo se enseña la vista previa. Ponlo a true solo si la persona ha dicho que sí." };

interface Herramienta {
  nombre: string;
  descripcion: string;
  permiso: PermisoClave | null;
  /** Sin `permiso`: basta con que la clave tenga uno de estos (y el rol lo deje). */
  algunoDe?: PermisoClave[];
  propiedades: Json;
  requeridos: string[];
}

const HERRAMIENTAS: Herramienta[] = [
  { nombre: "clientes", descripcion: "Los clientes a los que llega esta clave, con tu rol en cada uno.", permiso: null, propiedades: {}, requeridos: [] },
  {
    nombre: "metricas",
    descripcion:
      "Lo GANADO en los últimos días por las publicaciones de un cliente (vistas, likes, comentarios, compartidos), igual que la pantalla de " +
      "Métricas: la diferencia entre la última lectura antes del periodo y la última de ahora (función ganado_en), no el total acumulado. " +
      "Solo lo que ves con tu rol (el clipper, lo suyo; el admin de clippers, lo suyo y lo de sus clippers).",
    permiso: "leer_metricas",
    propiedades: { cliente: PROP_CLIENTE, dias: { type: "integer", description: "Días hacia atrás (1–365; 7 si no se dice)." } },
    requeridos: ["cliente"],
  },
  {
    nombre: "versiones",
    descripcion:
      "Para elegir el «version» de publicar: los version_id que ya conoce el central. Son las publicaciones del cliente (version_id, cuenta, tipo, estado y fecha) " +
      "y los encargos crear_versiones hechos con su resultado (y sus ids de versiones, si los trae). Las versiones no publicadas no están aquí: " +
      "lo pesado se queda en el equipo que las hizo (V2-FR-002) y el central no las guarda; su id lo da la app de ese equipo.",
    permiso: "leer_metricas",
    propiedades: { cliente: PROP_CLIENTE, dias: { type: "integer", description: "Días hacia atrás (1–365; 30 si no se dice)." } },
    requeridos: ["cliente"],
  },
  {
    nombre: "clippers",
    descripcion: "Los clippers de un cliente (id, nombre y si están en prueba o con el check). El admin de clippers ve solo los suyos.",
    permiso: "leer_clippers",
    propiedades: { cliente: PROP_CLIENTE },
    requeridos: ["cliente"],
  },
  { nombre: "cuentas", descripcion: "Las cuentas sociales de un cliente.", permiso: "gestionar_cuentas", propiedades: { cliente: PROP_CLIENTE }, requeridos: ["cliente"] },
  {
    nombre: "crear_versiones",
    descripcion:
      "Pide a tu app crear versiones de un clip. Con «estilo», antes lo edita con ese estilo validado de tu app (como «Editar con un estilo») " +
      `y las versiones salen del clip editado. El motor hace siempre ${VERSIONES_DEL_MOTOR} versiones; «cuantas» dice con cuántas se queda. ` +
      "Se hace como encargo cuando tu app está abierta; su resultado (ids de las versiones) lo da la herramienta encargo. Primero vista previa; con confirmar: true se encarga.",
    permiso: "crear_versiones",
    propiedades: {
      cliente: PROP_CLIENTE,
      bruto: { type: "string", description: "El clip: id del clip, id del bruto o nombre de archivo del bruto (si el bruto tiene un solo clip)." },
      estilo: { type: "string", description: "Nombre o id de un estilo VALIDADO en tu app (opcional). Sin él, las versiones del clip tal cual." },
      palabra: { type: "string", description: "La palabra del cierre («Comenta: PALABRA»), si el estilo la pide (opcional)." },
      cuantas: { type: "integer", description: `Con cuántas de las ${VERSIONES_DEL_MOTOR} versiones del motor te quedas (1–${VERSIONES_DEL_MOTOR}; ${VERSIONES_DEL_MOTOR} si no se dice).` },
      confirmar: PROP_CONFIRMAR,
    },
    requeridos: ["cliente", "bruto"],
  },
  {
    nombre: "publicar",
    descripcion: "Pide publicar una versión en una cuenta. Lo hace la app del clipper dueño de la cuenta (encargo). Primero vista previa; con confirmar: true se encarga.",
    permiso: "publicar",
    propiedades: {
      cliente: PROP_CLIENTE,
      cuenta: { type: "string", description: "Id de la cuenta social (herramienta cuentas)." },
      version: { type: "string", description: "Id de la versión que se publica." },
      tipo: { type: "string", enum: ["trial", "feed"], description: "Trial Reel o feed (trial si no se dice)." },
      descripcion: { type: "string", description: "Texto de la publicación (opcional)." },
      confirmar: PROP_CONFIRMAR,
    },
    requeridos: ["cliente", "cuenta", "version"],
  },
  {
    nombre: "encargo",
    descripcion:
      "Estado y resultado de un encargo (crear_versiones o publicar): pendiente, en_curso, hecho o fallido, y su resultado (ids de las versiones, " +
      "publicación, motivo del fallo). Sin «id», los últimos encargos del cliente. Ves los que pediste o ejecutas (superadmin, admin y director, todos los del cliente).",
    permiso: null,
    algunoDe: ["crear_versiones", "publicar"],
    propiedades: { cliente: PROP_CLIENTE, id: { type: "string", description: "Id del encargo (lo da crear_versiones o publicar al confirmar)." } },
    requeridos: ["cliente"],
  },
  {
    nombre: "brutos",
    descripcion:
      "Lo que el central sabe de los brutos de un cliente: los enlaces de brutos compartidos (Drive) y los brutos pedidos en encargos crear_versiones " +
      "con su estado. Los vídeos y sus clips están en el equipo de cada persona (V2-FR-002): el id o nombre de archivo de un bruto local lo da su app.",
    permiso: "crear_versiones",
    propiedades: { cliente: PROP_CLIENTE, dias: { type: "integer", description: "Días hacia atrás para los encargos (1–365; 30 si no se dice)." } },
    requeridos: ["cliente"],
  },
  { nombre: "logs", descripcion: "Lo último que ha pasado en un cliente (actividad).", permiso: "ver_logs", propiedades: { cliente: PROP_CLIENTE }, requeridos: ["cliente"] },
];

function listaHerramientas() {
  return HERRAMIENTAS.map((h) => ({
    name: h.nombre,
    description: h.descripcion,
    inputSchema: { type: "object", properties: h.propiedades, required: h.requeridos, additionalProperties: false },
  }));
}

const sinAcentos = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

function texto(a: Json, k: string, obligatorio = true): string | undefined {
  const v = a[k];
  if (typeof v === "string" && v.trim()) return v.trim();
  if (obligatorio) throw new ErrorHerramienta("falta_dato", `Falta «${k}».`, "error");
  return undefined;
}

function entero(a: Json, k: string, porDefecto: number, min: number, max: number): number {
  const v = a[k] === undefined ? porDefecto : Number(a[k]);
  if (!Number.isInteger(v) || v < min || v > max) throw new ErrorHerramienta("dato_malo", `«${k}» va de ${min} a ${max}.`, "error");
  return v;
}

interface Contexto {
  almacen: Almacen;
  clave: ClaveUsada;
  quien: Actividad["quien"];
  ahora: Date;
  /** Lo que se anota en actividad (lo va rellenando la herramienta). */
  cliente_id: string | null;
  rol: Rol | null;
}

interface ClienteVisible {
  id: string;
  nombre: string;
  rol: Rol;
  en_prueba: boolean;
}

/** Clientes visibles con el rol de AHORA (se lee en cada petición, nunca se guarda con la clave). */
async function clientesVisibles(ctx: Contexto): Promise<ClienteVisible[]> {
  const persona = await ctx.almacen.persona(ctx.clave.persona_id);
  if (!persona || persona.estado !== "activa") return [];
  const todos = await ctx.almacen.clientes();
  if (persona.es_superadmin) return todos.map((c) => ({ ...c, rol: "superadmin" as Rol, en_prueba: false }));
  const ms = await ctx.almacen.membresias(ctx.clave.persona_id);
  return todos.flatMap((c) => {
    const m = ms.find((x) => x.cliente_id === c.id);
    return m ? [{ ...c, rol: m.rol as Rol, en_prueba: m.en_prueba }] : [];
  });
}

async function resolverCliente(ctx: Contexto, a: Json): Promise<ClienteVisible> {
  const buscado = texto(a, "cliente")!;
  const visibles = await clientesVisibles(ctx);
  const exacto = visibles.find((c) => c.id === buscado) ?? visibles.find((c) => sinAcentos(c.nombre) === sinAcentos(buscado));
  const encontrados = exacto ? [exacto] : visibles.filter((c) => sinAcentos(c.nombre).includes(sinAcentos(buscado)));
  if (encontrados.length === 0) throw new ErrorHerramienta("cliente_no_encontrado", `No encuentro el cliente «${buscado}» entre los tuyos. Mira la herramienta clientes.`, "error");
  if (encontrados.length > 1) {
    throw new ErrorHerramienta("cliente_ambiguo", `«${buscado}» vale para varios clientes: ${encontrados.map((c) => c.nombre).join(", ")}. Usa su id.`, "error");
  }
  const c = encontrados[0];
  ctx.cliente_id = c.id;
  ctx.rol = c.rol;
  return c;
}

const NOMBRE_PERMISO: Record<PermisoClave, string> = {
  leer_metricas: "leer métricas",
  leer_clippers: "leer clippers",
  crear_versiones: "crear versiones",
  publicar: "publicar",
  gestionar_cuentas: "gestionar cuentas",
  ver_logs: "ver logs",
};

function exigir(ctx: Contexto, c: ClienteVisible, permiso: PermisoClave): void {
  if (!permitido(ctx.clave.permisos, permiso, c.rol, c.en_prueba)) {
    const porClave = !ctx.clave.permisos.includes(permiso);
    // Tabla §5: el clipper publica solo «tras el check» (membresia.en_prueba = false, leído en cada petición).
    if (!porClave && permiso === "publicar" && c.rol === "clipper" && c.en_prueba) {
      throw new ErrorHerramienta("sin_permiso", "Sin permiso: en prueba, envíalo a revisión. Un clipper publica directo solo cuando tiene el check.", "sin_permiso");
    }
    throw new ErrorHerramienta(
      "sin_permiso",
      porClave
        ? `No tienes permiso para ${NOMBRE_PERMISO[permiso]} con esta clave.`
        : `No tienes permiso para ${NOMBRE_PERMISO[permiso]} en ${c.nombre}: tu rol (${c.rol}${c.rol === "clipper" && c.en_prueba ? ", en prueba" : ""}) no lo permite.`,
      "sin_permiso",
    );
  }
}

interface Resultado {
  datos: Json;
  texto: string;
  resultado: "ok" | "vista_previa";
}

const AVISO_VERSIONES = "Las versiones no publicadas no están en el central (se quedan en el equipo que las hizo): su id lo da la app de ese equipo.";

const AVISO_BRUTOS = "Los vídeos brutos y sus clips están en el equipo de cada persona (no en el central): su id o nombre de archivo lo da su app.";

const VISTA_PREVIA = "Repite la llamada con confirmar: true para hacerlo.";

/**
 * Ganchos que aprenden (diseño 2026-12-16 §4 y §10): el interruptor (marca.ganchos_ia) y el tope (claude_tope_dia) son
 * de la app local, así que el central no sabe si el encargo gastará Claude: la vista previa de crear_versiones dice las dos
 * cosas. 1 llamada por clip (el motor hace las 5 versiones a la vez, aunque «cuantas» sea menos) y 1 reintento si la
 * respuesta no vale (ganchos-aprenden.ts, INTENTOS = 2). Con estilo, la edición (reelkit) pide además a Claude los
 * gráficos y el B-roll si el estilo los trae (graficos.ts y broll.ts: 1 llamada y 1 reintento cada uno), con o sin ganchos.
 */
const LLAMADAS_GANCHOS = {
  encendidos: 1,
  apagados: 0,
  como_mucho: 2,
  depende_de: "«Ganchos que aprenden» en la app que hace el encargo",
  tope: "cuentan en el tope diario de Claude de esa app; al llegar al tope o si Claude falla, usa plantillas",
};

const LLAMADAS_EDICION = {
  graficos_como_mucho: 2,
  broll_como_mucho: 2,
  depende_de: "que el estilo traiga gráficos o B-roll; no depende de «Ganchos que aprenden»",
};

const AVISO_GANCHOS =
  "Para los ganchos: si en tu app están encendidos «Ganchos que aprenden», gasta 1 llamada a tu Claude por clip (2 si la primera " +
  "respuesta no vale), que cuenta en su tope diario; al llegar al tope o si Claude falla, usa plantillas; si están apagados, 0.";

const AVISO_EDICION =
  "La edición con el estilo usa además tu Claude si el estilo trae gráficos (hasta 2 llamadas) o B-roll (hasta 2), aunque los ganchos estén apagados.";

async function ejecutar(ctx: Contexto, nombre: string, a: Json): Promise<Resultado> {
  if (nombre === "clientes") {
    const lista = await clientesVisibles(ctx);
    return {
      datos: { clientes: lista.map((c) => ({ id: c.id, nombre: c.nombre, rol: c.rol })) },
      texto: lista.length ? lista.map((c) => `${c.nombre} (${c.id}) · ${c.rol}`).join("\n") : "Esta clave no llega a ningún cliente.",
      resultado: "ok",
    };
  }
  const h = HERRAMIENTAS.find((x) => x.nombre === nombre)!;
  const c = await resolverCliente(ctx, a);
  if (h.permiso) exigir(ctx, c, h.permiso);
  else if (h.algunoDe) {
    if (!h.algunoDe.some((p) => permitido(ctx.clave.permisos, p, c.rol, c.en_prueba))) exigir(ctx, c, h.algunoDe.find((p) => ctx.clave.permisos.includes(p)) ?? h.algunoDe[0]);
  }
  const yo = ctx.clave.persona_id;
  const soloYo = c.rol === "clipper" ? yo : null;
  /** Como ve_de_persona en la RLS: null = todo el cliente; si no, las personas cuyo trabajo ve quien llama. */
  const alcance = async (): Promise<string[] | null> => {
    if (c.rol === "clipper") return [yo];
    if (c.rol === "admin_clippers") return [yo, ...(await ctx.almacen.clippers(c.id, yo)).map((x) => x.persona_id)];
    return null;
  };
  /** Como encargo_leer: superadmin, admin y director (3.3 de DECISIONES-dueño-2026-12-16) ven todos; el resto, los que pidió o ejecuta. */
  const veTodosLosEncargos = c.rol === "superadmin" || c.rol === "admin" || c.rol === "director";

  switch (nombre) {
    case "metricas": {
      const dias = entero(a, "dias", 7, 1, 365);
      const desde = new Date(ctx.ahora.getTime() - dias * 86_400_000).toISOString();
      const personas = await alcance();
      // Como metricas_por (la pantalla): las que ganaron algo o se publicaron en el periodo, del alcance del rol.
      const filas = (await ctx.almacen.metricas(c.id, desde, ctx.ahora.toISOString())).filter(
        (f) =>
          (!personas || personas.includes(f.persona_id)) &&
          (f.vistas > 0 || f.likes > 0 || f.comentarios > 0 || f.compartidos > 0 || (f.publicada_en !== null && f.publicada_en >= desde)),
      );
      const suma = (k: "vistas" | "likes" | "comentarios" | "compartidos") => filas.reduce((s, f) => s + (f[k] ?? 0), 0);
      const datos = {
        cliente_id: c.id,
        cliente: c.nombre,
        dias,
        publicaciones: filas.length,
        vistas: suma("vistas"),
        likes: suma("likes"),
        comentarios: suma("comentarios"),
        compartidos: suma("compartidos"),
        detalle: filas,
      };
      return {
        datos,
        texto: `${c.nombre} · ganado en los últimos ${dias} días (como la pantalla de Métricas): ${datos.publicaciones} publicaciones, ${datos.vistas} vistas, ${datos.likes} likes, ${datos.comentarios} comentarios, ${datos.compartidos} compartidos.`,
        resultado: "ok",
      };
    }
    case "versiones": {
      const dias = entero(a, "dias", 30, 1, 365);
      const desde = new Date(ctx.ahora.getTime() - dias * 86_400_000).toISOString();
      // Como la RLS: publicaciones, el clipper solo las suyas; encargos, quien no es superadmin, admin ni director solo los que pidió o ejecuta.
      const publicaciones = await ctx.almacen.publicaciones(c.id, desde, await alcance());
      const hechos = await ctx.almacen.encargosVersiones(c.id, desde, veTodosLosEncargos ? null : yo);
      const encargos = hechos.map((e) => {
        const ids = e.resultado?.version_ids;
        return {
          encargo_id: e.encargo_id,
          bruto: typeof e.datos?.bruto === "string" ? e.datos.bruto : null,
          ejecuta: e.ejecuta,
          hecho_en: e.hecho_en,
          version_ids: Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [],
          resultado: e.resultado,
        };
      });
      const lineas = [
        ...publicaciones.map((p) => `${p.version_id} · ${p.tipo} · ${p.estado} · cuenta ${p.cuenta_social_id} · ${p.publicada_en ?? p.creado_en}`),
        ...encargos.map((e) => `encargo ${e.encargo_id}${e.bruto ? ` («${e.bruto}»)` : ""} · ${e.hecho_en} · ${e.version_ids.length ? e.version_ids.join(", ") : "sin ids de versiones en el resultado"}`),
      ];
      return {
        datos: { cliente_id: c.id, cliente: c.nombre, dias, publicaciones, encargos_versiones: encargos, aviso: AVISO_VERSIONES },
        texto: `${c.nombre} · últimos ${dias} días: ${publicaciones.length} publicaciones y ${encargos.length} encargos de versiones hechos.${lineas.length ? `\n${lineas.join("\n")}` : ""}\n${AVISO_VERSIONES}`,
        resultado: "ok",
      };
    }
    case "clippers": {
      // Como resumen_clippers: dirección, todos; admin de clippers, los suyos (responsable_id); el clipper, él mismo.
      const todos = await ctx.almacen.clippers(c.id, c.rol === "admin_clippers" ? yo : null);
      const lista = c.rol === "clipper" ? todos.filter((x) => x.persona_id === yo) : todos;
      return {
        datos: { cliente_id: c.id, clippers: lista },
        texto: `${c.nombre}: ${lista.length} clippers.${lista.length ? `\n${lista.map((x) => `${x.nombre ?? x.persona_id} (${x.persona_id}) · ${x.en_prueba ? "en prueba" : "con check"}`).join("\n")}` : ""}`,
        resultado: "ok",
      };
    }
    case "cuentas": {
      const lista = await ctx.almacen.cuentas(c.id, soloYo);
      return {
        datos: { cliente_id: c.id, cuentas: lista },
        texto: lista.length ? lista.map((x) => `${x.red} ${x.usuario} (${x.id})${x.compartida ? " · compartida" : ""}`).join("\n") : `${c.nombre} no tiene cuentas.`,
        resultado: "ok",
      };
    }
    case "encargo": {
      const id = texto(a, "id", false);
      if (id) {
        const e = await ctx.almacen.encargo(id);
        // Como encargo_leer: si no lo pediste ni lo ejecutas (y no eres superadmin, admin ni director), para ti no existe.
        if (!e || e.cliente_id !== c.id || (!veTodosLosEncargos && e.pedido_por !== yo && e.ejecuta !== yo)) {
          throw new ErrorHerramienta("encargo_no_encontrado", `No encuentro el encargo ${id} entre los tuyos de ${c.nombre}.`, "error");
        }
        const motivo = typeof e.resultado?.motivo === "string" ? ` Motivo: ${e.resultado.motivo}` : "";
        const ids = Array.isArray(e.resultado?.version_ids) ? ` Versiones: ${(e.resultado!.version_ids as unknown[]).join(", ")}.` : "";
        return { datos: { cliente_id: c.id, encargo: e }, texto: `Encargo ${e.id} (${e.tipo}): ${e.estado}.${ids}${motivo}`, resultado: "ok" };
      }
      const desde = new Date(ctx.ahora.getTime() - 30 * 86_400_000).toISOString();
      const lista = await ctx.almacen.encargos(c.id, desde, veTodosLosEncargos ? null : yo);
      return {
        datos: { cliente_id: c.id, encargos: lista },
        texto: lista.length ? lista.map((e) => `${e.id} · ${e.tipo} · ${e.estado} · ${e.creado_en}`).join("\n") : `${c.nombre}: sin encargos en 30 días.`,
        resultado: "ok",
      };
    }
    case "brutos": {
      const dias = entero(a, "dias", 30, 1, 365);
      const desde = new Date(ctx.ahora.getTime() - dias * 86_400_000).toISOString();
      const enlaces = await ctx.almacen.brutosEnlace(c.id);
      const pedidos = (await ctx.almacen.encargos(c.id, desde, veTodosLosEncargos ? null : yo))
        .filter((e) => e.tipo === "crear_versiones" && typeof e.datos?.bruto === "string")
        .map((e) => ({ bruto: e.datos.bruto as string, encargo_id: e.id, estado: e.estado, ejecuta: e.ejecuta, creado_en: e.creado_en }));
      return {
        datos: { cliente_id: c.id, enlaces, encargos: pedidos, aviso: AVISO_BRUTOS },
        texto: `${c.nombre}: ${enlaces.length} enlaces de brutos compartidos y ${pedidos.length} brutos pedidos en encargos (${dias} días).${pedidos.length ? `\n${pedidos.map((p) => `«${p.bruto}» · ${p.estado} · encargo ${p.encargo_id}`).join("\n")}` : ""}\n${AVISO_BRUTOS}`,
        resultado: "ok",
      };
    }
    case "logs": {
      const lista = await ctx.almacen.logs(c.id);
      return { datos: { cliente_id: c.id, actividad: lista }, texto: `${c.nombre}: ${lista.length} entradas de actividad.`, resultado: "ok" };
    }
    case "crear_versiones": {
      const datos = {
        bruto: texto(a, "bruto")!,
        estilo: texto(a, "estilo", false) ?? null,
        palabra: texto(a, "palabra", false) ?? null,
        cuantas: entero(a, "cuantas", VERSIONES_DEL_MOTOR, 1, VERSIONES_DEL_MOTOR),
        origen: "mcp",
        clave: ctx.clave.nombre,
      };
      const encargo: EncargoNuevo = { cliente_id: c.id, pedido_por: ctx.clave.persona_id, ejecuta: ctx.clave.persona_id, tipo: "crear_versiones", datos };
      const quedan =
        datos.cuantas === VERSIONES_DEL_MOTOR
          ? `sus ${VERSIONES_DEL_MOTOR} versiones`
          : `sus ${VERSIONES_DEL_MOTOR} versiones y quedarse con ${datos.cuantas === 1 ? "la primera" : `las ${datos.cuantas} primeras`} (las otras se borran)`;
      const que = datos.estilo
        ? `Editar el clip «${datos.bruto}» con el estilo «${datos.estilo}» (como «Editar con un estilo» en la app${datos.palabra ? `, palabra del cierre «${datos.palabra}»` : ""}) y crear del clip editado ${quedan}, en ${c.nombre}. ` +
          "Lo hará tu app cuando esté abierta; si ese estilo no está validado en tu app, el encargo falla y lo dice. El resultado, con la herramienta encargo."
        : `Crear del clip «${datos.bruto}» ${quedan}, sin editar con estilo, en ${c.nombre}. Lo hará tu app cuando esté abierta. El resultado, con la herramienta encargo.`;
      const aviso = datos.estilo ? `${AVISO_GANCHOS} ${AVISO_EDICION}` : AVISO_GANCHOS;
      const llamadas = datos.estilo ? { ganchos: LLAMADAS_GANCHOS, edicion_con_estilo: LLAMADAS_EDICION } : { ganchos: LLAMADAS_GANCHOS };
      return await confirmarOEnseñar(ctx, a, encargo, `${que} ${aviso}`, { llamadas_claude: llamadas });
    }
    case "publicar": {
      const cuenta = await ctx.almacen.cuenta(texto(a, "cuenta")!);
      if (!cuenta || cuenta.cliente_id !== c.id) throw new ErrorHerramienta("cuenta_no_encontrada", "Esa cuenta no es de este cliente. Mira la herramienta cuentas.", "error");
      // Como la RLS de encargo: el clipper solo pide para sí (y solo en su cuenta o en una compartida).
      if (c.rol === "clipper" && cuenta.clipper_id !== ctx.clave.persona_id && !cuenta.compartida) {
        throw new ErrorHerramienta("sin_permiso", "No tienes permiso para publicar en una cuenta de otro clipper.", "sin_permiso");
      }
      const tipo = texto(a, "tipo", false) ?? "trial";
      if (tipo !== "trial" && tipo !== "feed") throw new ErrorHerramienta("dato_malo", "«tipo» es trial o feed.", "error");
      const ejecuta = c.rol === "clipper" ? ctx.clave.persona_id : (cuenta.clipper_id ?? ctx.clave.persona_id);
      const datos = { cuenta_social_id: cuenta.id, version_id: texto(a, "version")!, tipo, descripcion: texto(a, "descripcion", false) ?? null, origen: "mcp", clave: ctx.clave.nombre };
      const encargo: EncargoNuevo = { cliente_id: c.id, pedido_por: ctx.clave.persona_id, ejecuta, tipo: "publicar", datos };
      const que = `Publicar la versión ${datos.version_id} como ${tipo === "trial" ? "Trial Reel" : "feed"} en ${cuenta.red} ${cuenta.usuario} (${c.nombre}). Lo hará la app de quien lleva la cuenta, con las reglas de publicación.`;
      return await confirmarOEnseñar(ctx, a, encargo, que);
    }
  }
  throw new ErrorHerramienta("desconocida", `No conozco la herramienta ${nombre}.`);
}

async function confirmarOEnseñar(ctx: Contexto, a: Json, encargo: EncargoNuevo, que: string, extra: Json = {}): Promise<Resultado> {
  if (a.confirmar !== true) {
    return {
      datos: { vista_previa: true, que_pasara: que, ...extra, encargo: { tipo: encargo.tipo, ejecuta: encargo.ejecuta, datos: encargo.datos }, confirmar: VISTA_PREVIA },
      texto: `VISTA PREVIA (no se ha hecho nada todavía)\n${que}\n${VISTA_PREVIA}`,
      resultado: "vista_previa",
    };
  }
  const hecho = await ctx.almacen.crearEncargo(encargo);
  return {
    datos: { encargo_id: hecho.id, estado: hecho.estado, que_pasara: que },
    texto: `Encargo ${hecho.id} creado (${hecho.estado}). ${que}`,
    resultado: "ok",
  };
}

// ---------- HTTP ----------

export interface Dependencias {
  almacen: Almacen;
  ahora?: () => Date;
}

/**
 * Hallazgo 12d: el límite de 60/min va por clave y solo cuenta las que valen. Los intentos con una clave que no vale
 * (desconocida, revocada o caducada) se cuentan aquí, en memoria del proceso, por IP y por prefijo de clave
 * (mc_live_ + 8): más de LIMITE_FALLOS_POR_MINUTO en un minuto → 429 sin mirar la base. En memoria y sin migración: cada
 * instancia de la función cuenta lo suyo (un tope por instancia; uno global pediría una tabla).
 */
class LimiteFallos {
  private cuentas = new Map<string, { desde: number; n: number }>();
  constructor(private readonly ahora: () => Date) {}
  private vivo(k: string) {
    const t = this.ahora().getTime();
    const c = this.cuentas.get(k);
    if (!c || t - c.desde >= 60_000) return null;
    return c;
  }
  bloqueado(claves: string[]): boolean {
    return claves.some((k) => (this.vivo(k)?.n ?? 0) >= LIMITE_FALLOS_POR_MINUTO);
  }
  fallo(claves: string[]): void {
    if (this.cuentas.size > 10_000) this.cuentas.clear(); // no crece sin fin
    for (const k of claves) {
      const c = this.vivo(k);
      if (c) c.n++;
      else this.cuentas.set(k, { desde: this.ahora().getTime(), n: 1 });
    }
  }
}

function ipDe(req: Request): string {
  const xff = req.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  return req.headers.get("CF-Connecting-IP")?.trim() || xff || req.headers.get("X-Real-IP")?.trim() || "sin-ip";
}

export function crearManejador(deps: Dependencias): (req: Request) => Promise<Response> {
  const ahora = deps.ahora ?? (() => new Date());
  const fallos = new LimiteFallos(ahora);
  return async (req) => {
    const quien: Actividad["quien"] = req.headers.get("X-Mclips-Quien") === "claude_cli" ? "claude_cli" : "claude_mcp";
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") ?? "")?.[1] ?? "";
    const marcas = [`ip:${ipDe(req)}`, `prefijo:${bearer.slice(0, 16)}`];
    const demasiados = () =>
      errorHttp(429, "demasiados_fallos", `Demasiados intentos con una clave que no vale (más de ${LIMITE_FALLOS_POR_MINUTO} por minuto). Espera un minuto.`, { "Retry-After": "60" });
    if (fallos.bloqueado(marcas)) return demasiados();
    if (!bearer.startsWith("mc_live_")) {
      fallos.fallo(marcas);
      return errorHttp(401, "sin_clave", "Falta la clave: Authorization: Bearer mc_live_…");
    }
    const clave = await deps.almacen.usarClave(bearer);
    if (!clave) {
      fallos.fallo(marcas);
      return errorHttp(401, "clave_mala", "Esa clave no existe.");
    }
    const anotar = (a: Partial<Actividad> & { tipo: string; resultado: string }) =>
      deps.almacen
        .anotar({ cliente_id: null, rol: null, detalle: null, ...a, persona_id: clave.persona_id, quien, clave_nombre: clave.nombre, donde: "mcp" })
        .catch((e) => console.error("[mcp] no pude anotar la actividad:", e));
    if (clave.estado !== "activa") {
      fallos.fallo(marcas);
      await anotar({ tipo: "mcp.entrar", resultado: clave.estado });
      return errorHttp(401, `clave_${clave.estado}`, clave.estado === "revocada" ? "Esta clave está revocada." : "Esta clave ha caducado.");
    }
    if (clave.usos_minuto > LIMITE_POR_MINUTO) {
      await anotar({ tipo: "mcp.entrar", resultado: "limite" });
      return errorHttp(429, "demasiadas_peticiones", `Esta clave pasa de ${LIMITE_POR_MINUTO} peticiones por minuto. Espera un poco.`, { "Retry-After": "60" });
    }

    if (req.method === "GET" || req.method === "DELETE") return respuesta(null, 405, { Allow: "POST" });
    if (req.method !== "POST") return respuesta(null, 405, { Allow: "POST" });
    let msg: Json;
    try {
      msg = await req.json();
    } catch {
      return errorRpc(null, -32700, "JSON no válido.", 400);
    }
    if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return errorRpc((msg as Json | null)?.id, -32600, "Petición JSON-RPC no válida.", 400);
    }
    if (msg.id === undefined) return respuesta(null, 202); // notificación (p. ej. notifications/initialized)
    const params = (msg.params ?? {}) as Json;
    const ok = (result: unknown) => respuesta({ jsonrpc: "2.0", id: msg.id, result });

    switch (msg.method) {
      case "initialize": {
        const pedida = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        return ok({
          protocolVersion: VERSIONES_MCP.includes(pedida) ? pedida : VERSIONES_MCP[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "maestria-clips", version: "2.0.0" },
          instructions: "Maestria Clips: métricas (lo ganado en el periodo, como la pantalla), versiones, brutos, encargo (estado y resultado), clippers, cuentas, crear versiones, publicar (vista previa y confirmar: true) y logs. Cada uso queda en Logs con el nombre de la clave.",
        });
      }
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: listaHerramientas() });
      case "tools/call": {
        const nombre = typeof params.name === "string" ? params.name : "";
        if (!HERRAMIENTAS.some((h) => h.nombre === nombre)) return errorRpc(msg.id, -32602, `No conozco la herramienta «${nombre}».`);
        const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Json;
        const ctx: Contexto = { almacen: deps.almacen, clave, quien, ahora: ahora(), cliente_id: null, rol: null };
        const detalle = Object.fromEntries(Object.entries(args).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v)));
        try {
          const r = await ejecutar(ctx, nombre, args);
          await anotar({ cliente_id: ctx.cliente_id, rol: ctx.rol, tipo: `mcp.${nombre}`, resultado: r.resultado, detalle });
          return ok({ content: [{ type: "text", text: r.texto }], structuredContent: r.datos });
        } catch (e) {
          const err = e instanceof ErrorHerramienta ? e : new ErrorHerramienta("error_interno", "Algo salió mal en el servidor. Queda anotado.");
          if (!(e instanceof ErrorHerramienta)) console.error("[mcp]", e);
          await anotar({ cliente_id: ctx.cliente_id, rol: ctx.rol, tipo: `mcp.${nombre}`, resultado: err.resultado, detalle: { ...detalle, codigo: err.codigo } });
          return ok({ isError: true, content: [{ type: "text", text: err.message }], structuredContent: { error: { codigo: err.codigo, mensaje: err.message } } });
        }
      }
      default:
        return errorRpc(msg.id, -32601, `Método no soportado: ${msg.method}.`);
    }
  };
}
