// Contrato motores → app (P16 de la matriz de A1; FR-013, FR-019, FR-022): la app lee y guarda bien lo que escriben los
// motores transcribir, recortar y versiones, y una salida inválida termina en `resultado_invalido` sin datos a medias.
// Ligera: sin ffmpeg ni Python. Las salidas son las de los motores (motores/*/ejecutar.py y motores/*/pruebas/
// resultado.esperado.json); `limpiar`, que «versiones» llama por cada versión, se sustituye por uno falso.
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";

import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import { nuevoId } from "@/lib/ulid";
import { Cola } from "@/lib/cola";

const limpiar = vi.hoisted(() => ({ llamadas: [] as string[] }));
vi.mock("@/lib/motores", async (original) => {
  const m = await original<typeof import("@/lib/motores")>();
  return {
    ...m,
    // «limpiar» falso: devuelve el mismo vídeo dentro de datos/trabajos/<id>/<subcarpeta>/ (como el de verdad).
    ejecutarMotor: async (p: { motor: string; trabajo_id: string; subcarpeta?: string; entradas: Record<string, string> }) => {
      if (p.motor !== "limpiar") throw new Error(`motor no previsto en la prueba: ${p.motor}`);
      limpiar.llamadas.push(p.entradas.video);
      const dir = path.join(process.env.MCLIPS_DATOS!, "trabajos", p.trabajo_id, p.subcarpeta ?? "limpiar", "salida");
      fs.mkdirSync(dir, { recursive: true });
      const destino = path.join(dir, path.basename(p.entradas.video));
      fs.copyFileSync(p.entradas.video, destino);
      return { estado: "ok", archivos: [{ ruta: `salida/${path.basename(destino)}`, ruta_absoluta: destino, tipo: "video" }], datos: {}, avisos: [], tiempos_s: {}, carpeta: path.dirname(dir) };
    },
  };
});

const { gancho } = await import("@/lib/pipeline");

let db: Database.Database;
let datos: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeEach(() => {
  ({ db, datos } = prepararApp());
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
  limpiar.llamadas = [];
});

function bruto(): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, "brutos", id), { recursive: true });
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(id, ids.marca_id, ids.persona_id, T, T);
  return id;
}

function clip(brutoId: string): string {
  const id = nuevoId();
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(id, ids.marca_id, ids.persona_id, brutoId, T, T);
  return id;
}

/** Carpeta de trabajo como la deja un motor: salida/<archivos> y el resultado ya leído por lib/motores. */
function resultado(datosMotor: Record<string, unknown>, archivos: { ruta: string; tipo: string; contenido?: string }[]) {
  const carpeta = path.join(datos, "trabajos", nuevoId());
  for (const a of archivos) {
    fs.mkdirSync(path.dirname(path.join(carpeta, a.ruta)), { recursive: true });
    fs.writeFileSync(path.join(carpeta, a.ruta), a.contenido ?? "vídeo");
  }
  return {
    estado: "ok" as const,
    archivos: archivos.map((a) => ({ ruta: a.ruta, ruta_absoluta: path.join(carpeta, a.ruta), tipo: a.tipo })),
    datos: datosMotor,
    avisos: [],
    tiempos_s: { total: 1 },
    carpeta,
  };
}

const ctx = (trabajo_id = nuevoId()) => ({ trabajo_id, marca_id: ids.marca_id, avisar: () => {} }) as never;
const correr = (tipo: string, dominio: Record<string, string>, r: ReturnType<typeof resultado>) => gancho(tipo)!(db, ctx(), dominio, r as never, ids);
const codigo = (p: Promise<unknown>) => p.then(() => "sin error", (e: { codigo?: string }) => e.codigo ?? String(e));

// ── Salidas como las escriben los motores ──
/** motores/transcribir/ejecutar.py: { idioma, modelo, duracion_s, texto, segmentos, palabras: [{ texto, inicio, fin }] }. */
const TRANSCRIPCION = {
  idioma: "es",
  modelo: "large-v3-turbo",
  duracion_s: 10.0,
  texto: "Hola Maestria, esto es una prueba.",
  segmentos: [{ inicio: 0.0, fin: 2.4, texto: "Hola Maestria, esto es una prueba." }],
  palabras: [
    { texto: "Hola", inicio: 0.0, fin: 0.4 },
    { texto: "Maestria,", inicio: 0.4, fin: 1.0 },
    { texto: "esto", inicio: 1.1, fin: 1.3 },
    { texto: "es", inicio: 1.3, fin: 1.4 },
    { texto: "una", inicio: 1.4, fin: 1.6 },
    { texto: "prueba.", inicio: 1.6, fin: 2.4 },
  ],
};
const DATOS_TRANSCRIBIR = { idioma: "es", modelo: "large-v3-turbo", duracion_s: 10.0, segmentos: 1, palabras: 6 };

