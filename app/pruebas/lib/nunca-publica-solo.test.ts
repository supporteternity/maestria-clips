// FR-034 (P2 de la matriz de A1): nada se publica solo. Lo único que envía a Zernio (crearPublicacion, POST /v1/posts) es
// POST /api/publicaciones con confirmar:true y el token de una vista previa. El lector horario de métricas, la cola de
// trabajos y el arranque (recuperarTrasCierre) nunca publican ni reintentan, aunque haya publicaciones fallidas, dudosas,
// huérfanas o programadas. Una programada confirmada se envía UNA vez, al confirmar (Zernio la publica a su hora: lo
// pidió la persona); después la app solo pregunta su estado.
// Sin simulación y con el fetch global cambiado por un Zernio falso que apunta todo: nunca sale a internet.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import * as publicar from "@/app/api/publicaciones/route";
import { iniciarLectorHorario, olvidarLector } from "@/lib/lector-horario";
import { recuperarTrasCierre } from "@/lib/cola";
import { colaDeLaApp } from "@/lib/trabajos";
import { guardarClave } from "@/lib/conexiones";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import { nuevoId } from "@/lib/ulid";
import { registrarError } from "@/lib/registro";
import type Database from "better-sqlite3";

const SRC = path.resolve(__dirname, "../../src");
const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;
let zernio: ReturnType<typeof fetchFalso>;
let simularAntes: string | undefined;

/** Envíos a Zernio que publican o preparan publicar (subida del vídeo o crear el post). */
const envios = () => zernio.llamadas.filter((l) => (l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts")) || l.url.pathname.endsWith("/media/presign") || l.metodo === "PUT");

function archivosTs(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return archivosTs(p);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [p] : [];
  });
}

/**
 * L4: los archivos de src que traen `nombres` del módulo `modulo` (ruta sin extensión, relativa a src), sea cual sea la
 * forma de escribir la ruta (@/…, ../…, ./…). Cuenta también `import * as`, `export { … } from` e `import("…")`.
 */
function quienesImportan(modulo: string, nombres: string[], archivos: [string, string][] = archivosTs(SRC).map((f) => [f, fs.readFileSync(f, "utf8")])): string[] {
  const objetivo = path.join(SRC, modulo);
  const resolver = (desde: string, ruta: string) =>
    (ruta.startsWith("@/") ? path.join(SRC, ruta.slice(2)) : ruta.startsWith(".") ? path.resolve(path.dirname(desde), ruta) : ruta).replace(/\.tsx?$/, "");
  const conNombre = new RegExp(`\\b(${nombres.join("|")})\\b`);
  const fuera: string[] = [];
  for (const [f, texto] of archivos) {
    if (f.replace(/\.tsx?$/, "") === objetivo) continue;
    const estaticos = [...texto.matchAll(/\b(?:import|export)\s+(?:type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g)].map((m) => ({ que: m[1], ruta: m[2] }));
    const dinamicos = [...texto.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map((m) => ({ que: "*", ruta: m[1] }));
    const trae = [...estaticos, ...dinamicos].some((i) => resolver(f, i.ruta) === objetivo && (i.que.includes("*") || conNombre.test(i.que)));
    if (trae) fuera.push(path.relative(SRC, f));
  }
  return fuera.sort();
}

function version(): string {
  const t = new Date().toISOString();
  const bruto = nuevoId(), clip = nuevoId(), v = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, t, t);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, t, t);
  fs.mkdirSync(path.join(datos, "versiones"), { recursive: true });
  fs.writeFileSync(path.join(datos, `versiones/${v}.mp4`), "video de prueba");
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', 'Texto #uno', ?, ?, 1, ?, ?)").run(
    v, ids.marca_id, ids.persona_id, clip, `h-${v}`, `versiones/${v}.mp4`, t, t,
  );
  return v;
}

/** Publicación en un estado dado, escrita directamente (como la dejaría un envío anterior). */
function publicacion(estado: "pendiente" | "fallida" | "publicada", o: { zernio?: string | null; conError?: boolean; programada?: string | null } = {}): string {
  const id = nuevoId(), t = new Date(Date.now() - 3_600_000).toISOString();
  let error: string | null = null;
  if (o.conError) {
    error = registrarError(db, { ...ids, sitio: "publicar.zernio", texto: "fallo de prueba" }).id;
  }
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, error_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', ?, ?, ?, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, version(), cuenta, estado, o.zernio ?? null, o.programada ?? (estado === "publicada" ? t : null), error, t, t,
  );
  return id;
}

