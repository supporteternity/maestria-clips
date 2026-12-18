// almacen.ts habla con PostgREST con la clave de servicio. Aquí, con un fetch falso: qué pide y cómo lee la respuesta.
// Contra el Supabase local de verdad lo prueba la pasada servida (cli/pruebas/mcp-remoto.test.ts).
import { assert, assertEquals, assertParte } from "./afirmar.ts";
import { almacenRest } from "./almacen.ts";

function fetchFalso(respuestas: unknown[]) {
  const pedidas: { url: URL; init: RequestInit }[] = [];
  const f = (url: string | URL | Request, init?: RequestInit) => {
    pedidas.push({ url: new URL(String(url)), init: init ?? {} });
    const cuerpo = respuestas.shift();
    return Promise.resolve(new Response(cuerpo === undefined ? "" : JSON.stringify(cuerpo), { status: 200, headers: { "Content-Type": "application/json" } }));
  };
  return { f: f as typeof fetch, pedidas };
}

Deno.test("usarClave llama a la RPC con la clave de servicio", async () => {
  const { f, pedidas } = fetchFalso([{ id: "K1", persona_id: "p", nombre: "n", permisos: ["ver_logs"], estado: "activa", usos_minuto: 1 }]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "SERVICIO", fetch: f });
  const r = await a.usarClave("mc_live_x");
  assertParte(r, { id: "K1", estado: "activa" });
  assertEquals(pedidas[0].url.pathname, "/rest/v1/rpc/usar_clave_mcp");
  assertEquals(pedidas[0].init.method, "POST");
  assertEquals(JSON.parse(String(pedidas[0].init.body)), { clave: "mc_live_x" });
  const h = new Headers(pedidas[0].init.headers);
  assertEquals(h.get("apikey"), "SERVICIO");
  assertEquals(h.get("Authorization"), "Bearer SERVICIO");
});

Deno.test("metricas (hallazgo 12c): llama a rpc/ganado_en con cliente, desde y hasta (lo ganado, como la pantalla)", async () => {
  const { f, pedidas } = fetchFalso([
    [{ publicacion_id: "P1", cliente_id: "HUGO", persona_id: "m", cuenta_social_id: "c", tipo: "trial", publicada_en: "2026-12-15T00:00:00Z", vistas: 50, likes: 2, comentarios: 1, compartidos: 0 }],
  ]);
  const filas = await almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f }).metricas("HUGO", "2026-12-08T00:00:00.000Z", "2026-12-15T00:00:00.000Z");
  assertEquals(pedidas[0].url.pathname, "/rest/v1/rpc/ganado_en");
  assertEquals(pedidas[0].init.method, "POST");
  assertEquals(JSON.parse(String(pedidas[0].init.body)), { cliente: "HUGO", desde: "2026-12-08T00:00:00.000Z", hasta: "2026-12-15T00:00:00.000Z" });
  assertEquals(filas, [{ publicacion_id: "P1", tipo: "trial", persona_id: "m", cuenta_social_id: "c", publicada_en: "2026-12-15T00:00:00Z", vistas: 50, likes: 2, comentarios: 1, compartidos: 0 }]);
});

Deno.test("metricas (T8-4): ganado_en por páginas de 1000 (orden por publicacion_id) hasta vaciar: sin corte en 1000", async () => {
  const fila = (i: number) => ({ publicacion_id: `P${i}`, persona_id: "m", cuenta_social_id: "c", tipo: "feed", publicada_en: null, vistas: 1, likes: 0, comentarios: 0, compartidos: 0 });
  const { f, pedidas } = fetchFalso([Array.from({ length: 1000 }, (_, i) => fila(i)), [fila(1000), fila(1001)]]);
  const filas = await almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f }).metricas("HUGO", "2026-12-08T00:00:00.000Z", "2026-12-15T00:00:00.000Z");
  assertEquals(filas.length, 1002);
  assertEquals(pedidas.map((p) => [p.url.searchParams.get("order"), p.url.searchParams.get("limit"), p.url.searchParams.get("offset")]), [
    ["publicacion_id", "1000", "0"],
    ["publicacion_id", "1000", "1000"],
  ]);
});

Deno.test("clippers (hallazgo 11): sin email; con responsable, solo los de ese admin de clippers", async () => {
  const { f, pedidas } = fetchFalso([[{ persona_id: "m", en_prueba: true, persona: { nombre: "Mateo" } }], []]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f });
  assertEquals(await a.clippers("HUGO", "coord"), [{ persona_id: "m", nombre: "Mateo", en_prueba: true }]);
  const q = pedidas[0].url.searchParams;
  assertEquals(q.get("responsable_id"), "eq.coord");
  assertEquals(q.get("rol"), "eq.clipper");
  assert(!String(q.get("select")).includes("email"));
  await a.clippers("HUGO", null);
  assertEquals(pedidas[1].url.searchParams.get("responsable_id"), null);
});

