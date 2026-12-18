// Función mcp con un almacén falso en memoria (el de verdad habla con PostgREST: lo prueba la pasada servida).
// Casos del plan (A8): clave de solo lectura de navarro → métricas de Hugo OK y publicar «sin permiso»; revocada o
// caducada → 401; publicar sin confirmar → vista previa y ningún encargo; con confirmar → encargo pendiente;
// 61 llamadas en un minuto → 429; y el Review Focus 5 (manda el menor de clave y rol).
import { assert, assertEquals, assertParte } from "./afirmar.ts";
import { type Actividad, type Almacen, type ClaveUsada, crearManejador, type EncargoNuevo } from "./nucleo.ts";

const HUGO = "01JCJ0HN000000000000000000";
const CRIS = "01JCCR1S000000000000000000";
const P = {
  fernando: "00000000-0000-4000-a000-000000000001",
  luis: "00000000-0000-4000-a000-000000000002",
  navarro: "00000000-0000-4000-a000-000000000003",
  mateo: "00000000-0000-4000-a000-000000000005",
  lucia: "00000000-0000-4000-a000-000000000006",
  coord: "00000000-0000-4000-a000-000000000007",
};

interface ClaveFalsa {
  id: string;
  persona_id: string;
  nombre: string;
  permisos: string[];
  estado: ClaveUsada["estado"];
  usos: number;
}