/** motores/recortar/ejecutar.py (y pruebas/resultado.esperado.json). */
const clipMotor = (n: number, inicio: number, fin: number, puntuacion: number) => ({
  id: `C${n}`, inicio, fin, puntuacion, gancho: "…", tipo_gancho: "otro",
  partes: { hook: 0.4, duration: 1, density: 0.5, pauses: 1, questions: 0, numbers: 0, ending: 1 },
  archivo: `salida/clip_${n}.mp4`, encuadre: "centrado",
});
const DATOS_RECORTAR = { duracion_s: 130.0, clips: [clipMotor(1, 0.0, 60.1, 62), clipMotor(2, 61.2, 118.75, 48)] };

/** motores/versiones/ejecutar.py (y pruebas/resultado.esperado.json): 5 formatos, 3 de ellos con el título. */
const FORMATOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];
const versionMotor = (n: number) => ({
  numero: n, formato: FORMATOS[n - 1], archivo: `salida/version_${n}.mp4`,
  huella_dhash: [`${n}a1b2c3d4e5f6a7b8`.slice(0, 16), `c3d4e5f6a7b8c9d${n}`],
  intentos: 1, cambios: { encuadre: [1.0, "centro"], velocidad: 1.0, recorte_final_s: 0.0, audio: "volume=1.0,highpass=f=80", color: "" },
});
const DATOS_VERSIONES = { duracion_s: 60.0, versiones: [1, 2, 3, 4, 5].map(versionMotor) };

describe("transcribir → bruto (FR-013): palabras con tiempos", () => {
  it("guarda la transcripción del motor y su ruta en el bruto; las palabras llegan con texto, inicio y fin", async () => {
    const b = bruto();
    await correr("transcribir", { bruto_id: b }, resultado(DATOS_TRANSCRIBIR, [{ ruta: "salida/transcripcion.json", tipo: "json", contenido: JSON.stringify(TRANSCRIPCION) }]));
    const fila = db.prepare("SELECT transcripcion_ruta FROM bruto WHERE id = ?").get(b) as { transcripcion_ruta: string };
    expect(fila.transcripcion_ruta).toBe(`brutos/${b}/transcripcion.json`);
    const guardada = JSON.parse(fs.readFileSync(path.join(datos, fila.transcripcion_ruta), "utf8"));
    expect(guardada.palabras).toEqual(TRANSCRIPCION.palabras);
  });

  it("sin palabras (Whisper no oyó nada) también vale: el motor lo avisa, no es un error", async () => {
    const b = bruto();
    await correr("transcribir", { bruto_id: b }, resultado({ ...DATOS_TRANSCRIBIR, palabras: 0 }, [{ ruta: "salida/transcripcion.json", tipo: "json", contenido: JSON.stringify({ ...TRANSCRIPCION, palabras: [] }) }]));
    expect((db.prepare("SELECT transcripcion_ruta FROM bruto WHERE id = ?").get(b) as { transcripcion_ruta: string | null }).transcripcion_ruta).toBeTruthy();
  });

  it.each([
    ["no es JSON", "{ esto no es json"],
    ["no es un objeto", "[1, 2]"],
    ["falta palabras", JSON.stringify({ ...TRANSCRIPCION, palabras: undefined })],
    ["palabra sin fin", JSON.stringify({ ...TRANSCRIPCION, palabras: [{ texto: "Hola", inicio: 0 }] })],
    ["inicio como texto", JSON.stringify({ ...TRANSCRIPCION, palabras: [{ texto: "Hola", inicio: "0.0", fin: 0.4 }] })],
    ["texto que no es texto", JSON.stringify({ ...TRANSCRIPCION, palabras: [{ texto: 7, inicio: 0, fin: 0.4 }] })],
  ])("inválida (%s) → resultado_invalido, y el bruto sigue sin transcripción", async (_caso, contenido) => {
    const b = bruto();
    expect(await codigo(correr("transcribir", { bruto_id: b }, resultado(DATOS_TRANSCRIBIR, [{ ruta: "salida/transcripcion.json", tipo: "json", contenido }])))).toBe("resultado_invalido");
    expect((db.prepare("SELECT transcripcion_ruta FROM bruto WHERE id = ?").get(b) as { transcripcion_ruta: string | null }).transcripcion_ruta).toBeNull();
    expect(fs.existsSync(path.join(datos, "brutos", b, "transcripcion.json"))).toBe(false);
  });

  it("sin transcripcion.json en los archivos → resultado_invalido (ya cubierto en el código; aquí por el contrato)", async () => {
    const b = bruto();
    expect(await codigo(correr("transcribir", { bruto_id: b }, resultado(DATOS_TRANSCRIBIR, [])))).toBe("resultado_invalido");
  });
});

