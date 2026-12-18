// A11 · F1b: rutas de Ajustes → Servidor central con la API de gestión SIMULADA (nunca la real) y el llavero de prueba.
// Lo que más importa: el token solo se guarda cifrado y no aparece en claro en la SQLite, el archivo, los logs ni las respuestas.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import { DobleCentral, MATEO, FERNANDO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import * as sesion from "@/app/api/sesion/route";
import * as servidor from "@/app/api/central/servidor/route";
import * as previa from "@/app/api/central/servidor/vista-previa/route";
import * as prepararRuta from "@/app/api/central/servidor/preparar/route";
import * as primera from "@/app/api/central/servidor/primera-cuenta/route";
import { apiGestionSimulada, crearClienteGestion, type ApiSimulada, type Permiso } from "@/lib/central/gestion-supabase";
import { fijarFabricaGestion, fijarRegistroCentral, ARCHIVO_SERVIDOR } from "@/lib/central/servidor";
import { modoCentral } from "@/lib/central/config";

const REF = "abcdefghijklmnopqrst";
const TOKEN = "sbp_prueba_falso_0123456789_abcdef_0123";
const PAQUETE = path.resolve(__dirname, "../../../central/supabase");

let db: Database.Database;
let datos: string;
let cookie: string;
let api: ApiSimulada;
let consola: string[];
const registros: { url: string; anon: string; email: string }[] = [];

function usarApi(opciones: { faltan?: Permiso[]; ref?: string } = {}) {
  api = apiGestionSimulada({ ref: opciones.ref ?? REF, token: TOKEN, faltan: opciones.faltan });
  fijarFabricaGestion((token) => crearClienteGestion({ token, fetch: api.fetch }));
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_CENTRAL_PAQUETE = PAQUETE;
  usarApi();
  registros.length = 0;
  fijarRegistroCentral(async (d) => {
    registros.push({ url: d.url, anon: d.anon, email: d.email });
  });
  consola = [];
  for (const m of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void consola.push(a.map(String).join(" ")));
  }
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

afterEach(() => {
  vi.restoreAllMocks();
  fijarFabricaGestion(null);
  fijarRegistroCentral(null);
  delete process.env.MCLIPS_CENTRAL_PAQUETE;
});

const pegar = (cuerpo: unknown) => servidor.PUT(peticion("PUT", "/api/central/servidor", { cookie, cuerpo }));
const estado = async () => (await servidor.GET(peticion("GET", "/api/central/servidor", { cookie }))).json();
const preparar = (cuerpo: unknown = { confirmar: true }) => prepararRuta.POST(peticion("POST", "/api/central/servidor/preparar", { cookie, cuerpo }));

/** Todo lo que la app ha escrito: cada celda de la SQLite, el archivo guardado y la consola. */
function rastro(): string {
  const tablas = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
  const celdas = tablas.map((t) => JSON.stringify(db.prepare(`SELECT * FROM "${t}"`).all()));
  const archivo = fs.existsSync(path.join(datos, ARCHIVO_SERVIDOR)) ? fs.readFileSync(path.join(datos, ARCHIVO_SERVIDOR), "utf8") : "";
  return [...celdas, archivo, ...consola].join("\n");
}

describe("Ajustes → Servidor central: el token", () => {
  it("sin sesión, 401", async () => {
    const r = await servidor.PUT(peticion("PUT", "/api/central/servidor", { cuerpo: { token: TOKEN, ref: REF } }));
    expect(r.status).toBe(401);
  });

  it("un token sin «Edge Functions» se rechaza diciendo qué permiso falta, y no se guarda", async () => {
    usarApi({ faltan: ["edge_functions"] });
    const r = await pegar({ token: TOKEN, ref: REF });
    expect(r.status).toBe(400);
    const cuerpo = await r.json();
    expect(cuerpo.error.codigo).toBe("servidor_sin_permiso");
    expect(cuerpo.error.mensaje).toContain("Edge Functions (lectura y escritura)");
    expect(cuerpo.error.mensaje_en).toContain("Edge Functions (read and write)");
    expect((await estado()).token_guardado).toBe(false);
  });

  it("un token de otro proyecto se rechaza", async () => {
    usarApi({ ref: "zyxwvutsrqponmlkjihg" });
    const r = await pegar({ token: TOKEN, ref: REF });
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("servidor_otro_proyecto");
  });

  it("un token bueno se guarda SOLO cifrado y nunca vuelve en una respuesta", async () => {
    const r = await pegar({ token: TOKEN, ref: REF });
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.clone().text()).not.toContain(TOKEN);
    const guardado = JSON.parse(fs.readFileSync(path.join(datos, ARCHIVO_SERVIDOR), "utf8"));
    expect(guardado.token_cifrado).toMatch(/^v1:/);
    const e = await estado();
    expect(e).toMatchObject({ ref: REF, token_guardado: true, activo: false, modo: "local" });
    expect(JSON.stringify(e)).not.toContain(TOKEN);
    expect(rastro()).not.toContain(TOKEN);
  });

  it("borrar el token lo quita del archivo", async () => {
    await pegar({ token: TOKEN, ref: REF });
    const r = await servidor.DELETE(peticion("DELETE", "/api/central/servidor", { cookie }));
    expect(r.status).toBe(200);
    expect((await estado()).token_guardado).toBe(false);
    expect(JSON.parse(fs.readFileSync(path.join(datos, ARCHIVO_SERVIDOR), "utf8")).token_cifrado).toBeNull();
  });
});