function almacenFalso() {
  const claves = new Map<string, ClaveFalsa>();
  const membresias = [
    { persona_id: P.luis, cliente_id: HUGO, rol: "admin", en_prueba: false, responsable_id: null as string | null },
    { persona_id: P.navarro, cliente_id: HUGO, rol: "director", en_prueba: true, responsable_id: null },
    // Hallazgo 11: el admin de clippers coord lleva a mateo (responsable_id), no a lucía.
    { persona_id: P.mateo, cliente_id: HUGO, rol: "clipper", en_prueba: true, responsable_id: P.coord },
    { persona_id: P.lucia, cliente_id: HUGO, rol: "clipper", en_prueba: false, responsable_id: null },
    { persona_id: P.coord, cliente_id: HUGO, rol: "admin_clippers", en_prueba: false, responsable_id: null },
  ];
  const actividades: Actividad[] = [];
  const encargos: (EncargoNuevo & { id: string; estado: string; resultado?: Record<string, unknown> | null; actualizado_en?: string; creado_en?: string })[] = [];
  const enlaces = [{ id: "BE1", cliente_id: HUGO, persona_id: P.lucia, url: "https://drive.google.com/x", titulo: "Charla", creado_en: new Date().toISOString() }];
  const publicaciones = [
    // `vistas` = lo GANADO en la ventana (como ganado_en). PUB-VIEJA es de 2020 y no ganó nada; PUB-ANTIGUA es de 2020
    // pero ganó 40 en la ventana: la pantalla la cuenta (metricas_por), así que el MCP también.
    { id: "PUB-MATEO", cliente_id: HUGO, persona_id: P.mateo, tipo: "trial", publicada_en: new Date().toISOString(), vistas: 1200 },
    { id: "PUB-LUCIA", cliente_id: HUGO, persona_id: P.lucia, tipo: "feed", publicada_en: new Date().toISOString(), vistas: 800 },
    { id: "PUB-VIEJA", cliente_id: HUGO, persona_id: P.lucia, tipo: "feed", publicada_en: "2020-01-01T00:00:00Z", vistas: 0 },
    { id: "PUB-ANTIGUA", cliente_id: HUGO, persona_id: P.lucia, tipo: "feed", publicada_en: "2020-01-01T00:00:00Z", vistas: 40 },
    { id: "PUB-CRIS", cliente_id: CRIS, persona_id: P.fernando, tipo: "feed", publicada_en: new Date().toISOString(), vistas: 3 },
  ];
  // U2: lo que lee la herramienta versiones (version_id = id local del equipo que publicó).
  const publicadas = [
    { publicacion_id: "PUB-MATEO", version_id: "VER-MATEO", cuenta_social_id: "CUENTA-MATEO", persona_id: P.mateo, cliente_id: HUGO, tipo: "trial", estado: "publicada", publicada_en: new Date().toISOString(), creado_en: new Date().toISOString() },
    { publicacion_id: "PUB-LUCIA", version_id: "VER-LUCIA", cuenta_social_id: "CUENTA-OFICIAL", persona_id: P.lucia, cliente_id: HUGO, tipo: "feed", estado: "programada", publicada_en: null, creado_en: new Date().toISOString() },
    { publicacion_id: "PUB-VIEJA", version_id: "VER-VIEJA", cuenta_social_id: "CUENTA-OFICIAL", persona_id: P.lucia, cliente_id: HUGO, tipo: "feed", estado: "publicada", publicada_en: "2020-01-01T00:00:00Z", creado_en: "2020-01-01T00:00:00Z" },
    { publicacion_id: "PUB-CRIS", version_id: "VER-CRIS", cuenta_social_id: "x", persona_id: P.fernando, cliente_id: CRIS, tipo: "feed", estado: "publicada", publicada_en: new Date().toISOString(), creado_en: new Date().toISOString() },
  ];
  const cuentas = [
    { id: "CUENTA-MATEO", cliente_id: HUGO, red: "instagram", usuario: "@mateo", clipper_id: P.mateo, compartida: false },
    { id: "CUENTA-OFICIAL", cliente_id: HUGO, red: "instagram", usuario: "@hugo", clipper_id: null, compartida: true },
  ];
  const almacen: Almacen = {
    usarClave(clave) {
      const c = claves.get(clave);
      if (!c) return Promise.resolve(null);
      if (c.estado === "activa") c.usos++;
      return Promise.resolve({ id: c.id, persona_id: c.persona_id, nombre: c.nombre, permisos: c.permisos, estado: c.estado, usos_minuto: c.estado === "activa" ? c.usos : 0 });
    },
    persona(id) {
      return Promise.resolve({ id, es_superadmin: id === P.fernando, estado: "activa" });
    },
    membresias(persona) {
      return Promise.resolve(membresias.filter((m) => m.persona_id === persona));
    },
    clientes() {
      return Promise.resolve([{ id: HUGO, nombre: "Hugo · Digital Guidance" }, { id: CRIS, nombre: "Fernando Ortiz" }]);
    },
    metricas(cliente) {
      return Promise.resolve(
        publicaciones
          .filter((p) => p.cliente_id === cliente)
          .map((p) => ({ publicacion_id: p.id, tipo: p.tipo, persona_id: p.persona_id, cuenta_social_id: "x", publicada_en: p.publicada_en, vistas: p.vistas, likes: 0, comentarios: 0, compartidos: 0 })),
      );
    },
    clippers(cliente, responsable) {
      return Promise.resolve(
        membresias
          .filter((m) => m.cliente_id === cliente && m.rol === "clipper" && (!responsable || m.responsable_id === responsable))
          .map((m) => ({ persona_id: m.persona_id, nombre: m.persona_id, en_prueba: m.en_prueba })),
      );
    },
    encargo(id) {
      const e = encargos.find((x) => x.id === id);
      return Promise.resolve(e ? { resultado: null, creado_en: "ahora", actualizado_en: "ahora", ...e } : null);
    },
    encargos(cliente, desde, persona) {
      return Promise.resolve(
        encargos
          .filter((e) => e.cliente_id === cliente && (e.creado_en ?? new Date().toISOString()) >= desde && (!persona || e.pedido_por === persona || e.ejecuta === persona))
          .map((e) => ({ resultado: null, creado_en: new Date().toISOString(), actualizado_en: "ahora", ...e })),
      );
    },
    brutosEnlace(cliente) {
      return Promise.resolve(enlaces.filter((e) => e.cliente_id === cliente));
    },
    cuentas(cliente, soloClipper) {
      return Promise.resolve(cuentas.filter((c) => c.cliente_id === cliente && (!soloClipper || c.clipper_id === soloClipper || c.compartida)));
    },
    cuenta(id) {
      return Promise.resolve(cuentas.find((c) => c.id === id) ?? null);
    },
    logs(cliente) {
      return Promise.resolve(actividades.filter((a) => a.cliente_id === cliente).map((a) => ({ ...a, creado_en: "ahora" })));
    },
    publicaciones(cliente, desde, personas) {
      return Promise.resolve(
        publicadas
          .filter((p) => p.cliente_id === cliente && p.creado_en >= desde && (!personas || personas.includes(p.persona_id)))
          .map(({ cliente_id: _c, ...p }) => p),
      );
    },
    encargosVersiones(cliente, desde, soloPersona) {
      return Promise.resolve(
        encargos
          .filter((e) => e.cliente_id === cliente && e.tipo === "crear_versiones" && e.estado === "hecho" && (e.actualizado_en ?? "") >= desde)
          .filter((e) => !soloPersona || e.pedido_por === soloPersona || e.ejecuta === soloPersona)
          .map((e) => ({ encargo_id: e.id, pedido_por: e.pedido_por, ejecuta: e.ejecuta, datos: e.datos, resultado: e.resultado ?? null, hecho_en: e.actualizado_en! })),
      );
    },
    crearEncargo(e) {
      const nuevo = { ...e, id: `ENC-${encargos.length + 1}`, estado: "pendiente" };
      encargos.push(nuevo);
      return Promise.resolve({ id: nuevo.id, estado: nuevo.estado });
    },
    anotar(a) {
      actividades.push(a);
      return Promise.resolve();
    },
  };
  let n = 0;
  function clave(persona: string, permisos: string[], estado: ClaveUsada["estado"] = "activa", nombre = `clave ${++n}`) {
    const texto = `mc_live_prueba${String(++n).padStart(30, "0")}`;
    claves.set(texto, { id: `K${n}`, persona_id: persona, nombre, permisos, estado, usos: 0 });
    return texto;
  }
  return { almacen, actividades, encargos, membresias, clave };
}

let idRpc = 0;
async function rpc(h: (r: Request) => Promise<Response>, clave: string | null, method: string, params?: unknown, cabeceras: Record<string, string> = {}) {
  const r = await h(
    new Request("http://local/functions/v1/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(clave ? { Authorization: `Bearer ${clave}` } : {}), ...cabeceras },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++idRpc, method, ...(params === undefined ? {} : { params }) }),
    }),
  );
  const texto = await r.text();
  return { estado: r.status, cabeceras: r.headers, cuerpo: texto ? JSON.parse(texto) : null };
}

