// T2 (V2-FR-080; auditoría v2, hallazgo 9): en modo central, Logs y Errores leen las tablas `actividad` y `error_app` del
// central (la RLS decide el alcance: superadmin todo, admin sus clientes) con Rol y Cliente, búsqueda y filtro por acción,
// y solo con el permiso `ver_logs` (superadmin y admin): los demás roles, 403. En modo local, como siempre (logs.test.ts).
// Central de mentira (DobleCentral, sin RLS: aquí se prueba lo que la app hace con lo que el central le devuelve).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, FERNANDO, ID_HUGO, ID_CRIS, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { crearClaveCli } from "@/lib/claves-cli";
import { reiniciarLimites } from "@/lib/limite";
import { esDeAccion } from "@/lib/central/logs-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as actividad from "@/app/api/actividad/route";
import * as errores from "@/app/api/errores/route";
import * as arreglado from "@/app/api/errores/[id]/arreglado/route";

let db: Database.Database;
let doble: DobleCentral;

beforeEach(() => {
  ({ db } = prepararApp());
  reiniciarLimites();
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.usuario(ANA);
  doble.usuario(FERNANDO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.cliente(ID_CRIS, "Fernando");
  doble.membresia(MATEO.id, ID_HUGO, "admin");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.membresia(FERNANDO.id, ID_HUGO, "superadmin");
  const fila = (id: string, persona: string, cliente: string, rol: string | null, tipo: string, donde: string, creado_en: string, extra: Record<string, unknown> = {}) =>
    doble.poner("actividad", { id, cliente_id: cliente, persona_id: persona, rol, quien: "persona", clave_nombre: null, tipo, donde, resultado: "ok", detalle: null, creado_en, ...extra });
  fila("01A1", ANA.id, ID_HUGO, "usuario", "sesion.entrar", "POST /api/sesion", "2026-12-15T10:00:00Z");
  fila("01A2", MATEO.id, ID_HUGO, "admin", "publicacion.publicar", "POST /api/publicaciones", "2026-12-15T11:00:00Z");
  fila("01A3", FERNANDO.id, ID_CRIS, "superadmin", "mcp.metricas", "MCP", "2026-12-15T12:00:00Z", { quien: "claude_mcp", clave_nombre: "Claude de Fernando" });
  fila("01A4", MATEO.id, ID_HUGO, "admin", "clip.versiones", "POST /api/clips/x/versiones", "2026-12-15T09:00:00Z");
  doble.poner("actividad", { id: "01A5", cliente_id: ID_HUGO, persona_id: MATEO.id, rol: "admin", quien: "persona", tipo: "cuenta.crear", donde: "POST /api/cuentas", resultado: "ok", creado_en: "2026-12-15T08:00:00Z", eliminado_en: "2026-12-15T08:30:00Z" });
  doble.poner("error_app", { id: "01E1", cliente_id: ID_HUGO, persona_id: MATEO.id, rol: "admin", quien: "persona", clave_nombre: null, sitio: "trabajo.render", texto: "ffmpeg no encontrado", codigo: null, arreglado_en: null, creado_en: "2026-12-15T10:00:00Z" });
  doble.poner("error_app", { id: "01E2", cliente_id: ID_CRIS, persona_id: FERNANDO.id, rol: "superadmin", quien: "claude_mcp", clave_nombre: "Claude de Fernando", sitio: "zernio.publicar", texto: "429", codigo: null, arreglado_en: "2026-12-15T12:00:00Z", creado_en: "2026-12-15T11:00:00Z" });
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

const leer = async (cookie: string, consulta = "") => {
  const r = await actividad.GET(peticion("GET", `/api/actividad${consulta}`, { cookie }));
  return { status: r.status, cuerpo: await r.json() };
};

describe("GET /api/actividad en modo central", () => {
  it("el superadmin lee la actividad del central, la más nueva primero, con persona, rol, cliente y clave (sin las borradas)", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const { status, cuerpo } = await leer(cookie);
    expect(status).toBe(200);
    expect(cuerpo.central).toBe(true);
    expect(cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A3", "01A2", "01A1", "01A4"]);
    expect(cuerpo.actividad[0]).toMatchObject({ quien: "claude_mcp", rol: "superadmin", clave_nombre: "Claude de Fernando", cliente_nombre: "Fernando", persona_nombre: "fernando", tipo: "mcp.metricas" });
    expect(cuerpo.actividad[1]).toMatchObject({ rol: "admin", cliente_nombre: "Hugo · Digital Guidance", persona_nombre: "mateo", resultado: "ok" });
  });

  it("busca por persona, acción, dónde o cliente, y filtra por acción", async () => {
    const { cookie } = await entrarComo(MATEO);
    expect((await leer(cookie, "?buscar=ANA")).cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A1"]);
    expect((await leer(cookie, "?buscar=fernando")).cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A3"]);
    expect((await leer(cookie, "?accion=publicar")).cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A2"]);
    expect((await leer(cookie, "?accion=editar")).cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A4"]);
    expect((await leer(cookie, "?accion=login")).cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A1"]);
    expect((await leer(cookie, "?accion=claves")).cuerpo.actividad.map((a: { id: string }) => a.id)).toEqual(["01A3"]);
    expect((await leer(cookie, "?accion=publicar&buscar=hugo")).cuerpo.actividad).toHaveLength(1);
    expect((await leer(cookie, "?limite=2")).cuerpo.actividad).toHaveLength(2);
    expect((await leer(cookie, "?accion=otra")).status).toBe(400);
  });

  it("un rol sin ver_logs (usuario) recibe 403 en actividad, errores y arreglado", async () => {
    const { cookie } = await entrarComo(ANA);
    const r = await leer(cookie);
    expect(r.status).toBe(403);
    expect(r.cuerpo.error.codigo).toBe("sin_permiso");
    expect((await errores.GET(peticion("GET", "/api/errores", { cookie }))).status).toBe(403);
    expect((await arreglado.POST(peticion("POST", "/api/errores/01E1/arreglado", { cookie, cuerpo: {} }), params({ id: "01E1" }))).status).toBe(403);
    expect(doble.filas("error_app").find((e) => e.id === "01E1")!.arreglado_en).toBeNull();
  });

  it("la clave de CLI de un usuario tampoco lee los logs: en modo central las claves mclips_ no valen (S1-3, 401)", async () => {
    await entrarComo(ANA);
    const { clave } = crearClaveCli(db, { persona_id: ANA.id, marca_id: ID_HUGO }, "cli de ana");
    const r = await actividad.GET(new Request("http://127.0.0.1:4317/api/actividad", { headers: { authorization: `Bearer ${clave}`, "x-mclips-quien": "claude_cli" } }));
    expect(r.status).toBe(401);
  });

  it("sin conexión con el central: 503 sin_conexion", async () => {
    const { cookie } = await entrarComo(MATEO);
    doble.caido = true;
    const r = await leer(cookie);
    expect(r.status).toBe(503);
    expect(r.cuerpo.error.codigo).toBe("sin_conexion");
  });
});

describe("Errores en modo central", () => {
  it("lista los errores del central con persona y cliente, y filtra pendientes", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const r = await errores.GET(peticion("GET", "/api/errores", { cookie }));
    expect(r.status).toBe(200);
    const { errores: lista, central } = await r.json();
    expect(central).toBe(true);
    expect(lista.map((e: { id: string }) => e.id)).toEqual(["01E2", "01E1"]);
    expect(lista[1]).toMatchObject({ sitio: "trabajo.render", texto: "ffmpeg no encontrado", veces: 1, arreglado_en: null, persona_nombre: "mateo", cliente_nombre: "Hugo · Digital Guidance" });
    const p = await (await errores.GET(peticion("GET", "/api/errores?estado=pendientes", { cookie }))).json();
    expect(p.errores.map((e: { id: string }) => e.id)).toEqual(["01E1"]);
  });

  it("C6: cada error lleva Rol y Quién (canal y clave) como Logs, tal como los fijó el servidor", async () => {
    const { cookie } = await entrarComo(FERNANDO);
    const { errores: lista } = await (await errores.GET(peticion("GET", "/api/errores", { cookie }))).json();
    expect(lista[0]).toMatchObject({ id: "01E2", persona_id: FERNANDO.id, persona_nombre: "fernando", rol: "superadmin", quien: "claude_mcp", clave_nombre: "Claude de Fernando", cliente_nombre: "Fernando" });
    expect(lista[1]).toMatchObject({ id: "01E1", persona_id: MATEO.id, rol: "admin", quien: "persona", clave_nombre: null });
  });

  it("C6: una fila vieja sin quien sale como «persona» y sin rol", async () => {
    doble.poner("error_app", { id: "01E3", cliente_id: ID_HUGO, persona_id: MATEO.id, sitio: "x", texto: "viejo", codigo: null, arreglado_en: null, creado_en: "2026-12-15T13:00:00Z" });
    const { cookie } = await entrarComo(FERNANDO);
    const { errores: lista } = await (await errores.GET(peticion("GET", "/api/errores", { cookie }))).json();
    expect(lista[0]).toMatchObject({ id: "01E3", rol: null, quien: "persona", clave_nombre: null });
  });

  it("«Marcar arreglado» lo marca en el central; un id que no existe, 404", async () => {
    const { cookie } = await entrarComo(MATEO);
    const r = await arreglado.POST(peticion("POST", "/api/errores/01E1/arreglado", { cookie, cuerpo: {} }), params({ id: "01E1" }));
    expect(r.status).toBe(200);
    expect(doble.filas("error_app").find((e) => e.id === "01E1")!.arreglado_en).toEqual(expect.any(String));
    const no = await arreglado.POST(peticion("POST", "/api/errores/01NOEXISTE/arreglado", { cookie, cuerpo: {} }), params({ id: "01NOEXISTE" }));
    expect(no.status).toBe(404);
  });

  it("hallazgo 12: si el central no cambia ninguna fila (la RLS no le deja), 403 y sigue pendiente", async () => {
    // Como la RLS del central: ve el error, pero el update no toca ninguna fila.
    fijarFabricaCentral((t) => {
      const c = doble.clienteCon(t);
      const from = c.from.bind(c);
      const sinFilas = { eq: () => sinFilas, select: () => sinFilas, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) };
      return { ...c, from: (n: string) => Object.assign(from(n), { update: () => sinFilas }) } as unknown as SupabaseClient;
    });
    const { cookie } = await entrarComo(MATEO);
    const r = await arreglado.POST(peticion("POST", "/api/errores/01E1/arreglado", { cookie, cuerpo: {} }), params({ id: "01E1" }));
    expect(r.status).toBe(403);
    expect((await r.json()).error.codigo).toBe("sin_permiso");
    expect(doble.filas("error_app").find((e) => e.id === "01E1")!.arreglado_en).toBeNull();
  });
});

describe("esDeAccion", () => {
  it("clasifica los tipos como el filtro de la maqueta", () => {
    expect(esDeAccion({ tipo: "fijado.publicar", quien: "persona" }, "publicar")).toBe(true);
    expect(esDeAccion({ tipo: "clip.editar", quien: "persona" }, "editar")).toBe(true);
    expect(esDeAccion({ tipo: "revision.enviar", quien: "persona" }, "aprobar")).toBe(true);
    expect(esDeAccion({ tipo: "conexion.guardar", quien: "persona" }, "cuentas")).toBe(true);
    expect(esDeAccion({ tipo: "clip.versiones", quien: "claude_cli" }, "claves")).toBe(true);
    expect(esDeAccion({ tipo: "sesion.entrar", quien: "persona" }, "login")).toBe(true);
    expect(esDeAccion({ tipo: "marca.guardar", quien: "persona" }, "publicar")).toBe(false);
  });
});
