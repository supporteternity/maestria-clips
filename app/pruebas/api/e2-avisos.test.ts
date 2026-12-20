// E2 · GET /api/central/avisos: la campana de la cabecera (docs/maqueta-v2.html, «3 avisos: 2 clippers bajo la meta y
// 1 error de Zernio») con el doble del central. Junta, según el rol (puede() de lib/permisos), lo que ya existe:
// resumen_clippers + metas, la cola de Revisión, los errores de Logs, las cuentas sin Zernio, la clave de Zernio y,
// para el clipper, su meta de hoy y sus envíos con «pide cambios». El doble no aplica RLS (eso se prueba en central/).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, ANA, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { guardarClave } from "@/lib/conexiones";
import { registrarError } from "@/lib/registro";
import * as sesion from "@/app/api/sesion/route";
import * as avisos from "@/app/api/central/avisos/route";

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-0000000000d1", email: "navarro@prueba.local", contrasena: "prueba-1234" };
const COORD = { id: "6b1d2a3c-0000-4000-8000-0000000000c0", email: "coord@prueba.local", contrasena: "prueba-1234" };
const LUIS = { id: "6b1d2a3c-0000-4000-8000-00000000001a", email: "luis@prueba.local", contrasena: "prueba-1234" };

let doble: DobleCentral;
let db: Database.Database;
let rpcs: { nombre: string; args: Record<string, unknown> }[];
let fallan: Set<string>;

beforeEach(() => {
  db = prepararApp().db;
  activarModoCentral();
  doble = new DobleCentral();
  rpcs = [];
  fallan = new Set();
  fijarFabricaCentral((t) => {
    const c = doble.clienteCon(t) as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<unknown> };
    const original = c.rpc;
    c.rpc = async (nombre: string, args: Record<string, unknown> = {}) => {
      if (!["resumen_clippers", "metas_hoy"].includes(nombre)) return original(nombre, args);
      rpcs.push({ nombre, args });
      if (fallan.has(nombre)) return { data: null, error: { message: "caído" } };
      if (nombre === "metas_hoy") return { data: [{ clips: 3, trials: 10, meta_clips: 5, meta_trials: 10 }], error: null };
      return {
        data: [
          { persona_id: MATEO.id, nombre: "Mateo R.", cuentas: 2, clips: 2, trials: 10, vistas: 0, en_prueba: true },
          { persona_id: LUIS.id, nombre: "Luis P.", cuentas: 1, clips: 5, trials: 3, vistas: 0, en_prueba: false },
          { persona_id: "otro", nombre: "Sara M.", cuentas: 1, clips: 6, trials: 12, vistas: 0, en_prueba: false },
        ],
        error: null,
      };
    };
    return c as unknown as SupabaseClient;
  });
  for (const u of [MATEO, ANA, FERNANDO, NAVARRO, COORD, LUIS]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(LUIS.id, ID_HUGO, "clipper");
  doble.membresia(ANA.id, ID_HUGO, "usuario");
  doble.membresia(FERNANDO.id, ID_HUGO, "admin");
  doble.membresia(NAVARRO.id, ID_HUGO, "director");
  doble.membresia(COORD.id, ID_HUGO, "admin_clippers");
  doble.poner("ajuste_global", { id: "global", tarifa_por_mil: 1, umbral_pegando: 10000, meta_clips_dia: 5, meta_trials_dia: 10, ubicacion_modo: "por_cuenta" });
  const cuenta = (id: string, clipper_id: string | null, zernio: string | null) =>
    doble.poner("cuenta_social", { id, cliente_id: ID_HUGO, clipper_id, red: "instagram", usuario: id.toLowerCase(), compartida: false, zernio_cuenta_id: zernio });
  cuenta("C1", MATEO.id, null);
  cuenta("C2", MATEO.id, "zr_1");
  cuenta("C3", LUIS.id, null);
  cuenta("C4", null, "zr_2");
  doble.poner("cuenta_social", { id: "C5", cliente_id: ID_HUGO, clipper_id: null, red: "tiktok", usuario: "borrada", compartida: false, zernio_cuenta_id: null, eliminado_en: "2026-12-01T00:00:00Z" });
  const envio = (id: string, clipper_id: string, estado: string) =>
    doble.poner("envio_revision", { id, cliente_id: ID_HUGO, clipper_id, cuenta_social_id: "C1", version_ids: ["V1"], enlace_drive: "https://drive.google.com/x", tipo: "trial", estado, comentario: null, creado_en: "2026-12-15T09:00:00Z" });
  envio("E1", MATEO.id, "pendiente");
  envio("E2", LUIS.id, "pendiente");
  envio("E3", MATEO.id, "cambios");
  envio("E4", LUIS.id, "cambios");
  envio("E5", MATEO.id, "aprobado");
});

