// F4a · rutas de Revisión y brutos compartidos con el doble del central (sin RLS: la barrera de verdad se prueba en
// central/pruebas/revision.test.ts y, de punta a punta, en pruebas/central/revision.test.ts). Aquí: lo que decide la app.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import type Database from "better-sqlite3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, FERNANDO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearVersion } from "../central-fixtura";
import * as sesion from "@/app/api/sesion/route";
import * as revision from "@/app/api/central/revision/route";
import * as revisar from "@/app/api/central/revision/[id]/route";
import * as brutosEnlace from "@/app/api/central/brutos-enlace/route";

// S1-1 (arreglos tanda 1): la bajada de Drive es la del motor `descargar` en simulación (copia datos/simulacion/
// version-simulada.mp4, nunca sale a la red); aquí se apunta qué motores se llaman y se puede hacer fallar la bajada.
const motor = vi.hoisted(() => ({ fallar: false, llamadas: [] as string[] }));
vi.mock("@/lib/motores", async (original) => {
  const real = await original<typeof import("@/lib/motores")>();
  return {
    ...real,
    ejecutarMotor: async (p: Parameters<typeof real.ejecutarMotor>[0]) => {
      motor.llamadas.push(p.motor);
      if (motor.fallar && p.motor === "descargar") throw new real.ErrorMotorApp("drive_no_publico", "Ese archivo de Drive no es público.");
      const r = await real.ejecutarMotor(p);
      // Cada enlace da bytes distintos: así se ve que cada huella sale del enlace de SU versión.
      if (p.motor === "descargar") for (const a of r.archivos) if (a.tipo === "video") fs.appendFileSync(a.ruta_absoluta, String(p.opciones?.url));
      return r;
    },
  };
});

const NAVARRO = { id: "6b1d2a3c-0000-4000-8000-00000000000d", email: "navarro@prueba.local", contrasena: "prueba-1234" };
const HUGO_U = { id: "6b1d2a3c-0000-4000-8000-00000000000e", email: "hugo@prueba.local", contrasena: "prueba-1234" };
const CUENTA = "01JCUENTAHUGOMATEO0000000";
const COMPARTIDA = "01JCUENTAHUGOCOMPARTIDA00";
const REVISORES = ["superadmin", "admin", "director"];

const subDe = (t: string | null) => (t ? (JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString("utf8")) as { sub: string }).sub : null);

/** El doble con las funciones de F4a (las comprobaciones de rol, como las del central, para ver el 403 en la app). */
class DobleRevision extends DobleCentral {
  /** Los argumentos de cada llamada a aprobar_envio. */
  aprobaciones: Record<string, unknown>[] = [];
  /** Se ejecuta al entrar en aprobar_envio (p. ej., para cambiar la cuenta entre la lectura de la app y la RPC). */
  antesDeAprobar: (() => void) | null = null;
  rolDe(uid: string | null, cliente: string): string | null {
    const p = this.filas("persona").find((x) => x.id === uid);
    if (p?.es_superadmin) return "superadmin";
    return (this.filas("membresia").find((m) => m.persona_id === uid && m.cliente_id === cliente && !m.eliminado_en)?.rol as string) ?? null;
  }
  clienteCon(token: string | null): SupabaseClient {
    const base = super.clienteCon(token);
    const uid = subDe(token);
    const prohibido = { data: null, error: { message: "No puedes revisar en este cliente", code: "42501" } };
    const rpc = async (nombre: string, args: Record<string, unknown> = {}) => {
      if (nombre === "pedir_cambios" || nombre === "aprobar_envio") {
        if (nombre === "aprobar_envio") {
          this.aprobaciones.push(args);
          this.antesDeAprobar?.();
        }
        const e = this.tabla("envio_revision").get(args.envio as string);
        if (!e) return { data: null, error: { message: "No existe ese envío", code: "P0002" } };
        if (!REVISORES.includes(this.rolDe(uid, e.cliente_id as string) ?? "")) return prohibido;
        if (e.estado !== "pendiente") return { data: null, error: { message: "ya revisado", code: "22023" } };
        if (nombre === "pedir_cambios") {
          Object.assign(e, { estado: "cambios", comentario: args.comentario ?? null, revisado_por: uid });
          return { data: null, error: null };
        }
        // 20261227000100: a la compartida de otro clipper, el SHA-256 de cada versión o 23514.
        const cta = this.tabla("cuenta_social").get(e.cuenta_social_id as string);
        const deOtro = !!cta?.compartida && !!cta.clipper_id && cta.clipper_id !== e.clipper_id;
        const huellas = (args.huellas ?? {}) as Record<string, unknown>;
        if (deOtro && (e.version_ids as string[]).some((v) => !/^[0-9a-f]{64}$/.test(String(huellas[v])))) return { data: null, error: { message: "falta el SHA-256", code: "23514" } };
        Object.assign(e, { estado: "aprobado", revisado_por: uid });
        const encargos = (e.version_ids as string[]).map((v, i) => {
          const fila = { id: `enc-${e.id}-${i}`, cliente_id: e.cliente_id, pedido_por: uid, ejecuta: deOtro ? cta!.clipper_id : e.clipper_id, tipo: "publicar", estado: "pendiente", datos: { version_id: v, cuenta_social_id: e.cuenta_social_id, tipo: e.tipo, envio_id: e.id, ...(deOtro ? { sha256: huellas[v] } : {}) } };
          this.poner("encargo", fila);
          return fila;
        });
        return { data: encargos, error: null };
      }
      if (nombre === "puede_revisar") return { data: REVISORES.includes(this.rolDe(uid, args.cliente as string) ?? ""), error: null };
      if (nombre === "dar_check") {
        if (!REVISORES.includes(this.rolDe(uid, args.cliente as string) ?? "")) return prohibido;
        const m = this.filas("membresia").find((x) => x.persona_id === args.persona && x.cliente_id === args.cliente && x.rol === "clipper");
        if (!m) return { data: null, error: { message: "no es clipper", code: "P0002" } };
        m.en_prueba = false;
        return { data: null, error: null };
      }
      return base.rpc(nombre as never);
    };
    return { ...base, auth: base.auth, from: base.from, rpc } as unknown as SupabaseClient;
  }
}