async function herramienta(h: (r: Request) => Promise<Response>, clave: string, nombre: string, args: Record<string, unknown>, cabeceras: Record<string, string> = {}) {
  const r = await rpc(h, clave, "tools/call", { name: nombre, arguments: args }, cabeceras);
  assertEquals(r.estado, 200, `tools/call ${nombre}`);
  return r.cuerpo.result as { isError?: boolean; structuredContent: Record<string, unknown>; content: { type: string; text: string }[] };
}

Deno.test("sin Authorization, con otra cosa que mc_live_ o con una clave que no existe: 401", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  assertEquals((await rpc(h, null, "tools/list")).estado, 401);
  assertEquals((await rpc(h, "eyJhbGciOi.jwt.cualquiera", "tools/list")).estado, 401);
  assertEquals((await rpc(h, "mc_live_noexiste", "tools/list")).estado, 401);
});

Deno.test("clave revocada o caducada: 401 y queda en Logs con su nombre", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const revocada = f.clave(P.navarro, ["leer_metricas"], "revocada", "Claude de Navarro");
  const caducada = f.clave(P.navarro, ["leer_metricas"], "caducada", "CLI vieja");
  const r1 = await rpc(h, revocada, "tools/call", { name: "metricas", arguments: { cliente: "hugo" } });
  assertEquals(r1.estado, 401);
  assertEquals(r1.cuerpo.error.codigo, "clave_revocada");
  const r2 = await rpc(h, caducada, "tools/list");
  assertEquals(r2.estado, 401);
  assertEquals(r2.cuerpo.error.codigo, "clave_caducada");
  assertParte(f.actividades[0], { quien: "claude_mcp", clave_nombre: "Claude de Navarro", persona_id: P.navarro, resultado: "revocada", donde: "mcp" });
  assertParte(f.actividades[1], { clave_nombre: "CLI vieja", resultado: "caducada" });
});

Deno.test("initialize y tools/list hablan MCP (JSON-RPC por HTTP)", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"]);
  const ini = await rpc(h, k, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "1" } });
  assertEquals(ini.estado, 200);
  assertParte(ini.cuerpo, { jsonrpc: "2.0" });
  assertEquals(ini.cuerpo.result.protocolVersion, "2025-06-18");
  assert(ini.cuerpo.result.capabilities.tools);
  assertEquals(ini.cuerpo.result.serverInfo.name, "maestria-clips");
  const lista = await rpc(h, k, "tools/list");
  const nombres = (lista.cuerpo.result.tools as { name: string }[]).map((t) => t.name);
  for (const n of ["clientes", "metricas", "clippers", "cuentas", "crear_versiones", "publicar", "logs"]) assert(nombres.includes(n), `falta ${n}`);
  const noti = await h(new Request("http://local/mcp", { method: "POST", headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }));
  assertEquals(noti.status, 202);
  const get = await h(new Request("http://local/mcp", { method: "GET", headers: { Authorization: `Bearer ${k}` } }));
  assertEquals(get.status, 405);
});

Deno.test("clave de solo lectura de navarro: métricas de Hugo (por nombre) OK y en Logs", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"], "activa", "Solo lectura");
  const r = await herramienta(h, k, "metricas", { cliente: "hugo", dias: 7 });
  assertEquals(r.isError, undefined);
  // Como la pantalla (metricas_por): cuentan las que ganaron algo en el periodo (PUB-ANTIGUA, de 2020, ganó 40) y no la
  // que no ganó nada ni se publicó en él (PUB-VIEJA).
  assertParte(r.structuredContent, { cliente_id: HUGO, dias: 7, publicaciones: 3, vistas: 2040 });
  assert(r.content[0].text.includes("2040"));
  assert(r.content[0].text.includes("ganado"));
  const a = f.actividades.at(-1)!;
  assertParte(a, { quien: "claude_mcp", clave_nombre: "Solo lectura", persona_id: P.navarro, rol: "director", cliente_id: HUGO, tipo: "mcp.metricas", donde: "mcp", resultado: "ok" });
});

Deno.test("clave de solo lectura de navarro: publicar dice «sin permiso», sin encargo y en Logs", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"]);
  const r = await herramienta(h, k, "publicar", { cliente: HUGO, cuenta: "CUENTA-MATEO", version: "V1", confirmar: true });
  assertEquals(r.isError, true);
  assertEquals((r.structuredContent.error as { codigo: string }).codigo, "sin_permiso");
  assert(r.content[0].text.toLowerCase().includes("no tienes permiso"));
  assertEquals(f.encargos.length, 0);
  assertParte(f.actividades.at(-1), { tipo: "mcp.publicar", resultado: "sin_permiso" });
});

