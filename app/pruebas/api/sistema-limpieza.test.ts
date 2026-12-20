// H42 · limpieza de archivos que nunca se borran (ediciones huérfanas, trabajos fallidos o sin fila, versiones borradas).
// Nunca sola: GET = simulación; POST con {confirmar:true} = borra. Solo lo que es seguro sin duda.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as limpieza from "@/app/api/sistema/limpieza/route";
import { nuevoId } from "@/lib/ulid";
import { listarErrores } from "@/lib/registro";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

const VIEJO = "2020-01-01T00:00:00Z";
const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000);

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'x', 'Z1', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, VIEJO, VIEJO);
});

/** Carpeta con un archivo de `bytes` dentro; con `dias` le pone esa antigüedad (mtime) a ella y a <tipo>/<id>. Devuelve la ruta absoluta. */
function carpeta(relativa: string, bytes: number, dias = 3): string {
  const abs = path.join(datos, relativa);
  fs.mkdirSync(abs, { recursive: true });
  fs.writeFileSync(path.join(abs, "a.bin"), Buffer.alloc(bytes));
  const t = hace(dias);
  fs.utimesSync(abs, t, t);
  fs.utimesSync(path.join(datos, ...relativa.split("/").slice(0, 2)), t, t);
  return abs;
}

function archivo(relativa: string, bytes: number): string {
  const abs = path.join(datos, relativa);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, Buffer.alloc(bytes));
  return abs;
}

function trabajo(estado: string, o: { id?: string; actualizado?: string; entrada?: unknown; resultado?: unknown } = {}): string {
  const id = o.id ?? nuevoId();
  const cuando = o.actualizado ?? new Date().toISOString();
  db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 0, ?, ?, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, estado, JSON.stringify(o.entrada ?? {}), o.resultado === undefined ? null : JSON.stringify(o.resultado), cuando, cuando,
  );
  return id;
}

function clip(ruta: string | null, borrado = false): string {
  const bruto = nuevoId(), c = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, VIEJO, VIEJO);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, 0, 10, ?, ?, ?, ?)").run(
    c, ids.marca_id, ids.persona_id, bruto, ruta, VIEJO, VIEJO, borrado ? VIEJO : null,
  );
  return c;
}

function version(ruta: string, o: { borrada?: boolean; publicaciones?: { estado: string; borrada?: boolean }[]; clip_id?: string } = {}): string {
  const v = nuevoId();
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, ruta, limpio, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, 'vertical_completo', '[\"0123456789abcdef\"]', ?, 1, ?, ?, ?)").run(
    v, ids.marca_id, ids.persona_id, o.clip_id ?? clip(null), ruta, VIEJO, VIEJO, o.borrada ? VIEJO : null,
  );
  for (const p of o.publicaciones ?? []) {
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, 'trial', ?, ?, ?, ?)").run(
      nuevoId(), ids.marca_id, ids.persona_id, v, cuenta, p.estado, VIEJO, VIEJO, p.borrada ? VIEJO : null,
    );
  }
  return v;
}

const pedirGet = (c: string | null = cookie) => limpieza.GET(peticion("GET", "/api/sistema/limpieza", { cookie: c ?? undefined }));
const pedirPost = (cuerpo: unknown, c: string | null = cookie) => limpieza.POST(peticion("POST", "/api/sistema/limpieza", { cookie: c ?? undefined, cuerpo }));
type Elemento = { ruta: string; bytes: number };
type Respuesta = {
  simulacion: boolean;
  por_tipo: Record<"ediciones" | "trabajos" | "versiones", { elementos: Elemento[]; bytes: number }>;
  total_bytes: number;
  borrados?: Elemento[];
  liberados_bytes?: number;
};
const rutas = (j: Respuesta, tipo: "ediciones" | "trabajos" | "versiones") => j.por_tipo[tipo].elementos.map((e) => e.ruta).sort();