let db: Database.Database;
let datos: string;
let doble: DobleRevision;

beforeEach(() => {
  ({ db, datos } = prepararApp());
  motor.fallar = false;
  motor.llamadas.length = 0;
  activarModoCentral();
  doble = new DobleRevision().instalar();
  for (const u of [MATEO, ANA, FERNANDO, NAVARRO, HUGO_U]) doble.usuario(u);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  doble.membresia(ANA.id, ID_HUGO, "clipper");
  doble.membresia(NAVARRO.id, ID_HUGO, "director");
  doble.membresia(HUGO_U.id, ID_HUGO, "usuario");
  doble.tabla("membresia").get(`m-${ANA.id}-${ID_HUGO}`)!.en_prueba = false;
  doble.tabla("persona").get(MATEO.id)!.carpeta_drive = "https://drive.google.com/drive/folders/mateo";
  doble.poner("cuenta_social", { id: CUENTA, cliente_id: ID_HUGO, red: "instagram", usuario: "hugo.ai.clips2", clipper_id: MATEO.id, compartida: false });
  // Compartida y de ana (otro clipper): la publica la app de ana, que baja cada versión de su enlace de archivo.
  doble.poner("cuenta_social", { id: COMPARTIDA, cliente_id: ID_HUGO, red: "instagram", usuario: "hugo.compartida", clipper_id: ANA.id, compartida: true });
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

async function entrar(u: { email: string; contrasena: string }): Promise<string> {
  const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: u.email, contrasena: u.contrasena } }));
  expect(r.status).toBe(200);
  return cookieDe(r);
}

/** 5 versiones locales de mateo en la marca de Hugo (la marca local se crea al entrar). */
function cincoVersiones(): string[] {
  const ids = { marca_id: ID_HUGO, persona_id: (db.prepare("SELECT persona_id FROM sesion_central LIMIT 1").get() as { persona_id: string }).persona_id };
  return Array.from({ length: 5 }, () => crearVersion(db, datos, ids).version);
}

async function enviar(cookie: string, cuerpo: Record<string, unknown>) {
  return revision.POST(peticion("POST", "/api/central/revision", { cookie, cuerpo }));
}