/** Todas las situaciones que podrían tentar a «publicar solo»: fallida, dudosa, huérfana (cierre a mitad) y programada. */
function sembrarTodas() {
  const manana = new Date(Date.now() + 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
  return {
    fallida: publicacion("fallida", { conError: true }),
    dudosa: publicacion("pendiente", { conError: true }),
    huerfana: publicacion("pendiente"),
    programada: publicacion("pendiente", { zernio: "PROG1", programada: manana }),
    publicada: publicacion("publicada", { zernio: "PUB1" }),
  };
}

const estados = () => Object.fromEntries((db.prepare("SELECT id, estado FROM publicacion").all() as { id: string; estado: string }[]).map((f) => [f.id, f.estado]));

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  olvidarLector();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = (await (await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "cuenta_fr034", zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" } }))).json()).cuenta.id;
  guardarClave(db, ids, "zernio", "zk_clave_de_prueba_fr034_1234");
  // Zernio falso: lista de posts (la programada sigue «scheduled»), analíticas vacías, y crea/sube si alguien lo pide.
  zernio = fetchFalso((metodo, url) => {
    if (url.pathname.endsWith("/v1/posts") && metodo === "GET") return grabada(200, { posts: [{ _id: "PROG1", status: "scheduled", platforms: [{ platform: "instagram", status: "pending" }] }], pagination: { page: 1, pages: 1 } });
    if (url.pathname.endsWith("/v1/analytics")) return grabada(200, { overview: {}, posts: [] });
    if (url.pathname.endsWith("/media/presign")) return grabada(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
    if (metodo === "PUT") return grabada(200, null);
    if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return grabada(201, { post: { _id: "NUEVO", status: "scheduled", platforms: [{ platform: "instagram", status: "pending" }] } });
    return grabada(404, { error: "no previsto" });
  });
  simularAntes = process.env.MCLIPS_SIMULAR;
  process.env.MCLIPS_SIMULAR = "0";
  vi.stubGlobal("fetch", zernio.fetch);
});
afterEach(() => {
  process.env.MCLIPS_SIMULAR = simularAntes;
  vi.unstubAllGlobals();
  olvidarLector();
});

describe("FR-034: nada se publica solo", () => {
  it("en el código, solo lib/publicaciones llama a crearPublicacion y solo POST /api/publicaciones llama a publicar()", () => {
    const llamanCrear: string[] = [];
    const importanPublicar: string[] = [];
    for (const f of archivosTs(SRC)) {
      const texto = fs.readFileSync(f, "utf8");
      const rel = path.relative(SRC, f);
      if (/\.crearPublicacion\(/.test(texto)) llamanCrear.push(rel);
      if (/import\s*\{[^}]*\bpublicar\b[^}]*\}\s*from\s*["']@\/lib\/publicaciones["']/.test(texto)) importanPublicar.push(rel);
    }
    expect(llamanCrear).toEqual([path.join("lib", "publicaciones.ts")]);
    expect(importanPublicar).toEqual([path.join("app", "api", "publicaciones", "route.ts")]);
    // La cola, sus tipos de trabajo, el lector horario y el arranque no tocan nada de publicar.
    for (const f of ["lib/cola.ts", "lib/trabajos.ts", "lib/pipeline.ts", "lib/lector-horario.ts", "lib/metricas.ts", "lib/base.ts", "instrumentation.ts"]) {
      const texto = fs.readFileSync(path.join(SRC, f), "utf8");
      expect(texto, f).not.toMatch(/crearPublicacion|\bpublicar\s*\(|subirVideo|prepararSubida/);
    }
  });

  it("L4: solo una lista fija de archivos trae publicar o publicarImagenSuelta, escriba como escriba la ruta", () => {
    expect(quienesImportan("lib/publicaciones", ["publicar", "publicarImagenSuelta"])).toEqual(
      [
        path.join("app", "api", "fijados", "fijados.ts"), // publicarImagenSuelta, solo con el token de su vista previa (M4)
        path.join("app", "api", "publicaciones", "route.ts"), // publicar, solo con el token de su vista previa
        path.join("lib", "central", "encargos.ts"), // publicar un encargo aprobado (lo confirma quien revisa)
      ].sort(),
    );
  });

  it("L4: solo una lista fija de archivos crea el cliente de ScrapeCreators (gasta créditos)", () => {
    expect(quienesImportan("integraciones/scrapecreators/cliente", ["crearClienteScrapeCreators"])).toEqual(
      [path.join("lib", "competencia.ts"), path.join("lib", "competencia-contenido.ts"), path.join("lib", "estilo-enlace.ts")].sort(),
    );
  });

  it("L4: la búsqueda ve un import relativo y uno con «* as» (no solo «@/lib/publicaciones»)", () => {
    const falsos: [string, string][] = [
      [path.join(SRC, "lib", "uno.ts"), 'import { publicar as p } from "./publicaciones";'],
      [path.join(SRC, "lib", "central", "dos.ts"), 'import * as todo from "../publicaciones";'],
      [path.join(SRC, "app", "tres.ts"), 'const m = await import("@/lib/publicaciones");'],
      [path.join(SRC, "lib", "cuatro.ts"), 'import {\n  crearClienteScrapeCreators,\n} from "../integraciones/scrapecreators/cliente";'],
      [path.join(SRC, "lib", "cinco.ts"), 'import { prepararPublicacion } from "./publicaciones";'], // no publica
    ];
    expect(quienesImportan("lib/publicaciones", ["publicar", "publicarImagenSuelta"], falsos)).toEqual([path.join("app", "tres.ts"), path.join("lib", "central", "dos.ts"), path.join("lib", "uno.ts")]);
    expect(quienesImportan("integraciones/scrapecreators/cliente", ["crearClienteScrapeCreators"], falsos)).toEqual([path.join("lib", "cuatro.ts")]);
  });

  it("el arranque (recuperarTrasCierre) no envía nada: la huérfana queda dudosa para reintentarla a mano", () => {
    const p = sembrarTodas();
    const antes = estados();
    recuperarTrasCierre(db);
    expect(zernio.llamadas).toHaveLength(0);
    expect(estados()).toEqual(antes);
    expect((db.prepare("SELECT error_id FROM publicacion WHERE id = ?").get(p.huerfana) as { error_id: string | null }).error_id).toBeTruthy();
  });

  it("el lector horario (al arrancar y cada hora) solo lee estado y métricas: ni sube ni crea posts, ni reintenta fallidas o dudosas", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const p = sembrarTodas();
      const lector = iniciarLectorHorario({ db: () => db, intervaloMs: 1000 });
      await vi.advanceTimersByTimeAsync(3500); // la lectura del arranque y tres horarias
      lector.parar();
      await new Promise((r) => setTimeout(r, 50));
      expect(zernio.llamadas.length).toBeGreaterThan(0); // sí leyó
      expect(envios()).toEqual([]);
      expect(estados()).toMatchObject({ [p.fallida]: "fallida", [p.dudosa]: "pendiente", [p.huerfana]: "pendiente", [p.programada]: "pendiente", [p.publicada]: "publicada" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("la cola de trabajos no tiene ningún tipo que publique: encolar «publicar» no ejecuta nada en Zernio", async () => {
    sembrarTodas();
    const cola = colaDeLaApp(db);
    let lanzado: unknown = null;
    try {
      cola.encolar({ marca_id: ids.marca_id, persona_id: ids.persona_id, tipo: "publicar", entrada: {} });
      await cola.esperarVacia();
    } catch (e) {
      lanzado = e;
    }
    expect(envios()).toEqual([]);
    const t = db.prepare("SELECT estado FROM trabajo WHERE tipo = 'publicar'").get() as { estado: string } | undefined;
    expect(lanzado !== null || t?.estado !== "hecho").toBe(true);
  });

  it("solo POST /api/publicaciones con confirmar:true y token publica; sin eso, nada", async () => {
    const v = version();
    for (const cuerpo of [{}, { confirmar: true }, { token_confirmacion: "conf_x" }, { confirmar: false, token_confirmacion: "conf_x" }, { confirmar: true, token_confirmacion: "conf_inventado" }]) {
      expect((await publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo }))).status).toBe(400);
    }
    // la vista previa sola tampoco publica
    const r = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: v, cuenta_social_id: cuenta, tipo: "trial" } }));
    expect(r.status).toBe(200);
    expect(envios()).toEqual([]);
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
    const c = await publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: (await r.json()).token_confirmacion } }));
    expect(c.status, await c.clone().text()).toBe(201);
    expect(envios().filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toHaveLength(1);
  });

  it("programada: se envía UNA vez al confirmar (con su fecha, Zernio la publica a su hora); luego el lector solo pregunta su estado", async () => {
    const v = version();
    const manana = new Date(Date.now() + 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
    const r = await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: v, cuenta_social_id: cuenta, tipo: "trial", programada_para: manana } }));
    const c = await publicar.POST(peticion("POST", "/api/publicaciones", { cookie, cuerpo: { confirmar: true, token_confirmacion: (await r.json()).token_confirmacion } }));
    expect(c.status, await c.clone().text()).toBe(201);
    const posts = () => zernio.llamadas.filter((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"));
    expect(posts()).toHaveLength(1);
    expect((posts()[0].cuerpo as { scheduledFor?: string }).scheduledFor).toBe(new Date(manana).toISOString());
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const lector = iniciarLectorHorario({ db: () => db, intervaloMs: 1000 });
      await vi.advanceTimersByTimeAsync(2500);
      lector.parar();
      await new Promise((res) => setTimeout(res, 50));
    } finally {
      vi.useRealTimers();
    }
    expect(posts()).toHaveLength(1); // nada más: ni reenvío ni otra subida
    expect(zernio.llamadas.filter((l) => l.metodo === "PUT")).toHaveLength(1);
  });
});