/** Escenario con un poco de todo: lo que debe irse y lo que debe quedarse. */
function escenario() {
  // Ediciones
  const edHuerfana = nuevoId();
  carpeta(`ediciones/${edHuerfana}`, 100);
  const edHecha = nuevoId();
  carpeta(`ediciones/${edHecha}`, 7);
  trabajo("hecho", { entrada: { entradas: { spec: path.join(datos, "ediciones", edHecha, "spec.json") } } });
  const edEnCola = nuevoId();
  carpeta(`ediciones/${edEnCola}`, 7);
  trabajo("en_cola", { entrada: { entradas: { spec: path.join(datos, "ediciones", edEnCola, "spec.json") } } });
  const edFallida = nuevoId(); // la usa un trabajo fallido: aún hay una fila que la nombra → se queda
  carpeta(`ediciones/${edFallida}`, 7);
  trabajo("fallido", { actualizado: VIEJO, entrada: { entradas: { spec: path.join(datos, "ediciones", edFallida, "spec.json") } } });
  const edReciente = nuevoId(); // huérfana pero de hoy: puede estar naciendo
  carpeta(`ediciones/${edReciente}`, 7, 0);

  // Trabajos
  const tFallidoViejo = trabajo("fallido", { actualizado: VIEJO });
  carpeta(`trabajos/${tFallidoViejo}/salida`, 200);
  const tFallidoNuevo = trabajo("fallido", { actualizado: hace(2).toISOString() });
  carpeta(`trabajos/${tFallidoNuevo}/salida`, 7);
  const tHecho = trabajo("hecho", { actualizado: VIEJO });
  carpeta(`trabajos/${tHecho}/salida`, 7);
  const tEnCurso = trabajo("en_curso", { actualizado: VIEJO });
  carpeta(`trabajos/${tEnCurso}/salida`, 7);
  const tFallidoConClip = trabajo("fallido", { actualizado: VIEJO }); // un clip vivo apunta a su salida → se queda
  carpeta(`trabajos/${tFallidoConClip}/salida`, 7);
  clip(`trabajos/${tFallidoConClip}/salida/clip.mp4`);
  const tSinFila = nuevoId();
  carpeta(`trabajos/${tSinFila}/salida`, 300);
  const tSinFilaReciente = nuevoId();
  carpeta(`trabajos/${tSinFilaReciente}`, 7, 0);
  const pub = nuevoId(); // carpeta temporal de una publicación (lleva el id de la publicación): se queda
  const vPub = version(`versiones/${nuevoId()}.mp4`);
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'pendiente', ?, ?)").run(pub, ids.marca_id, ids.persona_id, vPub, cuenta, VIEJO, VIEJO);
  carpeta(`trabajos/${pub}`, 7);

  // Versiones (los archivos, dentro de la salida de un trabajo hecho, como en la app)
  const tVers = trabajo("hecho", { actualizado: VIEJO });
  const rBorrada = `trabajos/${tVers}/salida/borrada.mp4`;
  archivo(rBorrada, 400);
  version(rBorrada, { borrada: true });
  const rBorradaPublicacionBorrada = `trabajos/${tVers}/salida/pub-borrada.mp4`;
  archivo(rBorradaPublicacionBorrada, 50);
  version(rBorradaPublicacionBorrada, { borrada: true, publicaciones: [{ estado: "fallida", borrada: true }] });
  const rConPublicacion = `trabajos/${tVers}/salida/con-pub.mp4`;
  archivo(rConPublicacion, 7);
  version(rConPublicacion, { borrada: true, publicaciones: [{ estado: "publicada" }] });
  const rViva = `trabajos/${tVers}/salida/viva.mp4`;
  archivo(rViva, 7);
  version(rViva);
  const rCompartida = `trabajos/${tVers}/salida/compartida.mp4`; // una borrada y otra viva con el mismo archivo
  archivo(rCompartida, 7);
  version(rCompartida, { borrada: true });
  version(rCompartida);
  const rDeClip = `trabajos/${tVers}/salida/de-clip.mp4`; // un clip vivo usa ese archivo
  archivo(rDeClip, 7);
  version(rDeClip, { borrada: true });
  clip(rDeClip);
  const rBruto = `brutos/${nuevoId()}.mp4`; // nunca brutos/
  archivo(rBruto, 7);
  version(rBruto, { borrada: true });

  // Lo que nunca se toca
  const intocables = [archivo("brutos/x.mp4", 5), archivo("estilos/e1/spec.json", 5), archivo("modelos/m.bin", 5), archivo("maestria.db", 5), archivo("maestria.db.copia", 5)];

  return {
    edHuerfana, edHecha, edEnCola, edFallida, edReciente,
    tFallidoViejo, tFallidoNuevo, tHecho, tEnCurso, tFallidoConClip, tSinFila, tSinFilaReciente, pub,
    rBorrada, rBorradaPublicacionBorrada, rConPublicacion, rViva, rCompartida, rDeClip, rBruto, intocables,
  };
}