describe("Preparar mi Supabase", () => {
  beforeEach(async () => {
    expect((await pegar({ token: TOKEN, ref: REF })).status).toBe(200);
  });

  it("la vista previa lista tablas, políticas, funciones, cron y secretos sin cambiar nada", async () => {
    const r = await previa.GET(peticion("GET", "/api/central/servidor/vista-previa", { cookie }));
    expect(r.status, await r.clone().text()).toBe(200);
    const v = await r.json();
    expect(v.tablas).toEqual(expect.arrayContaining(["persona", "cliente", "membresia", "version_esquema"]));
    expect(v.politicas.length).toBeGreaterThan(5);
    expect(v.funciones_sql).toEqual(expect.arrayContaining(["invitar", "primera_persona_superadmin"]));
    expect(v).toHaveProperty("cron");
    expect(v).toHaveProperty("secretos");
    expect(v.al_dia).toBe(false);
    expect(api.escrituras()).toEqual([]);
  });

  it("sin confirmar no aplica nada", async () => {
    const r = await preparar({});
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("confirmacion_requerida");
    expect(api.escrituras()).toEqual([]);
  });

  it("auditoría 18-dic: sin confirmación de email o sin SMTP en Auth no aplica nada ni da el central por listo", async () => {
    for (const auth of [{ mailer_autoconfirm: true, smtp_host: "smtp.agencia.com" }, { mailer_autoconfirm: false, smtp_host: null }]) {
      api.estado.auth = auth;
      const r = await preparar();
      expect(r.status).toBe(400);
      const e = (await r.json()).error;
      expect(e.codigo).toBe("servidor_auth");
      expect(e.mensaje).toContain(auth.mailer_autoconfirm ? "Confirm email" : "SMTP");
      expect(api.escrituras()).toEqual([]);
      expect(await estado()).not.toMatchObject({ anon_guardada: true });
    }
  });

  it("auditoría 18-dic: si el token no puede leer la configuración de Auth, lo dice y no aplica nada", async () => {
    api.estado.auth = null;
    const r = await preparar();
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("servidor_auth_sin_leer");
    expect(api.escrituras()).toEqual([]);
  });

  it("aplica todas las migraciones del central, deja pendiente la primera cuenta y, dos veces, no cambia nada", async () => {
    const r = await preparar();
    expect(r.status, await r.clone().text()).toBe(200);
    const hecho = await r.json();
    const archivos = fs.readdirSync(path.join(PAQUETE, "migrations")).filter((f) => f.endsWith(".sql")).sort();
    expect(hecho.migraciones).toEqual(archivos);
    expect(await estado()).toMatchObject({ url: `https://${REF}.supabase.co`, anon_guardada: true, activo: false, primera_cuenta_pendiente: true, modo: "local" });
    const escrituras = api.escrituras().length;
    const r2 = await preparar();
    expect((await r2.json()).migraciones).toEqual([]);
    expect(api.escrituras().length).toBe(escrituras);
    expect(rastro()).not.toContain(TOKEN);
  });

  it("la primera cuenta se crea con la URL y la anon del proyecto, y entonces la app pasa a modo central", async () => {
    await preparar();
    const r = await primera.POST(peticion("POST", "/api/central/servidor/primera-cuenta", { cookie, cuerpo: { email: "duena@agencia.com", contrasena: "una-contrasena-larga", nombre: "Dueña" } }));
    expect(r.status, await r.clone().text()).toBe(200);
    expect(registros).toEqual([{ url: `https://${REF}.supabase.co`, anon: api.estado.anon, email: "duena@agencia.com" }]);
    expect(modoCentral()).toEqual({ url: `https://${REF}.supabase.co`, anon: api.estado.anon });
    expect(rastro()).not.toContain("una-contrasena-larga");
  });

  it("si el proyecto ya tenía personas, se usa sin pedir primera cuenta", async () => {
    api.estado.hayPersonas = true;
    expect(await (await preparar()).json()).toMatchObject({ activo: true, primera_cuenta_pendiente: false });
    // Ya en modo central: esta sesión local de la v1 deja de valer y hay que entrar con la cuenta del central.
    expect(modoCentral()).toEqual({ url: `https://${REF}.supabase.co`, anon: api.estado.anon });
  });

  it("«Actualizar»: con el proyecto al día la vista previa dice al_dia", async () => {
    await preparar();
    const v = await (await previa.GET(peticion("GET", "/api/central/servidor/vista-previa", { cookie }))).json();
    expect(v).toMatchObject({ al_dia: true, migraciones_pendientes: [] });
  });
});

describe("modo central: solo el superadmin", () => {
  let doble: DobleCentral;
  beforeEach(() => {
    activarModoCentral();
    doble = new DobleCentral().instalar();
    doble.usuario(MATEO);
    doble.usuario(FERNANDO);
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

  it("un clipper no puede ni mirar ni pegar el token (403)", async () => {
    const c = await entrar(MATEO);
    expect((await servidor.GET(peticion("GET", "/api/central/servidor", { cookie: c }))).status).toBe(403);
    expect((await servidor.PUT(peticion("PUT", "/api/central/servidor", { cookie: c, cuerpo: { token: TOKEN, ref: REF } }))).status).toBe(403);
  });

  it("el superadmin sí, y ve que la configuración viene del entorno", async () => {
    const c = await entrar(FERNANDO);
    const r = await servidor.GET(peticion("GET", "/api/central/servidor", { cookie: c }));
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.json()).toMatchObject({ modo: "central", origen: "entorno" });
  });
});