describe("POST /api/central/revision (enviar a revisión)", () => {
  it("mateo envía 5 versiones con el enlace de Drive de su perfil", async () => {
    const cookie = await entrar(MATEO);
    const versiones = cincoVersiones();
    const r = await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: versiones });
    expect(r.status).toBe(201);
    const [fila] = doble.filas("envio_revision");
    expect(fila).toMatchObject({ cliente_id: ID_HUGO, clipper_id: MATEO.id, cuenta_social_id: CUENTA, version_ids: versiones, enlace_drive: "https://drive.google.com/drive/folders/mateo", tipo: "trial", estado: "pendiente" });
    expect((await r.json()).envio.id).toBe(fila.id);
  });

  it("con un enlace propio del envío usa ese; un enlace que no es http da 400", async () => {
    const cookie = await entrar(MATEO);
    const versiones = cincoVersiones();
    expect((await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: versiones, enlace_drive: "https://drive.google.com/drive/folders/envio-2", tipo: "feed" })).status).toBe(201);
    expect(doble.filas("envio_revision")[0]).toMatchObject({ enlace_drive: "https://drive.google.com/drive/folders/envio-2", tipo: "feed" });
    const malo = await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: versiones, enlace_drive: "mi carpeta" });
    expect(malo.status).toBe(400);
    expect((await malo.json()).error.campo).toBe("enlace_drive");
  });

  it("sin carpeta de Drive en el perfil ni en el envío: 400 que lo explica", async () => {
    doble.tabla("persona").get(MATEO.id)!.carpeta_drive = null;
    const cookie = await entrar(MATEO);
    const r = await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: cincoVersiones() });
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("falta_drive");
  });

  it("una versión que no está en este equipo: 400 y no se envía nada", async () => {
    const cookie = await entrar(MATEO);
    const r = await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: [...cincoVersiones(), "01JNOESTA0000000000000000"] });
    expect(r.status).toBe(400);
    expect((await r.json()).error.campo).toBe("version_ids");
    expect(doble.filas("envio_revision")).toEqual([]);
  });

  it("el usuario no envía a revisión (403)", async () => {
    const cookie = await entrar(HUGO_U);
    const r = await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: ["x"] });
    expect(r.status).toBe(403);
  });

  it("en modo local (v1) la ruta no existe (404 sin_central)", async () => {
    desactivarModoCentral();
    const v1 = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "dueno@ejemplo.com", contrasena: "contrasena-larga" } }));
    expect(v1.status).toBe(201);
    const r = await revision.GET(peticion("GET", "/api/central/revision", { cookie: cookieDe(v1) }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("sin_central");
  });
});