describe("H42 · limpieza (GET simulación, POST con confirmar)", () => {
  it("sin sesión: 401", async () => {
    expect((await pedirGet(null)).status).toBe(401);
    expect((await pedirPost({ confirmar: true }, null)).status).toBe(401);
  });

  it("GET lista por tipo lo que borraría, con bytes y total, y no borra nada", async () => {
    const e = escenario();
    const r = await pedirGet();
    expect(r.status).toBe(200);
    const j = (await r.json()) as Respuesta;
    expect(j.simulacion).toBe(true);
    expect(rutas(j, "ediciones")).toEqual([`ediciones/${e.edHuerfana}`]);
    expect(rutas(j, "trabajos")).toEqual([`trabajos/${e.tFallidoViejo}`, `trabajos/${e.tSinFila}`].sort());
    expect(rutas(j, "versiones")).toEqual([e.rBorrada, e.rBorradaPublicacionBorrada].sort());
    expect(j.por_tipo.ediciones.bytes).toBe(100);
    expect(j.por_tipo.trabajos.bytes).toBe(500);
    expect(j.por_tipo.versiones.bytes).toBe(450);
    expect(j.total_bytes).toBe(1050);
    expect(j.borrados).toBeUndefined();
    // Nada borrado
    for (const rel of [`ediciones/${e.edHuerfana}`, `trabajos/${e.tFallidoViejo}`, `trabajos/${e.tSinFila}`, e.rBorrada, e.rBorradaPublicacionBorrada]) {
      expect(fs.existsSync(path.join(datos, rel))).toBe(true);
    }
    // GET no deja actividad
    expect(db.prepare("SELECT COUNT(*) AS n FROM actividad WHERE tipo = 'sistema.limpieza'").get()).toEqual({ n: 0 });
  });

  it("POST sin confirmar:true da 400 y no borra nada", async () => {
    const e = escenario();
    for (const cuerpo of [{}, { confirmar: "true" }, { confirmar: 1 }, { confirmar: false }]) {
      const r = await pedirPost(cuerpo);
      expect(r.status).toBe(400);
      expect((await r.json()).error.codigo).toBe("datos_invalidos");
    }
    expect(fs.existsSync(path.join(datos, "ediciones", e.edHuerfana))).toBe(true);
    expect(fs.existsSync(path.join(datos, "trabajos", e.tSinFila))).toBe(true);
    expect(fs.existsSync(path.join(datos, e.rBorrada))).toBe(true);
  });

  it("POST con confirmar:true borra solo lo esperado, lo que está en uso se queda y queda en la actividad", async () => {
    const e = escenario();
    const r = await pedirPost({ confirmar: true });
    expect(r.status).toBe(200);
    const j = (await r.json()) as Respuesta;
    expect(j.simulacion).toBe(false);
    expect(j.total_bytes).toBe(1050);
    expect(j.liberados_bytes).toBe(1050);
    expect(j.borrados!.map((b) => b.ruta).sort()).toEqual(
      [`ediciones/${e.edHuerfana}`, `trabajos/${e.tFallidoViejo}`, `trabajos/${e.tSinFila}`, e.rBorrada, e.rBorradaPublicacionBorrada].sort(),
    );
    // Borrado
    for (const rel of [`ediciones/${e.edHuerfana}`, `trabajos/${e.tFallidoViejo}`, `trabajos/${e.tSinFila}`, e.rBorrada, e.rBorradaPublicacionBorrada]) {
      expect(fs.existsSync(path.join(datos, rel))).toBe(false);
    }
    // Se queda
    const quedan = [
      `ediciones/${e.edHecha}`, `ediciones/${e.edEnCola}`, `ediciones/${e.edFallida}`, `ediciones/${e.edReciente}`,
      `trabajos/${e.tFallidoNuevo}`, `trabajos/${e.tHecho}`, `trabajos/${e.tEnCurso}`, `trabajos/${e.tFallidoConClip}`, `trabajos/${e.tSinFilaReciente}`, `trabajos/${e.pub}`,
      e.rConPublicacion, e.rViva, e.rCompartida, e.rDeClip, e.rBruto,
    ];
    for (const rel of quedan) expect(fs.existsSync(path.join(datos, rel)), rel).toBe(true);
    for (const abs of e.intocables) expect(fs.existsSync(abs)).toBe(true);
    // La base no cambia (solo archivos)
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 9 });
    // La acción queda registrada (conSesion)
    expect(db.prepare("SELECT resultado FROM actividad WHERE tipo = 'sistema.limpieza'").all()).toEqual([{ resultado: "ok" }]);
    // Repetir no encuentra nada más
    const otra = (await (await pedirGet()).json()) as Respuesta;
    expect(otra.total_bytes).toBe(0);
  });

  it("no sigue enlaces simbólicos hacia fuera de la carpeta de datos", async () => {
    const fuera = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-fuera-"));
    const objetivo = path.join(fuera, "importante.mp4");
    fs.writeFileSync(objetivo, Buffer.alloc(1000));
    fs.mkdirSync(path.join(fuera, "dir"));
    fs.writeFileSync(path.join(fuera, "dir", "b.bin"), Buffer.alloc(10));

    // 1) ediciones/<id> que es un enlace a una carpeta de fuera: ni se lista ni se borra
    fs.mkdirSync(path.join(datos, "ediciones"), { recursive: true });
    const edEnlace = nuevoId();
    fs.symlinkSync(path.join(fuera, "dir"), path.join(datos, "ediciones", edEnlace));
    // 2) trabajo sin fila con un enlace dentro hacia un archivo de fuera: se borra la carpeta, no lo de fuera
    const tSinFila = nuevoId();
    carpeta(`trabajos/${tSinFila}`, 20);
    fs.symlinkSync(objetivo, path.join(datos, "trabajos", tSinFila, "enlace.mp4"));
    fs.symlinkSync(path.join(fuera, "dir"), path.join(datos, "trabajos", tSinFila, "enlace-dir"));
    const t = hace(3);
    fs.utimesSync(path.join(datos, "trabajos", tSinFila), t, t);
    // 3) versión borrada cuyo archivo es un enlace hacia fuera: no se lista
    const tVers = trabajo("hecho");
    fs.mkdirSync(path.join(datos, "trabajos", tVers, "salida"), { recursive: true });
    fs.symlinkSync(objetivo, path.join(datos, "trabajos", tVers, "salida", "v.mp4"));
    version(`trabajos/${tVers}/salida/v.mp4`, { borrada: true });
    // 4) versión borrada con una ruta que sale de datos
    version(path.relative(datos, objetivo), { borrada: true });

    const sim = (await (await pedirGet()).json()) as Respuesta;
    expect(rutas(sim, "ediciones")).toEqual([]);
    expect(rutas(sim, "trabajos")).toEqual([`trabajos/${tSinFila}`]);
    expect(sim.por_tipo.trabajos.bytes).toBe(20); // los enlaces no cuentan
    expect(rutas(sim, "versiones")).toEqual([]);

    const r = (await (await pedirPost({ confirmar: true })).json()) as Respuesta;
    expect(r.borrados!.map((b) => b.ruta)).toEqual([`trabajos/${tSinFila}`]);
    expect(fs.existsSync(path.join(datos, "trabajos", tSinFila))).toBe(false);
    expect(fs.readFileSync(objetivo).length).toBe(1000);
    expect(fs.existsSync(path.join(fuera, "dir", "b.bin"))).toBe(true);
    expect(fs.lstatSync(path.join(datos, "ediciones", edEnlace)).isSymbolicLink()).toBe(true);
  });

  it("si trabajos/ entera es un enlace hacia fuera, no se mira dentro", async () => {
    const fuera = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-fuera-"));
    const sinFila = nuevoId();
    fs.mkdirSync(path.join(fuera, sinFila));
    fs.writeFileSync(path.join(fuera, sinFila, "a.bin"), Buffer.alloc(10));
    const t = hace(3);
    fs.utimesSync(path.join(fuera, sinFila), t, t);
    fs.symlinkSync(fuera, path.join(datos, "trabajos"));
    const sim = (await (await pedirGet()).json()) as Respuesta;
    expect(rutas(sim, "trabajos")).toEqual([]);
    await pedirPost({ confirmar: true });
    expect(fs.existsSync(path.join(fuera, sinFila, "a.bin"))).toBe(true);
  });

  it("solo carpetas con nombre de id: archivos sueltos y nombres raros no entran", async () => {
    fs.mkdirSync(path.join(datos, "trabajos"), { recursive: true });
    fs.writeFileSync(path.join(datos, "trabajos", ".DS_Store"), "x");
    carpeta("trabajos/no-es-un-id", 10);
    carpeta("ediciones/..raro", 10);
    const sim = (await (await pedirGet()).json()) as Respuesta;
    expect(sim.total_bytes).toBe(0);
  });
});

