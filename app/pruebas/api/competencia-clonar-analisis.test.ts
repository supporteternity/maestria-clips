// «Clonar edición» desde Competencia (diseño 2026-12-18 competencia §7.4 paso 3, plan T7b): el trabajo `estilo_enlace`
// con `video_competencia_id`. ScrapeCreators con sus grabadas (MCLIPS_SIMULAR=1), descargar y transcribir falsos,
// Claude falso; la validación con la marca solo se mira encolada (el render falla sin kit).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { nombreLibre, origenDeEstilo, ponerMuestra, type EntradaEnlace } from "@/lib/estilo-enlace";
import { guardarBranding } from "@/lib/branding";
import { fijarLogo } from "@/lib/marca";
import { nuevoId } from "@/lib/ulid";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 90_000 });

const RAIZ_REAL = path.resolve(__dirname, "../../..");
const SERIE = JSON.parse(fs.readFileSync(path.join(RAIZ_REAL, "motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const DEL_REEL = { accent: "#FFD400", good: "#16A34A", bad: "#E5322D", ink: "#111111" };
const DE_LA_MARCA = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };
const SPEC_BUENO = { ...SERIE, brand: DEL_REEL };
const ANALISIS = { copiado: [{ que: "Subtítulos de 2 palabras", tiempo_s: 0.2 }], aproximado: [], no_copiado: [] };
const URL_IG = "https://www.instagram.com/reel/DLDXI0fylTC/";
const URL_TT = "https://www.tiktok.com/@rival/video/7517114944362499342";
const T = "2026-12-01T00:00:00Z";

let db: Database.Database;
let datos: string;
let raiz: string;
let video: string;
let ids: { marca_id: string; persona_id: string };
let llamadas: number;

function motorFalso(nombre: string, cuerpo: string) {
  fs.mkdirSync(path.join(raiz, "motores", nombre), { recursive: true });
  fs.writeFileSync(
    path.join(raiz, "motores", nombre, "ejecutar.py"),
    `import json, shutil, sys\nsys.path.insert(0, ${JSON.stringify(path.join(RAIZ_REAL, "motores"))})\nfrom comun import motor\ndef trabajo(ctx):\n${cuerpo}\nsys.exit(motor.ejecutar(${JSON.stringify(nombre)}, trabajo))\n`,
  );
}

beforeAll(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-clonar-"));
  video = path.join(raiz, "reel.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:size=360x640:rate=15:d=3", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", video]);
  motorFalso("descargar", `    d = ctx.salida / "video.mp4"\n    shutil.copyfile(${JSON.stringify(video)}, d)\n    ctx.anadir_archivo(d, "video")`);
  motorFalso("transcribir", `    ctx.ruta_entrada("video")\n    d = ctx.salida / "transcripcion.json"\n    d.write_text(json.dumps({"palabras": [{"texto": "hola", "inicio": 0.2, "fin": 0.6}]}))\n    ctx.anadir_archivo(d, "json")`);
  // De reelkit la app lee la documentación y el spec de serie (kit/, estilos/). La validación de la muestra es un render
  // de HyperFrames (25–50 s por prueba) que aquí nadie mira: el falso devuelve el vídeo como si lo hubiera renderizado.
  motorFalso("reelkit", `    d = ctx.salida / "video.mp4"\n    shutil.copyfile(${JSON.stringify(video)}, d)\n    ctx.anadir_archivo(d, "video")`);
  for (const sub of ["kit", "estilos"]) fs.symlinkSync(path.join(RAIZ_REAL, "motores", "reelkit", sub), path.join(raiz, "motores", "reelkit", sub));
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_RAIZ = raiz;
  await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  llamadas = 0;
});
afterEach(() => {
  delete process.env.MCLIPS_RAIZ;
  fijarEjecutorIA(null);
});

/** Claude falso: contesta en orden las respuestas dadas. */
function claude(...respuestas: unknown[]) {
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    llamadas++;
    const r = JSON.stringify(respuestas[Math.min(llamadas - 1, respuestas.length - 1)]);
    return { codigo: 0, salida: r, stdout: r };
  };
  fijarEjecutorIA(ejecutor);
}

function reelDeCompetencia(red: "instagram" | "tiktok", url: string): string {
  const cuenta = nuevoId();
  const v = nuevoId();
  db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'rival', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, red, T, T);
  db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)").run(v, ids.marca_id, ids.persona_id, cuenta, url, T, T);
  return v;
}