Deno.test("publicar sin confirmar: vista previa y ningún encargo; con confirmar: true, encargo pendiente para el dueño de la cuenta", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas", "publicar"]);
  const previa = await herramienta(h, k, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", tipo: "trial" });
  assertEquals(previa.isError, undefined);
  assertParte(previa.structuredContent, { vista_previa: true, confirmar: "Repite la llamada con confirmar: true para hacerlo." });
  assertParte(previa.structuredContent.encargo, { tipo: "publicar", ejecuta: P.mateo });
  assertEquals(f.encargos.length, 0);
  assertParte(f.actividades.at(-1), { resultado: "vista_previa" });

  const hecho = await herramienta(h, k, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", tipo: "trial", confirmar: true });
  assertEquals(hecho.isError, undefined);
  assertParte(hecho.structuredContent, { encargo_id: "ENC-1", estado: "pendiente" });
  assertEquals(f.encargos.length, 1);
  assertParte(f.encargos[0], { cliente_id: HUGO, pedido_por: P.navarro, ejecuta: P.mateo, tipo: "publicar" });
  assertParte(f.encargos[0].datos, { cuenta_social_id: "CUENTA-MATEO", version_id: "V1", tipo: "trial", origen: "mcp" });
  assertParte(f.actividades.at(-1), { resultado: "ok", tipo: "mcp.publicar" });
});

Deno.test("crear versiones: vista previa sin confirmar; con confirmar, encargo para la persona de la clave", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.lucia, ["crear_versiones"]);
  const previa = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "video.mp4", estilo: "viral2" });
  assertEquals(previa.structuredContent.vista_previa, true);
  assertEquals(f.encargos.length, 0);
  const hecho = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "video.mp4", estilo: "viral2", confirmar: true });
  assertEquals(hecho.structuredContent.estado, "pendiente");
  assertParte(f.encargos[0], { tipo: "crear_versiones", pedido_por: P.lucia, ejecuta: P.lucia });
  assertParte(f.encargos[0].datos, { bruto: "video.mp4", estilo: "viral2" });
});

Deno.test("Review Focus 5: la clave pide más que el rol → manda el rol (clipper en prueba no publica; clipper no ve logs)", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.mateo, ["leer_metricas", "publicar", "ver_logs", "leer_clippers"]);
  for (const [nombre, args] of [
    ["publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", confirmar: true }],
    ["logs", { cliente: "hugo" }],
    ["clippers", { cliente: "hugo" }],
  ] as const) {
    const r = await herramienta(h, k, nombre, args);
    assertEquals((r.structuredContent.error as { codigo: string } | undefined)?.codigo, "sin_permiso", nombre);
  }
  assertEquals(f.encargos.length, 0);
});

Deno.test("clipper en prueba con clave de publicar: «sin permiso: en prueba, envíalo a revisión» y ningún encargo; con el check, sí", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.mateo, ["publicar"]);
  const r = await herramienta(h, k, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", confirmar: true });
  assertEquals((r.structuredContent.error as { codigo: string }).codigo, "sin_permiso");
  assert(r.content[0].text.toLowerCase().startsWith("sin permiso: en prueba, envíalo a revisión"), r.content[0].text);
  assertEquals(f.encargos.length, 0);
  // Le dan el check (en_prueba = false): la siguiente llamada ya puede.
  f.membresias.find((m) => m.persona_id === P.mateo)!.en_prueba = false;
  const ok = await herramienta(h, k, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", confirmar: true });
  assertEquals(ok.structuredContent.estado, "pendiente");
  assertParte(f.encargos[0], { ejecuta: P.mateo, pedido_por: P.mateo });
});

Deno.test("Review Focus 5: el rol bajó después de crear la clave → la siguiente llamada ya usa el rol nuevo", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.luis, ["ver_logs"]);
  assertEquals((await herramienta(h, k, "logs", { cliente: "hugo" })).isError, undefined);
  f.membresias.find((m) => m.persona_id === P.luis)!.rol = "clipper";
  const r = await herramienta(h, k, "logs", { cliente: "hugo" });
  assertEquals((r.structuredContent.error as { codigo: string }).codigo, "sin_permiso");
});

Deno.test("el clipper con clave de métricas solo ve lo suyo", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.mateo, ["leer_metricas"]);
  const r = await herramienta(h, k, "metricas", { cliente: "hugo", dias: 7 });
  assertParte(r.structuredContent, { publicaciones: 1, vistas: 1200 });
});

Deno.test("un cliente sin membresía: sin acceso (aunque el nombre exista)", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"]);
  const r = await herramienta(h, k, "metricas", { cliente: "fernando", dias: 7 });
  assertEquals((r.structuredContent.error as { codigo: string }).codigo, "cliente_no_encontrado");
  const lista = await herramienta(h, k, "clientes", {});
  assertEquals((lista.structuredContent.clientes as { id: string }[]).map((c) => c.id), [HUGO]);
});

Deno.test("61 llamadas en un minuto: la 61 da 429 con Retry-After y queda en Logs", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"], "activa", "Rápida");
  for (let i = 0; i < 60; i++) assertEquals((await rpc(h, k, "ping")).estado, 200);
  const r = await rpc(h, k, "ping");
  assertEquals(r.estado, 429);
  assertEquals(r.cuerpo.error.codigo, "demasiadas_peticiones");
  assert(r.cabeceras.get("Retry-After"));
  assertParte(f.actividades.at(-1), { clave_nombre: "Rápida", resultado: "limite" });
});