describe("H42 · los fallos de borrado llegan a Errores", () => {
  /** Trabajo sin fila, viejo, con una subcarpeta sin permiso de escritura: rmSync no puede vaciarla. */
  function carpetaQueNoSeBorra(): { rel: string; bloqueada: string } {
    const id = nuevoId();
    const abs = path.join(datos, "trabajos", id);
    const bloqueada = path.join(abs, "sub");
    fs.mkdirSync(bloqueada, { recursive: true });
    fs.writeFileSync(path.join(bloqueada, "a.bin"), Buffer.alloc(10));
    fs.chmodSync(bloqueada, 0o555);
    const t = hace(3);
    fs.utimesSync(abs, t, t);
    fs.utimesSync(path.join(datos, "trabajos"), t, t);
    return { rel: `trabajos/${id}`, bloqueada };
  }

  it("si algo no se pudo borrar, apunta UN error en sitio sistema.limpieza con cuántos y el primero (ruta y motivo)", async () => {
    const a = carpetaQueNoSeBorra();
    const b = carpetaQueNoSeBorra();
    try {
      const r = await pedirPost({ confirmar: true });
      expect(r.status).toBe(200);
      const j = (await r.json()) as Respuesta & { fallos: { ruta: string; error: string }[] };
      expect(j.fallos).toHaveLength(2);
      const errores = listarErrores(db, ids.marca_id, {}).filter((x) => x.sitio === "sistema.limpieza");
      expect(errores).toHaveLength(1);
      expect(errores[0].texto).toContain("2");
      expect(errores[0].texto).toContain(j.fallos[0].ruta);
      expect(errores[0].texto).toContain(j.fallos[0].error);
    } finally {
      fs.chmodSync(a.bloqueada, 0o755);
      fs.chmodSync(b.bloqueada, 0o755);
    }
  });

  it("si todo se borra bien, no apunta ningún error", async () => {
    escenario();
    await pedirPost({ confirmar: true });
    expect(listarErrores(db, ids.marca_id, {}).filter((x) => x.sitio === "sistema.limpieza")).toEqual([]);
  });
});