/** Bruto transcrito de la marca con su vídeo en datos/. */
function bruto(origen: string, creado = T, url: string | null = null): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, "brutos", id), { recursive: true });
  fs.copyFileSync(video, path.join(datos, "brutos", id, "video.mp4"));
  fs.writeFileSync(path.join(datos, "brutos", id, "transcripcion.json"), JSON.stringify({ palabras: [{ texto: "hola", inicio: 0.5, fin: 1 }] }));
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, url, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, origen, `brutos/${id}/video.mp4`, url, `brutos/${id}/transcripcion.json`, creado, creado,
  );
  return id;
}

function clipDe(bruto_id: string, creado: string): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  fs.copyFileSync(video, path.join(datos, "clips", `${id}.mp4`));
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 3, ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, bruto_id, `clips/${id}.mp4`, creado, creado);
  return id;
}

async function clonar(video_competencia_id: string | undefined, url: string, nombre = "Edición de @rival", estilo_id = nuevoId()) {
  const entrada: EntradaEnlace = { estilo_id, url, nombre, carpeta_menu: "Viral", ...(video_competencia_id ? { video_competencia_id } : {}) };
  const t = colaDeLaApp(db).encolar({ marca_id: ids.marca_id, persona_id: ids.persona_id, tipo: "estilo_enlace", entrada });
  await colaDeLaApp(db).esperarVacia();
  const dir = path.join(datos, "estilos", estilo_id);
  return { estilo_id, dir, trabajo: leerTrabajo(db, ids.marca_id, t.id)! };
}

const fila = (id: string) => db.prepare("SELECT nombre, estado, video_competencia_id, carpeta_menu FROM estilo WHERE id = ?").get(id) as Record<string, string | null> | undefined;
const contadas = (servicio: string) => (db.prepare("SELECT COALESCE(SUM(creditos), 0) n FROM credito_gasto WHERE servicio = ?").get(servicio) as { n: number }).n;
/** Vídeos o audios que quedan en datos/trabajos/<id> (el reel ajeno no debe quedarse en ningún sitio). */
const mediosDelTrabajo = (id: string) => {
  const c = path.join(datos, "trabajos", id);
  return fs.existsSync(c) ? (fs.readdirSync(c, { recursive: true }) as string[]).filter((f) => /\.(mp4|wav|webm|mov|m4a)$/i.test(f)) : [];
};
const validaciones = () => db.prepare("SELECT entrada_json FROM trabajo WHERE tipo = 'reelkit'").all().map((r) => JSON.parse((r as { entrada_json: string }).entrada_json));

describe("nombreLibre", () => {
  it("el nombre tal cual si está libre; si no, « 2», « 3»… sin distinguir mayúsculas ni contar los borrados", () => {
    const poner = (nombre: string, borrado: string | null = null) =>
      db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, 'x', 'reelkit', 'borrador', ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, nombre, T, T, borrado);
    expect(nombreLibre(db, ids.marca_id, "Edición de @rival")).toBe("Edición de @rival");
    poner("edición de @RIVAL");
    expect(nombreLibre(db, ids.marca_id, "Edición de @rival")).toBe("Edición de @rival 2");
    poner("Edición de @rival 2");
    poner("Edición de @rival 3", T);
    expect(nombreLibre(db, ids.marca_id, "Edición de @rival")).toBe("Edición de @rival 3");
  });
});