Deno.test("desde el CLI (X-Mclips-Quien: claude_cli) el log lo dice", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"]);
  await herramienta(h, k, "metricas", { cliente: "hugo" }, { "X-Mclips-Quien": "claude_cli" });
  assertParte(f.actividades.at(-1), { quien: "claude_cli" });
  await herramienta(h, k, "metricas", { cliente: "hugo" }, { "X-Mclips-Quien": "otra_cosa" });
  assertParte(f.actividades.at(-1), { quien: "claude_mcp" });
});

Deno.test("herramienta desconocida o JSON roto: error JSON-RPC, no 500", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"]);
  const r = await rpc(h, k, "tools/call", { name: "borrar_todo", arguments: {} });
  assertEquals(r.cuerpo.error.code, -32602);
  const roto = await h(new Request("http://local/mcp", { method: "POST", headers: { Authorization: `Bearer ${k}` }, body: "{no" }));
  assertEquals(roto.status, 400);
  assertEquals((await roto.json()).error.code, -32700);
});

// T5: los `datos` exactos de cada encargo (contracts/central.md, «datos de cada encargo»). La app los lee en
// app/src/lib/central/encargos.ts; app/pruebas/lib/encargos.test.ts («encargos del MCP remoto») usa estos mismos.
Deno.test("los datos del encargo crear_versiones y publicar son exactamente los del contrato", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const kv = f.clave(P.lucia, ["crear_versiones", "publicar"], "activa", "Claude de Lucía");
  await herramienta(h, kv, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", estilo: "Salvaje", palabra: "GUIA", cuantas: 2, confirmar: true });
  await herramienta(h, kv, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", confirmar: true });
  const kp = f.clave(P.navarro, ["publicar"], "activa", "Claude de Navarro");
  await herramienta(h, kp, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", tipo: "feed", descripcion: "Texto del MCP #clips", confirmar: true });
  await herramienta(h, kp, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", confirmar: true });
  assertEquals(f.encargos[0].datos, { bruto: "charla.mp4", estilo: "Salvaje", palabra: "GUIA", cuantas: 2, origen: "mcp", clave: "Claude de Lucía" });
  assertEquals(f.encargos[1].datos, { bruto: "charla.mp4", estilo: null, palabra: null, cuantas: 5, origen: "mcp", clave: "Claude de Lucía" });
  assertEquals(f.encargos[2].datos, { cuenta_social_id: "CUENTA-MATEO", version_id: "V1", tipo: "feed", descripcion: "Texto del MCP #clips", origen: "mcp", clave: "Claude de Navarro" });
  assertEquals(f.encargos[3].datos, { cuenta_social_id: "CUENTA-MATEO", version_id: "V1", tipo: "trial", descripcion: null, origen: "mcp", clave: "Claude de Navarro" });
});

// U2: el encargo publicar pide un version_id (id local del equipo que ejecuta). La herramienta versiones enseña los que
// ya conoce el central para poder elegirlo: los de las publicaciones y los del resultado de crear_versiones hechos.
function encargoHecho(f: ReturnType<typeof almacenFalso>, id: string, persona: string, resultado: Record<string, unknown>) {
  f.encargos.push({ id, cliente_id: HUGO, pedido_por: persona, ejecuta: persona, tipo: "crear_versiones", datos: { bruto: "charla.mp4" }, estado: "hecho", resultado, actualizado_en: new Date().toISOString() });
}

Deno.test("versiones: está en tools/list y su descripción dice que las versiones sin publicar no están en el central", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.navarro, ["leer_metricas"]);
  const lista = await rpc(h, k, "tools/list");
  const v = (lista.cuerpo.result.tools as { name: string; description: string; inputSchema: { required: string[] } }[]).find((t) => t.name === "versiones");
  assert(v, "falta versiones");
  assert(v.description.includes("version_id"), v.description);
  assert(v.description.toLowerCase().includes("no publicadas"), v.description);
  assertEquals(v.inputSchema.required, ["cliente"]);
});

Deno.test("versiones con clave de leer métricas (director): publicaciones con version_id, cuenta, tipo, estado y fecha, y encargos hechos", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  encargoHecho(f, "ENC-H1", P.lucia, { trabajo_id: "T1", version_ids: ["VER-A", "VER-B"] });
  encargoHecho(f, "ENC-H2", P.navarro, { trabajo_id: "T2" });
  f.encargos.push({ id: "ENC-P", cliente_id: HUGO, pedido_por: P.navarro, ejecuta: P.navarro, tipo: "crear_versiones", datos: {}, estado: "pendiente", actualizado_en: new Date().toISOString() });
  const k = f.clave(P.navarro, ["leer_metricas"], "activa", "Solo lectura");
  const r = await herramienta(h, k, "versiones", { cliente: "hugo" });
  assertEquals(r.isError, undefined);
  assertParte(r.structuredContent, { cliente_id: HUGO, dias: 30 });
  const pubs = r.structuredContent.publicaciones as Record<string, unknown>[];
  assertEquals(pubs.map((p) => p.version_id), ["VER-MATEO", "VER-LUCIA"]);
  assertParte(pubs[1], { version_id: "VER-LUCIA", cuenta_social_id: "CUENTA-OFICIAL", tipo: "feed", estado: "programada", publicada_en: null });
  // 3.3 (DECISIONES-dueño-2026-12-16): el director ve todos los encargos de su cliente (como encargo_leer), también el de Lucía.
  const encs = r.structuredContent.encargos_versiones as Record<string, unknown>[];
  assertEquals(encs.map((e) => e.encargo_id).sort(), ["ENC-H1", "ENC-H2"]);
  const h2 = encs.find((e) => e.encargo_id === "ENC-H2")!;
  assertEquals(h2.version_ids, []);
  assertParte(h2.resultado, { trabajo_id: "T2" });
  assert(String(r.structuredContent.aviso).toLowerCase().includes("no publicadas"));
  assert(r.content[0].text.includes("VER-MATEO"));
  assertParte(f.actividades.at(-1), { tipo: "mcp.versiones", resultado: "ok", cliente_id: HUGO, rol: "director", clave_nombre: "Solo lectura" });
  assertEquals(f.encargos.length, 3, "solo lee: no crea encargos");
});

