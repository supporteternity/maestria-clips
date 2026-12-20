// Integración oleada 2 (B1): al elegir cliente se bajan sus cuentas (F3a) y sus estilos (F5); y las cuentas se
// sincronizan también de fondo cada 5 min. Doble del central, nunca Supabase real. Un fallo de red al sincronizar no
// rompe elegir cliente: se anota en Logs → Errores.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, ID_CRIS, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { ErrorApiLocal } from "@/lib/api";
import { sincronizarCuentas } from "@/lib/central/cuentas-central";
import { sincronizarEstilos } from "@/lib/estilos-central";
import * as clientes from "@/app/api/central/clientes/route";

vi.mock("@/lib/central/cuentas-central", async (original) => {
  const real = await original<typeof import("@/lib/central/cuentas-central")>();
  return { ...real, sincronizarCuentas: vi.fn(real.sincronizarCuentas) };
});
// La bajada real de estilos (Storage) se prueba contra el central local en pruebas/central/estilos.test.ts.
vi.mock("@/lib/estilos-central", async (original) => {
  const real = await original<typeof import("@/lib/estilos-central")>();
  return { ...real, sincronizarEstilos: vi.fn(async () => ({ bajados: [], al_dia: 0, rotos: [], quitados: 0 })) };
});

let db: Database.Database;
let doble: DobleCentral;
let cookie: string;

const sinRed = () => new ErrorApiLocal("sin_conexion", "No puedo hablar con el servidor central.", 503);
const elegir = (cliente_id: string) => clientes.PUT(peticion("PUT", "/api/central/clientes", { cookie, cuerpo: { cliente_id } }));
const errores = () => db.prepare("SELECT marca_id, sitio, texto FROM error_app WHERE sitio = 'PUT /api/central/clientes'").all() as { marca_id: string; sitio: string; texto: string }[];

beforeEach(async () => {
  ({ db } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.cliente(ID_CRIS, "Fernando Ortiz");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(MATEO.id, ID_CRIS, "director");
  doble.poner("ajuste_global", { id: "global", ubicacion_modo: "por_cuenta" });
  ({ cookie } = await entrarComo(MATEO));
  vi.mocked(sincronizarCuentas).mockClear();
  vi.mocked(sincronizarEstilos).mockClear();
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

describe("PUT /api/central/clientes sincroniza cuentas y estilos del cliente elegido", () => {
  it("baja las cuentas del central del cliente elegido a la SQLite (mismo id)", async () => {
    doble.poner("cuenta_social", { id: "CJ", cliente_id: ID_HUGO, red: "instagram", usuario: "mateo.ig", clipper_id: MATEO.id, compartida: false, ubicacion: null, zernio_cuenta_id: null });
    const r = await elegir(ID_HUGO);
    expect(r.status).toBe(200);
    expect(vi.mocked(sincronizarCuentas)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(sincronizarCuentas).mock.calls[0][2]).toBe(ID_HUGO);
    expect(db.prepare("SELECT marca_id, usuario FROM cuenta_social WHERE id = 'CJ'").get()).toEqual({ marca_id: ID_HUGO, usuario: "mateo.ig" });
  });

  it("baja los estilos del cliente elegido con el token del central", async () => {
    await elegir(ID_HUGO);
    expect(vi.mocked(sincronizarEstilos)).toHaveBeenCalledTimes(1);
    const [token, cliente] = vi.mocked(sincronizarEstilos).mock.calls[0];
    expect(cliente).toBe(ID_HUGO);
    expect(token.split(".")).toHaveLength(3);
  });

  it("si falla la de cuentas por red, elige igual, sigue con los estilos y lo anota en Errores", async () => {
    vi.mocked(sincronizarCuentas).mockRejectedValueOnce(sinRed());
    const r = await elegir(ID_HUGO);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ activo: ID_HUGO, rol: "clipper" });
    expect(vi.mocked(sincronizarEstilos)).toHaveBeenCalledTimes(1);
    expect(errores()).toEqual([expect.objectContaining({ marca_id: ID_HUGO, texto: expect.stringMatching(/cuentas/i) })]);
  });

  it("si falla la de estilos por red, elige igual y lo anota en Errores", async () => {
    vi.mocked(sincronizarEstilos).mockRejectedValueOnce(sinRed());
    const r = await elegir(ID_CRIS);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ activo: ID_CRIS, rol: "director" });
    expect(errores()).toEqual([expect.objectContaining({ marca_id: ID_CRIS, texto: expect.stringMatching(/estilos/i) })]);
  });

  it("sin acceso al cliente no sincroniza nada", async () => {
    const r = await elegir("6b1d2a3c-0000-4000-8000-0000000000ff");
    expect(r.status).toBe(403);
    expect(vi.mocked(sincronizarCuentas)).not.toHaveBeenCalled();
    expect(vi.mocked(sincronizarEstilos)).not.toHaveBeenCalled();
  });
});

describe("fondo: pasadaCuentas cada 5 min", () => {
  afterEach(async () => {
    (await import("@/lib/central/fondo")).pararCentral();
    vi.useRealTimers();
  });

  it("CADA_CUENTAS_MS es 5 min y iniciarCentral la programa con ese intervalo", async () => {
    const fondo = await import("@/lib/central/fondo");
    expect(fondo.CADA_CUENTAS_MS).toBe(5 * 60_000);
    fondo.pararCentral();
    const espia = vi.spyOn(globalThis, "setInterval");
    expect(fondo.iniciarCentral({ db: () => db })).toBe(true);
    expect(espia.mock.calls.map((c) => c[1])).toEqual([fondo.CADA_BANDEJA_MS, fondo.CADA_ENCARGOS_MS, fondo.CADA_CUENTAS_MS]);
    espia.mockRestore();
  });

  it("a los 5 min baja las cuentas del cliente activo de la sesión abierta", async () => {
    // Al entrar queda activo el primer cliente por nombre: Fernando Ortiz.
    doble.poner("cuenta_social", { id: "CF", cliente_id: ID_CRIS, red: "instagram", usuario: "cris.ig", clipper_id: null, compartida: false, ubicacion: null, zernio_cuenta_id: null });
    const fondo = await import("@/lib/central/fondo");
    fondo.pararCentral();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    fondo.iniciarCentral({ db: () => db });
    const local = () => db.prepare("SELECT marca_id FROM cuenta_social WHERE id = 'CF'").get();
    await vi.advanceTimersByTimeAsync(fondo.CADA_CUENTAS_MS - 1);
    expect(local()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    for (let i = 0; i < 100 && !local(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(local()).toEqual({ marca_id: ID_CRIS });
  });

  it("dos copias del módulo (instrumentation y las rutas van en paquetes distintos) no arrancan dos juegos de pasadas (auditoría 20-dic)", async () => {
    const fondo = await import("@/lib/central/fondo");
    fondo.pararCentral();
    expect(fondo.iniciarCentral({ db: () => db })).toBe(true);
    vi.resetModules();
    const otra = await import("@/lib/central/fondo");
    expect(otra).not.toBe(fondo);
    expect(otra.iniciarCentral({ db: () => db })).toBe(false);
  });

  it("pasadaCuentas sale de fondo.ts (como las demás pasadas)", async () => {
    const fondo = await import("@/lib/central/fondo");
    expect(typeof fondo.pasadaCuentas).toBe("function");
  });
});