describe("H42 · token de confirmación para la CLI y el MCP (como limpiar lo publicado)", () => {
  it("GET da un token_confirmacion; POST con un token malo da 400 token_invalido y no borra nada", async () => {
    escenario();
    const j = (await (await pedirGet()).json()) as Respuesta & { token_confirmacion: string; caduca_en: string };
    expect(j.token_confirmacion).toMatch(/^conf_/);
    expect(j.caduca_en).toBeTruthy();
    const r = await pedirPost({ confirmar: true, token_confirmacion: "conf_malo" });
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("token_invalido");
    expect((await (await pedirGet()).json()).total_bytes).toBe(j.total_bytes);
  });

  it("POST con el token de la simulación borra, y el token no vale dos veces", async () => {
    escenario();
    const { token_confirmacion } = (await (await pedirGet()).json()) as { token_confirmacion: string };
    const r = await pedirPost({ confirmar: true, token_confirmacion });
    expect(r.status).toBe(200);
    expect(((await r.json()) as Respuesta).borrados!.length).toBeGreaterThan(0);
    expect((await pedirPost({ confirmar: true, token_confirmacion })).status).toBe(400);
  });
});

describe("papelera del kit de carruseles (auditoría 20-dic §6.7)", () => {
  it("entra lo de más de 30 días de carruseles/_papelera y se borra al confirmar; lo reciente se queda", async () => {
    const vieja = carpeta("carruseles/_papelera/c_01abc_2026-10-01-10-00-00", 400, 31);
    const nueva = carpeta("carruseles/_papelera/c_01abc_2026-12-10-10-00-00", 9, 10);
    const j = (await (await pedirGet()).json()) as { por_tipo: Record<string, { elementos: Elemento[]; bytes: number }> };
    expect(j.por_tipo.carruseles.elementos.map((e) => e.ruta)).toEqual(["carruseles/_papelera/c_01abc_2026-10-01-10-00-00"]);
    expect(j.por_tipo.carruseles.bytes).toBe(400);
    expect((await pedirPost({ confirmar: true })).status).toBe(200);
    expect(fs.existsSync(vieja)).toBe(false);
    expect(fs.existsSync(nueva)).toBe(true);
  });
});