Deno.test("versiones: el admin ve todos los encargos hechos y los ids de versiones de su resultado", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  encargoHecho(f, "ENC-H1", P.lucia, { trabajo_id: "T1", version_ids: ["VER-A", "VER-B"] });
  const r = await herramienta(h, f.clave(P.luis, ["leer_metricas"]), "versiones", { cliente: "hugo", dias: 7 });
  const encs = r.structuredContent.encargos_versiones as Record<string, unknown>[];
  assertEquals(encs.length, 1);
  assertParte(encs[0], { encargo_id: "ENC-H1", bruto: "charla.mp4", version_ids: ["VER-A", "VER-B"] });
  assert(r.content[0].text.includes("VER-A"));
});

Deno.test("versiones: el clipper solo ve sus publicaciones y sus encargos", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  encargoHecho(f, "ENC-L", P.lucia, { trabajo_id: "T1" });
  encargoHecho(f, "ENC-M", P.mateo, { trabajo_id: "T2" });
  const r = await herramienta(h, f.clave(P.mateo, ["leer_metricas"]), "versiones", { cliente: "hugo" });
  assertEquals((r.structuredContent.publicaciones as { version_id: string }[]).map((p) => p.version_id), ["VER-MATEO"]);
  assertEquals((r.structuredContent.encargos_versiones as { encargo_id: string }[]).map((e) => e.encargo_id), ["ENC-M"]);
});

Deno.test("versiones sin leer_metricas en la clave: sin permiso", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const r = await herramienta(h, f.clave(P.navarro, ["publicar"]), "versiones", { cliente: "hugo" });
  assertEquals((r.structuredContent.error as { codigo: string }).codigo, "sin_permiso");
});

// ---------- Hallazgo 11: el alcance de cada herramienta por rol, como la RLS / las funciones de la app ----------

Deno.test("hallazgo 11 · clippers: el admin de clippers solo ve los suyos (responsable_id) y sin email; el director, todos", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const coord = await herramienta(h, f.clave(P.coord, ["leer_clippers"]), "clippers", { cliente: "hugo" });
  assertEquals((coord.structuredContent.clippers as { persona_id: string }[]).map((c) => c.persona_id), [P.mateo]);
  assert(!JSON.stringify(coord.structuredContent).includes("email"));
  const dir = await herramienta(h, f.clave(P.navarro, ["leer_clippers"]), "clippers", { cliente: "hugo" });
  assertEquals((dir.structuredContent.clippers as { persona_id: string }[]).map((c) => c.persona_id).sort(), [P.mateo, P.lucia].sort());
  // El clipper no tiene «invitar»: sin permiso (como resumen_clippers, que solo le daría su fila).
  const cl = await herramienta(h, f.clave(P.lucia, ["leer_clippers"]), "clippers", { cliente: "hugo" });
  assertEquals((cl.structuredContent.error as { codigo: string }).codigo, "sin_permiso");
});

Deno.test("hallazgo 11 · metricas: admin de clippers = lo suyo y lo de sus clippers; clipper = lo suyo; director = todo", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  assertParte((await herramienta(h, f.clave(P.coord, ["leer_metricas"]), "metricas", { cliente: "hugo" })).structuredContent, { publicaciones: 1, vistas: 1200 });
  assertParte((await herramienta(h, f.clave(P.lucia, ["leer_metricas"]), "metricas", { cliente: "hugo" })).structuredContent, { publicaciones: 2, vistas: 840 });
  assertParte((await herramienta(h, f.clave(P.navarro, ["leer_metricas"]), "metricas", { cliente: "hugo" })).structuredContent, { publicaciones: 3, vistas: 2040 });
});

Deno.test("hallazgo 11 · versiones: el admin de clippers ve las publicaciones de sus clippers, no las de los demás", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const r = await herramienta(h, f.clave(P.coord, ["leer_metricas"]), "versiones", { cliente: "hugo" });
  assertEquals((r.structuredContent.publicaciones as { version_id: string }[]).map((p) => p.version_id), ["VER-MATEO"]);
});

Deno.test("hallazgo 11 · cuentas: el clipper no gestiona cuentas; el admin de clippers ve todas las del cliente (como cuenta_social_leer)", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  assertEquals(((await herramienta(h, f.clave(P.lucia, ["gestionar_cuentas"]), "cuentas", { cliente: "hugo" })).structuredContent.error as { codigo: string }).codigo, "sin_permiso");
  assertEquals(((await herramienta(h, f.clave(P.coord, ["gestionar_cuentas"]), "cuentas", { cliente: "hugo" })).structuredContent.cuentas as unknown[]).length, 2);
});

