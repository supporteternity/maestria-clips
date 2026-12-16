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

Deno.test("metricas: filtra por cliente, fecha y persona y se queda con la última lectura de cada publicación", async () => {
  const { f, pedidas } = fetchFalso([
    [
      { id: "P1", tipo: "trial", persona_id: "m", cuenta_social_id: "c", publicada_en: "2026-12-15T00:00:00Z", metrica: [{ leida_en: "2026-12-15T10:00:00Z", vistas: 50, likes: 2, comentarios: 1, compartidos: 0 }] },
      { id: "P2", tipo: "feed", persona_id: "m", cuenta_social_id: "c", publicada_en: "2026-12-15T00:00:00Z", metrica: [] },
    ],
  ]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f });
  const filas = await a.metricas("HUGO", "2026-12-08T00:00:00.000Z", "m");
  const q = pedidas[0].url.searchParams;
  assertEquals(pedidas[0].url.pathname, "/rest/v1/publicacion");
  assertEquals(q.get("cliente_id"), "eq.HUGO");
  assertEquals(q.get("persona_id"), "eq.m");
  assertEquals(q.get("publicada_en"), "gte.2026-12-08T00:00:00.000Z");
  assertEquals(q.get("metrica.order"), "leida_en.desc");
  assertEquals(q.get("metrica.limit"), "1");
  assertParte(filas[0], { publicacion_id: "P1", vistas: 50, likes: 2, leida_en: "2026-12-15T10:00:00Z" });
  assertParte(filas[1], { publicacion_id: "P2", vistas: 0, leida_en: null });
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

Deno.test("metricas: deja fuera las publicaciones y las lecturas borradas (eliminado_en no nulo)", async () => {
  const { f, pedidas } = fetchFalso([[]]);
  const a = almacenRest({ url: "http://kong:8000", servicio: "S", fetch: f });
  await a.metricas("HUGO", "2026-12-08T00:00:00.000Z", null);
  const q = pedidas[0].url.searchParams;
  assertEquals(q.get("eliminado_en"), "is.null");
  assertEquals(q.get("metrica.eliminado_en"), "is.null");
});