describe("analizarReel desde Competencia (video_competencia_id)", () => {
  it("flujo completo: spec neutro, fila con el reel, guarda reel.mp4 para comparar (sin audio.wav), Claude contado y validación con la marca", async () => {
    guardarBranding(ids.marca_id, { ...DE_LA_MARCA, letra: "Poppins" });
    fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
    fs.writeFileSync(path.join(datos, "marca/logo.limpio.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
    fijarLogo(db, ids.marca_id, "marca/logo.limpio.png");
    const viejo = bruto("archivo", "2026-11-01T00:00:00Z");
    bruto("grabacion", "2026-11-20T00:00:00Z");
    fs.rmSync(path.join(datos, "brutos", viejo, "video.mp4")); // si eligiera el viejo, no habría muestra
    const vc = reelDeCompetencia("instagram", URL_IG);
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });

    const { estilo_id, dir, trabajo } = await clonar(vc, URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fila(estilo_id)).toMatchObject({ nombre: "Edición de @rival", video_competencia_id: vc, carpeta_menu: "Viral" });
    expect(JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8")).brand).toEqual(DEL_REEL); // sin la marca dentro
    expect(fs.existsSync(path.join(dir, "referencia", "reel.mp4"))).toBe(true); // decisión del dueño 20-dic: lado a lado
    expect(fs.existsSync(path.join(dir, "referencia", "audio.wav"))).toBe(false);
    expect(mediosDelTrabajo(trabajo.id)).toEqual([]);
    expect(fs.readdirSync(path.join(dir, "referencia", "fotogramas")).length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(dir, "analisis.json"))).toBe(true);
    expect(contadas("claude_competencia")).toBe(1);
    expect(contadas("scrapecreators")).toBe(1);

    // Muestra automática: el bruto propio más reciente, y su validación con branding y logo.
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(true);
    const [v] = validaciones();
    expect(v.dominio).toEqual({ validar_estilo_id: estilo_id });
    expect(v.entradas.logo).toBe(path.join(datos, "marca/logo.limpio.png"));
    // Front fácil R4: el estilo copiado nace «Idéntico al reel»: la prueba lleva los colores del reel, no los de la marca.
    expect(JSON.parse(fs.readFileSync(v.entradas.spec, "utf8")).brand).toEqual(DEL_REEL);
    // La validación (reelkit falso) acaba: estilo validado y su render de prueba en la carpeta (regla 49).
    expect(fila(estilo_id)?.estado).toBe("validado");
    expect(fs.existsSync(path.join(dir, "prueba.mp4"))).toBe(true);
  });

  it("un clip cortado de un bruto propio vale como muestra", async () => {
    clipDe(bruto("archivo", "2026-11-01T00:00:00Z"), "2026-11-25T00:00:00Z");
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { dir, trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(true);
    expect(validaciones()).toHaveLength(1);
  });

  it("un clip ya editado (salida de una edición) no se elige aunque sea el más reciente: se usa el recortado", async () => {
    const recortado = clipDe(bruto("archivo", "2026-11-01T00:00:00Z"), "2026-11-20T00:00:00Z");
    const editado = clipDe(bruto("archivo", "2026-11-02T00:00:00Z"), "2026-11-28T00:00:00Z");
    fs.rmSync(path.join(datos, "clips", `${editado}.mp4`)); // si eligiera el editado, no habría muestra
    db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, clip_id, numero, carpeta, origen, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 1, 'ediciones/x', 'estilo', 'hecha', ?, ?)").run(
      nuevoId(), ids.marca_id, ids.persona_id, recortado, editado, T, T,
    );
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { dir, trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(true);
  });

  it("si la muestra automática falla, la ficha dice por qué; al poner otra muestra, el aviso se va", async () => {
    const viejo = bruto("archivo", "2026-11-01T00:00:00Z");
    const roto = bruto("grabacion", "2026-11-20T00:00:00Z");
    fs.rmSync(path.join(datos, "brutos", roto, "video.mp4")); // el más reciente no tiene archivo: falla con archivo_falta
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id, dir, trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(false);
    expect(origenDeEstilo(dir)?.muestra_fallo).toEqual({ mensaje: "No encuentro el archivo de ese vídeo.", mensaje_en: "I can't find that video's file." });
    await ponerMuestra(db, ids.marca_id, estilo_id, { bruto_id: viejo });
    expect(origenDeEstilo(dir)?.muestra_fallo).toBeUndefined();
  });

  it("brutos url o youtube y clips de un reel ajeno nunca se eligen: queda en borrador", async () => {
    bruto("url", "2026-11-28T00:00:00Z", "https://www.instagram.com/reel/OTRO/");
    bruto("youtube", "2026-11-29T00:00:00Z", "https://www.youtube.com/watch?v=x");
    clipDe(bruto("url", "2026-11-10T00:00:00Z", URL_IG), "2026-11-30T00:00:00Z");
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id, dir, trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fila(estilo_id)?.estado).toBe("borrador");
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(false);
    expect(validaciones()).toHaveLength(0);
  });

  it("cada llamada a Claude cuenta como claude_competencia (con el reintento, 2)", async () => {
    claude({ spec: { nada: 1 }, analisis: ANALISIS }, { spec: SPEC_BUENO, analisis: ANALISIS });
    const { trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(llamadas).toBe(2);
    expect(contadas("claude_competencia")).toBe(2);
  });

  it("B4: si Claude no tiene red la llamada no llegó al modelo y no cuenta", async () => {
    fijarEjecutorIA(async (_p, args) =>
      args.includes("--version") ? { codigo: 0, salida: "2.1.337" } : args[0] === "auth" ? { codigo: 0, salida: JSON.stringify({ loggedIn: true }) } : { codigo: 1, salida: "API Error: Connection error. getaddrinfo ENOTFOUND api.anthropic.com" },
    );
    const { trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado).toBe("fallido");
    expect(contadas("claude_competencia")).toBe(0);
  });

  it("si falla después del análisis, reel.mp4 y audio.wav se borran igual", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const estilo_id = nuevoId();
    // Una fila con el mismo id hace fallar el INSERT final (la carpeta se queda porque la fila existe).
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, 'Otro', ?, 'reelkit', 'borrador', ?, ?)").run(estilo_id, ids.marca_id, ids.persona_id, `estilos/${estilo_id}`, T, T);
    const { dir, trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG, "Edición de @rival", estilo_id);
    expect(trabajo.estado).toBe("fallido");
    expect(mediosDelTrabajo(trabajo.id)).toEqual([]);
    expect(fs.existsSync(path.join(dir, "analisis.json"))).toBe(true);
    expect(fs.existsSync(path.join(dir, "referencia", "reel.mp4"))).toBe(false);
    expect(fs.existsSync(path.join(dir, "referencia", "audio.wav"))).toBe(false);
  });

  it("TikTok pide /v2/tiktok/video, no el post de Instagram", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id, trabajo } = await clonar(reelDeCompetencia("tiktok", URL_TT), URL_TT);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    const refs = db.prepare("SELECT referencia FROM credito_gasto WHERE servicio = 'scrapecreators'").all() as { referencia: string }[];
    expect(refs).toHaveLength(1);
    expect(refs[0].referencia).toContain("tiktok/video");
    expect(fila(estilo_id)?.video_competencia_id).toBeTruthy();
  });

  it("nombre ocupado al final: el siguiente libre, sin perder el crédito", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, 'Edición de @rival', 'x', 'reelkit', 'borrador', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, T, T);
    const { estilo_id, trabajo } = await clonar(reelDeCompetencia("instagram", URL_IG), URL_IG);
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fila(estilo_id)?.nombre).toBe("Edición de @rival 2");
    expect((trabajo.resultado as { datos: { nombre: string } }).datos.nombre).toBe("Edición de @rival 2");
    expect(contadas("scrapecreators")).toBe(1);
  });

  it("un reel de otra marca o borrado: error sin gastar", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const vc = reelDeCompetencia("instagram", URL_IG);
    db.prepare("UPDATE video_competencia SET eliminado_en = ? WHERE id = ?").run(T, vc);
    const { estilo_id, trabajo } = await clonar(vc, URL_IG);
    expect(trabajo.estado).toBe("fallido");
    expect(fila(estilo_id)).toBeUndefined();
    expect(contadas("scrapecreators")).toBe(0);
  });
});