afterEach(() => {
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect([200, 201]).toContain(r.status);
  return cookieDe(r);
}

type Aviso = { tipo: string; n: number; href: string; nombres?: string[]; faltan_clips?: number; faltan_trials?: number };
/** `antes` corre tras entrar (la marca y la persona locales ya existen) y antes de pedir los avisos. */
async function leer(u: { email: string; contrasena: string }, consulta = "", antes?: (persona: string) => void) {
  const cookie = await entrar(u);
  antes?.((db.prepare("SELECT id FROM persona LIMIT 1").get() as { id: string }).id);
  const r = await avisos.GET(peticion("GET", `/api/central/avisos${consulta}`, { cookie }));
  expect(r.status).toBe(200);
  return (await r.json()) as { total: number; avisos: Aviso[]; incompleto: boolean };
}
const tipos = (d: { avisos: Aviso[] }) => d.avisos.map((a) => a.tipo);

describe("GET /api/central/avisos", () => {
  it("director: clippers bajo la meta, cola de Revisión, cuentas sin Zernio y su clave; sin errores de Logs", async () => {
    const d = await leer(NAVARRO);
    expect(tipos(d)).toEqual(["meta_clippers", "revision", "cuentas_sin_conectar", "clave_zernio"]);
    expect(d.avisos[0]).toEqual({ tipo: "meta_clippers", n: 2, href: "/clippers", nombres: ["Mateo R.", "Luis P."] });
    expect(d.avisos[1]).toEqual({ tipo: "revision", n: 2, href: "/revision" });
    expect(d.avisos[2]).toEqual({ tipo: "cuentas_sin_conectar", n: 2, href: "/cuentas" });
    expect(d.avisos[3]).toEqual({ tipo: "clave_zernio", n: 1, href: "/ajustes" });
    expect(d.total).toBe(7);
    expect(d.incompleto).toBe(false);
    const r = rpcs.find((x) => x.nombre === "resumen_clippers")!;
    expect(r.args.cliente).toBe(ID_HUGO);
    expect(Date.parse(r.args.hasta as string) - Date.parse(r.args.desde as string)).toBe(24 * 3_600_000);
  });

  it("admin: además los errores sin arreglar de Logs → Errores, contados en el central como el menú (hallazgo 13)", async () => {
    const error = (id: string, arreglado_en: string | null) =>
      doble.poner("error_app", { id, cliente_id: ID_HUGO, persona_id: MATEO.id, rol: "clipper", quien: "persona", sitio: "POST /api/publicaciones", texto: "Zernio respondió 500", codigo: null, arreglado_en, creado_en: "2026-12-15T10:00:00Z" });
    error("01E1", null);
    error("01E2", null);
    error("01E3", "2026-12-15T11:00:00Z");
    // Uno de la base de este Mac: el menú no lo ve en modo central, la campana tampoco.
    const d = await leer(FERNANDO, "", (persona) => {
      registrarError(db, { marca_id: ID_HUGO, persona_id: persona, sitio: "GET /api/x", texto: "solo en local" });
    });
    expect(tipos(d)).toContain("errores");
    expect(d.avisos.find((a) => a.tipo === "errores")).toEqual({ tipo: "errores", n: 2, href: "/logs?pestana=errores" });
  });

  it("admin de clippers: clippers bajo la meta y cuentas, sin Revisión", async () => {
    const d = await leer(COORD);
    expect(tipos(d)).toEqual(["meta_clippers", "cuentas_sin_conectar", "clave_zernio"]);
  });

  it("clipper: lo que le falta para su meta, sus envíos con «pide cambios» y su clave; sus cuentas sin Zernio, no (las conecta dirección)", async () => {
    const d = await leer(MATEO, "?zona=Europe/Madrid");
    expect(tipos(d)).toEqual(["mi_meta", "cambios", "clave_zernio"]);
    expect(d.avisos[0]).toEqual({ tipo: "mi_meta", n: 1, href: "/", faltan_clips: 2, faltan_trials: 0 });
    expect(d.avisos[1]).toEqual({ tipo: "cambios", n: 1, href: "/revision" });
    expect(rpcs.find((x) => x.nombre === "metas_hoy")?.args).toEqual({ persona: MATEO.id, zona: "Europe/Madrid" });
    expect(rpcs.some((x) => x.nombre === "resumen_clippers")).toBe(false);
  });

  it("con la clave de Zernio guardada en este equipo, no sale ese aviso", async () => {
    const d = await leer(MATEO, "", (persona) => void guardarClave(db, { marca_id: ID_HUGO, persona_id: persona }, "zernio", "sk_prueba_1234"));
    expect(tipos(d)).not.toContain("clave_zernio");
  });

  it("usuario (solo lectura): ningún aviso y no pregunta al central por métricas", async () => {
    const d = await leer(ANA);
    expect(d).toEqual({ total: 0, avisos: [], incompleto: false });
    expect(rpcs).toEqual([]);
  });

  it("si una fuente falla, el resto sale igual y se marca incompleto", async () => {
    fallan.add("resumen_clippers");
    const d = await leer(NAVARRO);
    expect(tipos(d)).toEqual(["revision", "cuentas_sin_conectar", "clave_zernio"]);
    expect(d.incompleto).toBe(true);
  });

  it("una zona rara se cambia por UTC", async () => {
    await leer(MATEO, "?zona=%3Bdrop");
    expect(rpcs.find((x) => x.nombre === "metas_hoy")?.args.zona).toBe("UTC");
  });

  it("sin sesión: 401", async () => {
    expect((await avisos.GET(peticion("GET", "/api/central/avisos"))).status).toBe(401);
  });
});