describe("POST /api/central/revision · un enlace de archivo por versión (cuenta compartida de otro clipper)", () => {
  const archivo = (n: number) => `https://drive.google.com/file/d/archivo-${n}/view`;

  it("con la cuenta compartida de ana, un enlace por versión: se guardan en enlaces_version", async () => {
    const cookie = await entrar(MATEO);
    const [v1, v2] = cincoVersiones();
    const r = await enviar(cookie, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version: { [v1]: ` ${archivo(1)} `, [v2]: archivo(2) } });
    expect(r.status).toBe(201);
    expect(doble.filas("envio_revision")[0]).toMatchObject({ cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version: { [v1]: archivo(1), [v2]: archivo(2) } });
  });

  it("con la cuenta compartida de ana y sin el enlace de alguna versión: 400 falta_enlace_version", async () => {
    const cookie = await entrar(MATEO);
    const [v1, v2] = cincoVersiones();
    for (const enlaces_version of [undefined, { [v1]: archivo(1) }, { [v1]: archivo(1), [v2]: "  " }]) {
      const r = await enviar(cookie, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version });
      expect(r.status).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "falta_enlace_version", campo: "enlaces_version" });
    }
    expect(doble.filas("envio_revision")).toEqual([]);
  });

  it("enlaces que no valen: no http, carpeta de Drive, de otra versión, repetidos o no objeto → 400", async () => {
    const cookie = await entrar(MATEO);
    const [v1, v2] = cincoVersiones();
    const malos: unknown[] = [
      { [v1]: "mi archivo", [v2]: archivo(2) },
      { [v1]: "https://drive.google.com/drive/folders/carpeta", [v2]: archivo(2) },
      { [v1]: archivo(1), [v2]: archivo(2), "01JOTRAVERSION00000000000": archivo(3) },
      { [v1]: archivo(1), [v2]: archivo(1) },
      [archivo(1), archivo(2)],
    ];
    for (const enlaces_version of malos) {
      const r = await enviar(cookie, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version });
      expect(r.status, JSON.stringify(enlaces_version)).toBe(400);
      expect((await r.json()).error.campo).toBe("enlaces_version");
    }
    expect(doble.filas("envio_revision")).toEqual([]);
  });

  // S1-1 (auditoría 17-dic): solo enlaces de archivo de Drive y la huella de cada versión para que la app del dueño compare.
  it("un enlace por versión que no es de un archivo de Drive (YouTube, otra web): 400", async () => {
    const cookie = await entrar(MATEO);
    const [v1, v2] = cincoVersiones();
    for (const malo of ["https://www.youtube.com/watch?v=abc", "https://ejemplo.com/video.mp4", "http://drive.google.com/file/d/abc/view"]) {
      const r = await enviar(cookie, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version: { [v1]: malo, [v2]: archivo(2) } });
      expect(r.status, malo).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "drive_no_archivo", campo: "enlaces_version" });
    }
    expect(doble.filas("envio_revision")).toEqual([]);
  });

  it("con la cuenta compartida guarda huellas_version con la huella de cada versión", async () => {
    const cookie = await entrar(MATEO);
    const [v1, v2] = cincoVersiones();
    const huella = (v: string) => (db.prepare("SELECT huella_dhash FROM version WHERE id = ?").get(v) as { huella_dhash: string }).huella_dhash;
    expect((await enviar(cookie, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version: { [v1]: archivo(1), [v2]: archivo(2) } })).status).toBe(201);
    expect(doble.filas("envio_revision")[0].huellas_version).toEqual({ [v1]: huella(v1), [v2]: huella(v2) });
  });

  it("auditoría 18-dic: a la compartida de otro, una versión sin huella (menos de 8 s) da 400 sin_huella y no envía", async () => {
    const cookie = await entrar(MATEO);
    const [v1, v2] = cincoVersiones();
    db.prepare("UPDATE version SET huella_dhash = NULL WHERE id = ?").run(v2);
    const r = await enviar(cookie, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version: { [v1]: archivo(1), [v2]: archivo(2) } });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "sin_huella", campo: "version_ids" });
    expect(doble.filas("envio_revision")).toEqual([]);
    // A su cuenta propia, sí.
    expect((await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: [v2] })).status).toBe(201);
  });

  it("con su cuenta propia no se piden ni se guardan enlaces por versión (como hoy)", async () => {
    const cookie = await entrar(MATEO);
    const [v1] = cincoVersiones();
    expect((await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: [v1] })).status).toBe(201);
    expect((await enviar(cookie, { cuenta_social_id: CUENTA, version_ids: [v1], enlaces_version: { [v1]: archivo(1) } })).status).toBe(201);
    for (const f of doble.filas("envio_revision")) {
      expect(f.enlaces_version ?? {}).toEqual({});
      expect(f.huellas_version ?? {}).toEqual({});
    }
  });
});

describe("GET /api/central/revision", () => {
  it("navarro ve la cola con el clipper, la cuenta, las versiones y «Ver en Drive»; mateo, solo lo suyo", async () => {
    const cm = await entrar(MATEO);
    expect((await enviar(cm, { cuenta_social_id: CUENTA, version_ids: cincoVersiones() })).status).toBe(201);
    const mateo = await (await revision.GET(peticion("GET", "/api/central/revision", { cookie: cm }))).json();
    expect(mateo).toMatchObject({ puede_revisar: false, puede_publicar: false, en_prueba: true, cola: [], carpeta_drive: "https://drive.google.com/drive/folders/mateo" });
    expect(mateo.mios).toHaveLength(1);
    expect(mateo.cuentas).toEqual([
      { id: CUENTA, red: "instagram", usuario: "hugo.ai.clips2", compartida_de_otro: false },
      { id: COMPARTIDA, red: "instagram", usuario: "hugo.compartida", compartida_de_otro: true },
    ]);

    const cp = await entrar(NAVARRO);
    const navarro = await (await revision.GET(peticion("GET", "/api/central/revision", { cookie: cp }))).json();
    expect(navarro.puede_revisar).toBe(true);
    expect(navarro.cola).toHaveLength(1);
    expect(navarro.cola[0]).toMatchObject({
      clipper: { id: MATEO.id, nombre: "mateo", en_prueba: true },
      cuenta: { red: "instagram", usuario: "hugo.ai.clips2" },
      enlace_drive: "https://drive.google.com/drive/folders/mateo",
      estado: "pendiente",
    });
    expect(navarro.cola[0].version_ids).toHaveLength(5);
  });

  it("ana (clipper con check) puede publicar directo", async () => {
    const r = await (await revision.GET(peticion("GET", "/api/central/revision", { cookie: await entrar(ANA) }))).json();
    expect(r).toMatchObject({ en_prueba: false, puede_publicar: true, puede_revisar: false });
  });
});