describe("«Estilo desde un enlace» de siempre (sin video_competencia_id)", () => {
  it("no cuenta llamadas, deja reel.mp4, el servidor pone la muestra y encola la prueba, y el nombre ocupado sigue siendo error", async () => {
    bruto("archivo");
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id, dir, trabajo } = await clonar(undefined, URL_IG, "Copiado");
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(fila(estilo_id)).toMatchObject({ nombre: "Copiado", video_competencia_id: null });
    expect(fs.existsSync(path.join(dir, "referencia", "reel.mp4"))).toBe(true);
    expect(contadas("claude_competencia")).toBe(0);
    // Navegador 21-dic: la prueba no depende de que la pestaña siga abierta; la pantalla sigue este trabajo.
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(true);
    const [v] = db.prepare("SELECT id, entrada_json FROM trabajo WHERE tipo = 'reelkit'").all() as { id: string; entrada_json: string }[];
    expect(JSON.parse(v.entrada_json).dominio).toEqual({ validar_estilo_id: estilo_id });
    expect((trabajo.resultado as { datos: { validacion_trabajo_id?: string } }).datos.validacion_trabajo_id).toBe(v.id);

    const otro = await clonar(undefined, URL_IG, "copiado");
    expect(otro.trabajo.estado).toBe("fallido");
    expect(fila(otro.estilo_id)).toBeUndefined();
  });
});