Deno.test("hallazgo 11 · logs, crear_versiones y publicar: el admin de clippers no puede (tabla §5)", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.coord, ["ver_logs", "crear_versiones", "publicar"]);
  for (const [n, a] of [["logs", { cliente: "hugo" }], ["crear_versiones", { cliente: "hugo", bruto: "x.mp4", confirmar: true }], ["publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V", confirmar: true }]] as const) {
    assertEquals(((await herramienta(h, k, n, a)).structuredContent.error as { codigo: string }).codigo, "sin_permiso", n);
  }
  assertEquals(f.encargos.length, 0);
});

// ---------- Hallazgo 12a: estilo y cuantas ----------

Deno.test("hallazgo 12a · crear_versiones: la vista previa dice exactamente lo que hará (editar con el estilo, 5 versiones, se queda con N)", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.lucia, ["crear_versiones"]);
  const con = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", estilo: "viral2", cuantas: 2 });
  const que = con.structuredContent.que_pasara as string;
  assert(que.includes("Editar el clip «charla.mp4» con el estilo «viral2»"), que);
  assert(que.includes("sus 5 versiones y quedarse con las 2 primeras"), que);
  const sin = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4" });
  assert((sin.structuredContent.que_pasara as string).includes("sus 5 versiones, sin editar con estilo"), sin.structuredContent.que_pasara as string);
  for (const cuantas of [0, 6, 10]) {
    const r = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", cuantas });
    assertEquals((r.structuredContent.error as { codigo: string }).codigo, "dato_malo", String(cuantas));
  }
  assertEquals(f.encargos.length, 0);
});

// Ganchos que aprenden (diseño 2026-12-16 §4 y §10): el central no sabe si la app que hace el encargo tiene encendido
// «Ganchos que aprenden» (marca.ganchos_ia es local), así que la vista previa dice las dos cosas.
Deno.test("ganchos 3.6 · crear_versiones: la vista previa dice las llamadas a Claude de los ganchos (1 por clip si en la app están encendidos, 0 si no) y, con estilo, las de la edición", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.lucia, ["crear_versiones"]);
  const ganchos = {
    encendidos: 1,
    apagados: 0,
    como_mucho: 2,
    depende_de: "«Ganchos que aprenden» en la app que hace el encargo",
    tope: "cuentan en el tope diario de Claude de esa app; al llegar al tope o si Claude falla, usa plantillas",
  };
  // Sin estilo: solo los ganchos.
  const sin = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4" });
  assertEquals(sin.structuredContent.llamadas_claude, { ganchos });
  const queSin = sin.structuredContent.que_pasara as string;
  assert(queSin.includes("Para los ganchos: si en tu app están encendidos «Ganchos que aprenden», gasta 1 llamada a tu Claude por clip"), queSin);
  assert(queSin.includes("si están apagados, 0."), queSin);
  assert(!queSin.includes("gráficos"), queSin);
  assert(sin.content[0].text.includes("1 llamada a tu Claude"), sin.content[0].text);
  // Con estilo: la edición puede usar Claude aunque los ganchos estén apagados.
  const con = await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", estilo: "viral2", cuantas: 2 });
  assertEquals(con.structuredContent.llamadas_claude, {
    ganchos,
    edicion_con_estilo: { graficos_como_mucho: 2, broll_como_mucho: 2, depende_de: "que el estilo traiga gráficos o B-roll; no depende de «Ganchos que aprenden»" },
  });
  const queCon = con.structuredContent.que_pasara as string;
  assert(queCon.includes("Para los ganchos: si en tu app están encendidos"), queCon);
  assert(queCon.includes("La edición con el estilo usa además tu Claude si el estilo trae gráficos (hasta 2 llamadas) o B-roll (hasta 2), aunque los ganchos estén apagados."), queCon);
  // Solo crear_versiones: publicar no llama a Claude.
  const p = await herramienta(h, f.clave(P.navarro, ["publicar"]), "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1" });
  assertEquals(p.structuredContent.vista_previa, true);
  assertEquals(p.structuredContent.llamadas_claude, undefined);
  assert(!(p.structuredContent.que_pasara as string).includes("Claude"));
  assertEquals(f.encargos.length, 0);
});

// ---------- Hallazgo 12b: encargo y brutos ----------