describe("POST /api/central/revision/:id (pedir cambios, aprobar, dar el check)", () => {
  async function envioDeMateo(): Promise<string> {
    const cm = await entrar(MATEO);
    const r = await enviar(cm, { cuenta_social_id: CUENTA, version_ids: cincoVersiones() });
    return (await r.json()).envio.id as string;
  }
  const accion = (cookie: string, id: string, cuerpo: Record<string, unknown>) =>
    revisar.POST(peticion("POST", `/api/central/revision/${id}`, { cookie, cuerpo }), params({ id }));

  it("«Pedir cambios» guarda el comentario y mateo lo ve en sus envíos", async () => {
    const id = await envioDeMateo();
    const cp = await entrar(NAVARRO);
    expect((await accion(cp, id, { accion: "cambios", comentario: "Más corto el gancho" })).status).toBe(200);
    const mios = (await (await revision.GET(peticion("GET", "/api/central/revision", { cookie: await entrar(MATEO) }))).json()).mios;
    expect(mios[0]).toMatchObject({ estado: "cambios", comentario: "Más corto el gancho" });
  });

  it("«Aprobar y publicar» crea 5 encargos para mateo (su cuenta: no baja nada ni pasa huellas)", async () => {
    const id = await envioDeMateo();
    const r = await accion(await entrar(NAVARRO), id, { accion: "aprobar" });
    expect(r.status).toBe(200);
    expect((await r.json()).encargos).toBe(5);
    expect(doble.filas("encargo").filter((e) => e.ejecuta === MATEO.id)).toHaveLength(5);
    expect(doble.aprobaciones).toEqual([{ envio: id }]);
    expect(motor.llamadas).not.toContain("descargar");
  });

  // S1-1 (arreglos tanda 1): a la compartida de otro clipper, la huella la fija quien aprueba con lo que baja de Drive.
  describe("a la cuenta compartida de ana (otro clipper)", () => {
    const archivo = (n: number) => `https://drive.google.com/file/d/archivo-${n}/view`;
    async function envioACompartida(): Promise<{ id: string; versiones: string[] }> {
      const cm = await entrar(MATEO);
      const [v1, v2] = cincoVersiones();
      const r = await enviar(cm, { cuenta_social_id: COMPARTIDA, version_ids: [v1, v2], enlaces_version: { [v1]: archivo(1), [v2]: archivo(2) } });
      expect(r.status).toBe(201);
      return { id: (await r.json()).envio.id as string, versiones: [v1, v2] };
    }
    /** El archivo que «hay en Drive» (lo copia el motor descargar simulado) y su SHA-256. */
    function videoEnDrive(): string {
      const ruta = path.join(datos, "simulacion", "version-simulada.mp4");
      fs.mkdirSync(path.dirname(ruta), { recursive: true });
      execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=160x284:rate=10", "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", ruta]);
      return createHash("sha256").update(fs.readFileSync(ruta)).digest("hex");
    }
    const restosDeDescarga = () => {
      const t = path.join(datos, "trabajos");
      return fs.existsSync(t) ? fs.readdirSync(t).filter((d) => fs.existsSync(path.join(t, d, "descargar"))) : [];
    };

    it("baja cada versión de su enlace, saca el SHA-256 de los bytes, borra lo bajado y lo pasa a aprobar_envio", async () => {
      videoEnDrive();
      const bytes = fs.readFileSync(path.join(datos, "simulacion", "version-simulada.mp4"));
      const sha = (n: number) => createHash("sha256").update(bytes).update(archivo(n)).digest("hex");
      const { id, versiones } = await envioACompartida();
      const r = await accion(await entrar(NAVARRO), id, { accion: "aprobar" });
      expect(r.status, JSON.stringify(await r.clone().json())).toBe(200);
      expect((await r.json()).encargos).toBe(2);
      expect(doble.aprobaciones).toEqual([{ envio: id, huellas: { [versiones[0]]: sha(1), [versiones[1]]: sha(2) } }]);
      expect(motor.llamadas.filter((m) => m === "descargar")).toHaveLength(2);
      expect(doble.filas("encargo").map((e) => [e.ejecuta, (e.datos as { version_id: string; sha256: string })])).toEqual([
        [ANA.id, expect.objectContaining({ version_id: versiones[0], sha256: sha(1) })],
        [ANA.id, expect.objectContaining({ version_id: versiones[1], sha256: sha(2) })],
      ]);
      expect(restosDeDescarga()).toEqual([]);
    }, 60_000);

    it("si una bajada falla: 502 con el motivo en es/en y no se aprueba nada", async () => {
      videoEnDrive();
      const { id } = await envioACompartida();
      motor.fallar = true;
      const r = await accion(await entrar(NAVARRO), id, { accion: "aprobar" });
      expect(r.status).toBe(502);
      const err = (await r.json()).error;
      expect(err.codigo).toBe("drive_bajada_fallida");
      expect(err.mensaje).toMatch(/No se ha aprobado nada/);
      expect(err.mensaje_en).toMatch(/Nothing was approved/);
      expect(doble.aprobaciones).toEqual([]);
      expect(doble.tabla("envio_revision").get(id)!.estado).toBe("pendiente");
      expect(doble.filas("encargo")).toEqual([]);
      expect(restosDeDescarga()).toEqual([]);
    });

    it("quien no puede revisar (el propio clipper) recibe 403 sin bajar nada de Drive", async () => {
      videoEnDrive();
      const { id } = await envioACompartida();
      const r = await accion(await entrar(MATEO), id, { accion: "aprobar" });
      expect(r.status).toBe(403);
      expect(motor.llamadas).not.toContain("descargar");
      expect(doble.tabla("envio_revision").get(id)!.estado).toBe("pendiente");
    });
  });

  it("si la cuenta pasa a compartida de otro entre la lectura y la RPC (23514): 409 «vuelve a intentarlo» en es/en", async () => {
    const id = await envioDeMateo();
    doble.antesDeAprobar = () => Object.assign(doble.tabla("cuenta_social").get(CUENTA)!, { compartida: true, clipper_id: ANA.id });
    const r = await accion(await entrar(NAVARRO), id, { accion: "aprobar" });
    expect(r.status).toBe(409);
    const err = (await r.json()).error;
    expect(err.codigo).toBe("aprobar_de_nuevo");
    expect(err.mensaje).toMatch(/vuelve a intentarlo/i);
    expect(err.mensaje_en).toMatch(/try again/i);
    expect(doble.filas("encargo")).toEqual([]);
  });

  it("«Dar el check» deja a mateo sin prueba", async () => {
    const id = await envioDeMateo();
    expect((await accion(await entrar(NAVARRO), id, { accion: "check" })).status).toBe(200);
    expect(doble.tabla("membresia").get(`m-${MATEO.id}-${ID_HUGO}`)!.en_prueba).toBe(false);
  });

  it("un clipper que intenta aprobar recibe 403; un envío ya revisado, 409; uno que no existe, 404; una acción rara, 400", async () => {
    const id = await envioDeMateo();
    expect((await accion(await entrar(ANA), id, { accion: "aprobar" })).status).toBe(403);
    const cp = await entrar(NAVARRO);
    expect((await accion(cp, id, { accion: "aprobar" })).status).toBe(200);
    expect((await accion(cp, id, { accion: "cambios" })).status).toBe(409);
    expect((await accion(cp, "01JNOEXISTE000000000000000", { accion: "aprobar" })).status).toBe(404);
    expect((await accion(cp, id, { accion: "borrar" })).status).toBe(400);
  });
});

describe("/api/central/brutos-enlace (brutos del cliente)", () => {
  it("hugo (usuario) pega un enlace de YouTube y mateo lo ve con quién lo compartió", async () => {
    const cj = await entrar(HUGO_U);
    const r = await brutosEnlace.POST(peticion("POST", "/api/central/brutos-enlace", { cookie: cj, cuerpo: { url: "https://www.youtube.com/watch?v=abc", titulo: "Directo del martes" } }));
    expect(r.status).toBe(201);
    const lista = await (await brutosEnlace.GET(peticion("GET", "/api/central/brutos-enlace", { cookie: await entrar(MATEO) }))).json();
    expect(lista.brutos).toEqual([expect.objectContaining({ url: "https://www.youtube.com/watch?v=abc", titulo: "Directo del martes", de: "hugo" })]);
  });

  it("un enlace que no es http: 400", async () => {
    const r = await brutosEnlace.POST(peticion("POST", "/api/central/brutos-enlace", { cookie: await entrar(HUGO_U), cuerpo: { url: "no es un enlace" } }));
    expect(r.status).toBe(400);
    expect((await r.json()).error.campo).toBe("url");
  });
});