Deno.test("encargo y encargos (hallazgo 12b): por id; la lista del cliente, de la persona si se pide", async () => {
  const { f, pedidas } = fetchFalso([[{ id: "E1" }], []]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f });
  assertParte(await a.encargo("E1"), { id: "E1" });
  assertEquals(pedidas[0].url.searchParams.get("id"), "eq.E1");
  await a.encargos("HUGO", "2026-11-16T00:00:00.000Z", "m");
  const q = pedidas[1].url.searchParams;
  assertEquals(q.get("cliente_id"), "eq.HUGO");
  assertEquals(q.get("or"), "(pedido_por.eq.m,ejecuta.eq.m)");
  assertEquals(q.get("eliminado_en"), "is.null");
});

Deno.test("cuentas de un clipper: las suyas y las compartidas", async () => {
  const { f, pedidas } = fetchFalso([[]]);
  await almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f }).cuentas("HUGO", "m");
  assertEquals(pedidas[0].url.searchParams.get("or"), "(clipper_id.eq.m,compartida.is.true)");
});

Deno.test("crearEncargo y anotar insertan con return=representation / minimal", async () => {
  const { f, pedidas } = fetchFalso([[{ id: "E1", estado: "pendiente" }], undefined]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f });
  const e = await a.crearEncargo({ cliente_id: "J", pedido_por: "p", ejecuta: "m", tipo: "publicar", datos: { x: 1 } });
  assertEquals(e, { id: "E1", estado: "pendiente" });
  assertEquals(new Headers(pedidas[0].init.headers).get("Prefer"), "return=representation");
  await a.anotar({ cliente_id: "J", persona_id: "p", rol: "director", quien: "claude_mcp", clave_nombre: "k", tipo: "mcp.metricas", donde: "mcp", resultado: "ok", detalle: null });
  assertEquals(pedidas[1].url.pathname, "/rest/v1/actividad");
  assertParte(JSON.parse(String(pedidas[1].init.body)), { quien: "claude_mcp", clave_nombre: "k" });
});

Deno.test("un error de PostgREST se lanza (no se traga)", async () => {
  const f = (() => Promise.resolve(new Response(JSON.stringify({ message: "roto" }), { status: 500 }))) as unknown as typeof fetch;
  let error: unknown = null;
  try {
    await almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f }).clientes();
  } catch (e) {
    error = e;
  }
  assert(error instanceof Error && error.message.includes("500"));
});

Deno.test("publicaciones (U2): version_id, cuenta, tipo, estado y fechas del cliente, sin borradas y solo de la persona si se pide", async () => {
  const fila = { id: "P1", version_id: "V1", cuenta_social_id: "C", persona_id: "m", tipo: "trial", estado: "publicada", publicada_en: null, creado_en: "2026-12-15T00:00:00Z" };
  const { f, pedidas } = fetchFalso([[fila]]);
  const filas = await almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f }).publicaciones("HUGO", "2026-11-16T00:00:00.000Z", ["m"]);
  const q = pedidas[0].url.searchParams;
  assertEquals(pedidas[0].url.pathname, "/rest/v1/publicacion");
  assertEquals(q.get("cliente_id"), "eq.HUGO");
  assertEquals(q.get("persona_id"), "in.(m)");
  assertEquals(q.get("creado_en"), "gte.2026-11-16T00:00:00.000Z");
  assertEquals(q.get("eliminado_en"), "is.null");
  assertEquals(filas, [{ publicacion_id: "P1", version_id: "V1", cuenta_social_id: "C", persona_id: "m", tipo: "trial", estado: "publicada", publicada_en: null, creado_en: "2026-12-15T00:00:00Z" }]);
});

Deno.test("encargosVersiones (U2): solo crear_versiones hechos del cliente; con persona, los que pidió o ejecuta", async () => {
  const { f, pedidas } = fetchFalso([[{ id: "E1", pedido_por: "p", ejecuta: "m", datos: { bruto: "a.mp4" }, resultado: { trabajo_id: "T" }, actualizado_en: "2026-12-15T00:00:00Z" }], []]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f });
  const filas = await a.encargosVersiones("HUGO", "2026-11-16T00:00:00.000Z", "m");
  const q = pedidas[0].url.searchParams;
  assertEquals(pedidas[0].url.pathname, "/rest/v1/encargo");
  assertEquals(q.get("cliente_id"), "eq.HUGO");
  assertEquals(q.get("tipo"), "eq.crear_versiones");
  assertEquals(q.get("estado"), "eq.hecho");
  assertEquals(q.get("actualizado_en"), "gte.2026-11-16T00:00:00.000Z");
  assertEquals(q.get("or"), "(pedido_por.eq.m,ejecuta.eq.m)");
  assertEquals(filas, [{ encargo_id: "E1", pedido_por: "p", ejecuta: "m", datos: { bruto: "a.mp4" }, resultado: { trabajo_id: "T" }, hecho_en: "2026-12-15T00:00:00Z" }]);
  await a.encargosVersiones("HUGO", "2026-11-16T00:00:00.000Z", null);
  assertEquals(pedidas[1].url.searchParams.get("or"), null);
});