describe("recortar → clips (FR-019): cada clip con su inicio, su fin y su puntuación", () => {
  const archivosRecortar = [{ ruta: "salida/clip_1.mp4", tipo: "video" }, { ruta: "salida/clip_2.mp4", tipo: "video" }];

  it("crea un clip por cada uno del motor, con inicio_s, fin_s, puntuación y su vídeo en datos/", async () => {
    const b = bruto();
    const r = resultado(DATOS_RECORTAR, archivosRecortar);
    await correr("recortar", { bruto_id: b }, r);
    const clips = db.prepare("SELECT inicio_s, fin_s, puntuacion, ruta FROM clip WHERE bruto_id = ? AND eliminado_en IS NULL ORDER BY inicio_s").all(b) as { inicio_s: number; fin_s: number; puntuacion: number; ruta: string }[];
    expect(clips.map((c) => [c.inicio_s, c.fin_s, c.puntuacion])).toEqual([[0.0, 60.1, 62], [61.2, 118.75, 48]]);
    for (const c of clips) expect(fs.existsSync(path.join(datos, c.ruta))).toBe(true);
  });

  it.each([
    ["falta clips", { duracion_s: 130 }],
    ["clips no es una lista", { duracion_s: 130, clips: { C1: 1 } }],
    ["clip sin fin", { duracion_s: 130, clips: [{ ...clipMotor(1, 0, 60, 62), fin: undefined }] }],
    ["inicio como texto", { duracion_s: 130, clips: [clipMotor(1, 0, 60, 62), { ...clipMotor(2, 61, 118, 48), inicio: "61" }] }],
    ["fin antes que el inicio", { duracion_s: 130, clips: [clipMotor(1, 60, 10, 62)] }],
    ["puntuación que no es número", { duracion_s: 130, clips: [{ ...clipMotor(1, 0, 60, 62), puntuacion: "alta" }] }],
    ["archivo que falta", { duracion_s: 130, clips: [{ ...clipMotor(1, 0, 60, 62), archivo: "salida/no_existe.mp4" }] }],
    ["archivo fuera de su carpeta", { duracion_s: 130, clips: [{ ...clipMotor(1, 0, 60, 62), archivo: "../../fuera.mp4" }] }],
  ])("inválida (%s) → resultado_invalido y los clips de antes siguen como estaban", async (_caso, datosMotor) => {
    const b = bruto();
    const previo = clip(b);
    expect(await codigo(correr("recortar", { bruto_id: b }, resultado(datosMotor as Record<string, unknown>, archivosRecortar)))).toBe("resultado_invalido");
    const vivos = db.prepare("SELECT id FROM clip WHERE bruto_id = ? AND eliminado_en IS NULL").all(b) as { id: string }[];
    expect(vivos.map((c) => c.id)).toEqual([previo]);
  });
});

