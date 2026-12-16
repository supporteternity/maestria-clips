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
    { persona_id: P.luis, cliente_id: HUGO, rol: "admin", en_prueba: false },
    { persona_id: P.navarro, cliente_id: HUGO, rol: "director", en_prueba: true },
    { persona_id: P.mateo, cliente_id: HUGO, rol: "clipper", en_prueba: true },
    { persona_id: P.lucia, cliente_id: HUGO, rol: "clipper", en_prueba: false },
  ];
  const actividades: Actividad[] = [];
  const encargos: (EncargoNuevo & { id: string; estado: string })[] = [];
  const publicaciones = [
    { id: "PUB-MATEO", cliente_id: HUGO, persona_id: P.mateo, tipo: "trial", publicada_en: new Date().toISOString(), vistas: 1200 },
    { id: "PUB-LUCIA", cliente_id: HUGO, persona_id: P.lucia, tipo: "feed", publicada_en: new Date().toISOString(), vistas: 800 },
    { id: "PUB-VIEJA", cliente_id: HUGO, persona_id: P.lucia, tipo: "feed", publicada_en: "2020-01-01T00:00:00Z", vistas: 5 },
    { id: "PUB-CRIS", cliente_id: CRIS, persona_id: P.fernando, tipo: "feed", publicada_en: new Date().toISOString(), vistas: 3 },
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
    metricas(cliente, desde, soloPersona) {
      return Promise.resolve(
        publicaciones
          .filter((p) => p.cliente_id === cliente && p.publicada_en >= desde && (!soloPersona || p.persona_id === soloPersona))
          .map((p) => ({ publicacion_id: p.id, tipo: p.tipo, persona_id: p.persona_id, cuenta_social_id: "x", publicada_en: p.publicada_en, vistas: p.vistas, likes: 0, comentarios: 0, compartidos: 0, leida_en: p.publicada_en })),
      );
    },
    clippers(cliente) {
      return Promise.resolve(membresias.filter((m) => m.cliente_id === cliente && m.rol === "clipper").map((m) => ({ persona_id: m.persona_id, nombre: m.persona_id, en_prueba: m.en_prueba })));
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
  assertParte(r.structuredContent, { cliente_id: HUGO, dias: 7, publicaciones: 2, vistas: 2000 });
  assert(r.content[0].text.includes("2000") || r.content[0].text.includes("2.000"));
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
  await herramienta(h, kv, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", estilo: "Salvaje", cuantas: 2, confirmar: true });
  await herramienta(h, kv, "crear_versiones", { cliente: "hugo", bruto: "charla.mp4", confirmar: true });
  const kp = f.clave(P.navarro, ["publicar"], "activa", "Claude de Navarro");
  await herramienta(h, kp, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", tipo: "feed", descripcion: "Texto del MCP #clips", confirmar: true });
  await herramienta(h, kp, "publicar", { cliente: "hugo", cuenta: "CUENTA-MATEO", version: "V1", confirmar: true });
  assertEquals(f.encargos[0].datos, { bruto: "charla.mp4", estilo: "Salvaje", cuantas: 2, origen: "mcp", clave: "Claude de Lucía" });
  assertEquals(f.encargos[1].datos, { bruto: "charla.mp4", estilo: null, cuantas: 3, origen: "mcp", clave: "Claude de Lucía" });
  assertEquals(f.encargos[2].datos, { cuenta_social_id: "CUENTA-MATEO", version_id: "V1", tipo: "feed", descripcion: "Texto del MCP #clips", origen: "mcp", clave: "Claude de Navarro" });
  assertEquals(f.encargos[3].datos, { cuenta_social_id: "CUENTA-MATEO", version_id: "V1", tipo: "trial", descripcion: null, origen: "mcp", clave: "Claude de Navarro" });
});