Deno.test("hallazgo 12b · encargo: estado y resultado (ids de versiones) de uno propio; el de otro no existe para ti; sin id, la lista", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const kl = f.clave(P.lucia, ["crear_versiones"]);
  const hecho = await herramienta(h, kl, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", confirmar: true });
  const id = hecho.structuredContent.encargo_id as string;
  Object.assign(f.encargos[0], { estado: "hecho", resultado: { trabajo_id: "T", version_ids: ["V1", "V2"] } });
  const r = await herramienta(h, kl, "encargo", { cliente: "hugo", id });
  assertParte(r.structuredContent.encargo, { id, estado: "hecho", tipo: "crear_versiones" });
  assert(r.content[0].text.includes("V1, V2"), r.content[0].text);
  // Mateo (clipper) no lo pidió ni lo ejecuta: como encargo_leer, no lo ve. Luis (admin) y Navarro (director, 3.3) sí.
  const ajeno = await herramienta(h, f.clave(P.mateo, ["crear_versiones"]), "encargo", { cliente: "hugo", id });
  assertEquals((ajeno.structuredContent.error as { codigo: string }).codigo, "encargo_no_encontrado");
  assertParte((await herramienta(h, f.clave(P.luis, ["publicar"]), "encargo", { cliente: "hugo", id })).structuredContent.encargo, { id });
  assertParte((await herramienta(h, f.clave(P.navarro, ["publicar"]), "encargo", { cliente: "hugo", id })).structuredContent.encargo, { id });
  const lista = await herramienta(h, kl, "encargo", { cliente: "hugo" });
  assertEquals((lista.structuredContent.encargos as { id: string }[]).map((e) => e.id), [id]);
  // Sin crear_versiones ni publicar en la clave: sin permiso.
  const sinPermiso = await herramienta(h, f.clave(P.lucia, ["leer_metricas"]), "encargo", { cliente: "hugo", id });
  assertEquals((sinPermiso.structuredContent.error as { codigo: string }).codigo, "sin_permiso");
});

Deno.test("hallazgo 12b · brutos: enlaces compartidos y brutos pedidos en encargos, con el aviso de que los vídeos están en cada equipo", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const k = f.clave(P.lucia, ["crear_versiones"]);
  await herramienta(h, k, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", confirmar: true });
  const r = await herramienta(h, k, "brutos", { cliente: "hugo" });
  assertEquals((r.structuredContent.enlaces as { id: string }[]).map((e) => e.id), ["BE1"]);
  assertEquals((r.structuredContent.encargos as { bruto: string }[]).map((e) => e.bruto), ["charla.mp4"]);
  assert((r.structuredContent.aviso as string).includes("equipo de cada persona"));
  const nombres = ((await rpc(h, k, "tools/list")).cuerpo.result.tools as { name: string }[]).map((t) => t.name);
  for (const n of ["encargo", "brutos", "versiones"]) assert(nombres.includes(n), n);
});

// ---------- Hallazgo 12c: metricas = lo ganado, como la pantalla ----------

Deno.test("hallazgo 12c · metricas: la descripción dice que es lo ganado en el periodo, como la pantalla de Métricas", async () => {
  const f = almacenFalso();
  const h = crearManejador({ almacen: f.almacen });
  const tools = (await rpc(h, f.clave(P.navarro, ["leer_metricas"]), "tools/list")).cuerpo.result.tools as { name: string; description: string }[];
  const d = tools.find((t) => t.name === "metricas")!.description;
  assert(d.includes("GANADO") && d.includes("pantalla de Métricas") && d.includes("no el total acumulado"), d);
});

// ---------- Hallazgo 12d: límite de intentos con claves que no valen ----------

Deno.test("hallazgo 12d · 10 intentos con claves que no valen desde una IP: el 11.º da 429 sin mirar la base; otra IP sigue", async () => {
  const f = almacenFalso();
  let consultas = 0;
  const usar = f.almacen.usarClave.bind(f.almacen);
  f.almacen.usarClave = (c) => {
    consultas++;
    return usar(c);
  };
  const h = crearManejador({ almacen: f.almacen });
  const ip = { "X-Forwarded-For": "203.0.113.9" };
  for (let i = 0; i < 10; i++) assertEquals((await rpc(h, `mc_live_falsa${i}xxxxxxxxxxxxxxxx`, "ping", undefined, ip)).estado, 401);
  assertEquals(consultas, 10);
  const r = await rpc(h, "mc_live_otraxxxxxxxxxxxxxxxxxxxx", "ping", undefined, ip);
  assertEquals(r.estado, 429);
  assertEquals(r.cuerpo.error.codigo, "demasiados_fallos");
  assert(r.cabeceras.get("Retry-After"));
  assertEquals(consultas, 10);
  // Otra IP con una clave buena no se ve afectada.
  assertEquals((await rpc(h, f.clave(P.navarro, ["leer_metricas"]), "ping", undefined, { "X-Forwarded-For": "198.51.100.1" })).estado, 200);
});

Deno.test("hallazgo 12d · revocadas y caducadas también cuentan; por prefijo de clave aunque cambie la IP; pasado el minuto, se puede otra vez", async () => {
  const f = almacenFalso();
  let t = Date.parse("2026-12-16T10:00:00Z");
  const h = crearManejador({ almacen: f.almacen, ahora: () => new Date(t) });
  const revocada = f.clave(P.navarro, ["leer_metricas"], "revocada");
  for (let i = 0; i < 10; i++) assertEquals((await rpc(h, revocada, "ping", undefined, { "X-Forwarded-For": `192.0.2.${i}` })).estado, 401);
  assertEquals((await rpc(h, revocada, "ping", undefined, { "X-Forwarded-For": "192.0.2.200" })).estado, 429);
  t += 61_000;
  assertEquals((await rpc(h, revocada, "ping", undefined, { "X-Forwarded-For": "192.0.2.201" })).estado, 401);
});