describe("versiones → versiones del clip (FR-022): los 5 formatos, con el título en los suyos", () => {
  const archivosVersiones = [1, 2, 3, 4, 5].map((n) => ({ ruta: `salida/version_${n}.mp4`, tipo: "video" }));

  it("guarda las 5 versiones limpias con su formato (franjas_titulo, titulo_subrayado y titulo_desaparece llevan el título) y su huella", async () => {
    const c = clip(bruto());
    await correr("versiones", { clip_id: c }, resultado(DATOS_VERSIONES, archivosVersiones));
    const filas = db.prepare("SELECT formato, huella_dhash, ruta, limpio FROM version WHERE clip_id = ? AND eliminado_en IS NULL").all(c) as { formato: string; huella_dhash: string; ruta: string; limpio: number }[];
    expect(filas.map((f) => f.formato).sort()).toEqual([...FORMATOS].sort());
    expect(filas.filter((f) => f.formato.includes("titulo"))).toHaveLength(3);
    for (const f of filas) {
      const n = FORMATOS.indexOf(f.formato) + 1;
      expect(JSON.parse(f.huella_dhash)).toEqual(versionMotor(n).huella_dhash);
      expect(f.limpio).toBe(1);
      expect(fs.existsSync(path.join(datos, f.ruta))).toBe(true);
    }
    expect(limpiar.llamadas).toHaveLength(5);
  });

  it("decisión 3.6: guarda el gancho quemado (gancho_pantalla), su aspecto y su origen (del dominio); sin gancho o con uno que no vale, null", async () => {
    const c = clip(bruto());
    const ganchos = ["Uno", "Dos", "  ", "x".repeat(121), "Cinco"];
    const conGancho = { duracion_s: 60, versiones: [1, 2, 3, 4, 5].map((n) => ({ ...versionMotor(n), gancho: ganchos[n - 1], gancho_aspecto: n === 2 ? "classic" : n === 5 ? "raro" : "maestria" })) };
    await correr("versiones", { clip_id: c, gancho_origen: "ia" }, resultado(conGancho, archivosVersiones));
    const filas = db.prepare("SELECT formato, gancho_pantalla, gancho_origen, gancho_aspecto FROM version WHERE clip_id = ? AND eliminado_en IS NULL").all(c) as Record<string, string | null>[];
    const de = (f: string) => filas.find((x) => x.formato === f);
    expect(de("base")).toMatchObject({ gancho_pantalla: "Uno", gancho_origen: "ia", gancho_aspecto: "maestria" });
    expect(de("vertical_completo")).toMatchObject({ gancho_pantalla: "Dos", gancho_origen: "ia", gancho_aspecto: "classic" });
    expect(de("franjas_titulo")).toMatchObject({ gancho_pantalla: null, gancho_origen: null, gancho_aspecto: null });
    expect(de("titulo_subrayado")).toMatchObject({ gancho_pantalla: null, gancho_origen: null, gancho_aspecto: null });
    expect(de("titulo_desaparece")).toMatchObject({ gancho_pantalla: "Cinco", gancho_aspecto: "maestria" });
  });

  it("decisión 3.6: un origen desconocido en el dominio no se guarda", async () => {
    const c = clip(bruto());
    const conGancho = { duracion_s: 60, versiones: [1, 2, 3, 4, 5].map((n) => ({ ...versionMotor(n), gancho: `G${n}` })) };
    await correr("versiones", { clip_id: c, gancho_origen: "inventado" }, resultado(conGancho, archivosVersiones));
    const origenes = db.prepare("SELECT DISTINCT gancho_origen FROM version WHERE clip_id = ?").all(c) as { gancho_origen: string | null }[];
    expect(origenes).toEqual([{ gancho_origen: null }]);
  });

  it.each([
    ["falta versiones", { duracion_s: 60 }],
    ["versiones vacía", { duracion_s: 60, versiones: [] }],
    ["formato desconocido", { duracion_s: 60, versiones: [versionMotor(1), { ...versionMotor(2), formato: "titulo_gigante" }] }],
    ["huella que no es una lista de textos", { duracion_s: 60, versiones: [{ ...versionMotor(1), huella_dhash: "a1b2" }] }],
    ["archivo que no es texto", { duracion_s: 60, versiones: [{ ...versionMotor(1), archivo: 5 }] }],
    ["archivo que falta", { duracion_s: 60, versiones: [{ ...versionMotor(1), archivo: "salida/no_existe.mp4" }] }],
  ])("inválida (%s) → resultado_invalido, sin limpiar nada y con las versiones de antes intactas", async (_caso, datosMotor) => {
    const c = clip(bruto());
    const previa = nuevoId();
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'base', 1, ?, ?)").run(previa, ids.marca_id, ids.persona_id, c, T, T);
    expect(await codigo(correr("versiones", { clip_id: c }, resultado(datosMotor as Record<string, unknown>, archivosVersiones)))).toBe("resultado_invalido");
    expect(limpiar.llamadas).toHaveLength(0);
    expect((db.prepare("SELECT id FROM version WHERE clip_id = ? AND eliminado_en IS NULL").all(c) as { id: string }[]).map((v) => v.id)).toEqual([previa]);
  });
});

describe("por la cola: una salida inválida deja el trabajo fallido con resultado_invalido (no un 500)", () => {
  it("recortar sin clips → trabajo fallido, codigo resultado_invalido y el error en Logs", async () => {
    const b = bruto();
    const cola = new Cola(db);
    cola.registrar("recortar", { pesado: true }, async (_e, c) => {
      await gancho("recortar")!(db, c, { bruto_id: b }, resultado({ duracion_s: 1 }, []) as never, ids);
    });
    const t = cola.encolar({ ...ids, tipo: "recortar", entrada: {} });
    await cola.esperarVacia();
    const f = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(t.id) as { estado: string; resultado_json: string };
    expect(f.estado).toBe("fallido");
    expect(JSON.parse(f.resultado_json).codigo).toBe("resultado_invalido");
    expect((db.prepare("SELECT COUNT(*) n FROM error_app WHERE sitio = 'trabajo.recortar'").get() as { n: number }).n).toBe(1);
  });
});


