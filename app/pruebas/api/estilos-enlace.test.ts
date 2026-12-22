// Estilo desde un enlace (diseño 2026-12-13): vista previa con el gasto, confirmación con token y el trabajo
// `estilo_enlace` (ScrapeCreators → descargar → fotogramas → transcribir → Claude → validar). ScrapeCreators va con su
// grabada (MCLIPS_SIMULAR=1), los motores descargar y transcribir son falsos y Claude es un ejecutor falso.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as previa from "@/app/api/estilos/enlace/vista-previa/route";
import * as enlace from "@/app/api/estilos/enlace/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { leerTrabajo, colaDeLaApp } from "@/lib/trabajos";
import { elegirTiempos, urlReelInstagram } from "@/lib/estilo-enlace";
import { olvidarTokens } from "@/lib/confirmacion";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 60_000 });

const RAIZ_REAL = path.resolve(__dirname, "../../..");
const SERIE = JSON.parse(fs.readFileSync(path.join(RAIZ_REAL, "motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const URL_REEL = "https://www.instagram.com/reel/DLDXI0fylTC/";
const TRANSCRIPCION = { idioma: "es", palabras: [{ texto: "Hola", inicio: 0.2, fin: 0.6 }, { texto: "mundo.", inicio: 0.7, fin: 1.1 }] };
const MEDIDO = {
  duracion_s: 4,
  cortes: [{ t: 2, tipo: "duro", dur_s: 0.067, flash: false }],
  zooms: [],
  flashes: [],
  ritmo: { plano_medio_s: 2, cortes_al_ritmo: false, tipos_corte: { duro: 1 } },
  audio: {
    referencia_db: -20,
    golpes: [{ t: 2.05, tipo: "whoosh", forma: "ascendente", dur_s: 0.4, nivel_db: -22, en: "corte" }],
    sfx_eventos: [{ tipo: "whoosh", en: "corte", frecuencia: 1, ganancia_db: -2 }],
    musica: null,
  },
  rafagas: [{ archivo: "tira_00_2.00s_corte.jpg", t: 2, motivo: "corte", tiempos: [1.833, 1.917, 2, 2.083, 2.167] }],
};

let db: Database.Database;
let datos: string;
let cookie: string;
let raiz: string;
let llamadas: string[][];

function motorFalso(nombre: string, cuerpo: string) {
  fs.mkdirSync(path.join(raiz, "motores", nombre), { recursive: true });
  fs.writeFileSync(
    path.join(raiz, "motores", nombre, "ejecutar.py"),
    `import json, shutil, sys\nsys.path.insert(0, ${JSON.stringify(path.join(RAIZ_REAL, "motores"))})\nfrom comun import motor\ndef trabajo(ctx):\n${cuerpo}\nsys.exit(motor.ejecutar(${JSON.stringify(nombre)}, trabajo))\n`,
  );
}

beforeAll(() => {
  raiz = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-enlace-"));
  const reel = path.join(raiz, "reel.mp4");
  // 4 s: 2 s de un color y 2 s de otro (un cambio de plano a los 2 s) con sonido.
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=red:size=360x640:rate=15:d=2", "-f", "lavfi", "-i", "color=c=blue:size=360x640:rate=15:d=2", "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
    "-filter_complex", "[0:v][1:v]concat=n=2:v=1[v]", "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", reel]);
  motorFalso("descargar", `    d = ctx.salida / "video.mp4"\n    shutil.copyfile(${JSON.stringify(reel)}, d)\n    ctx.anadir_archivo(d, "video")\n    ctx.datos.update({"url": ctx.opciones["url"]})`);
  motorFalso("transcribir", `    ctx.ruta_entrada("video")\n    d = ctx.salida / "transcripcion.json"\n    d.write_text(${JSON.stringify(JSON.stringify(TRANSCRIPCION))})\n    ctx.anadir_archivo(d, "json")`);
  // analisis_reel falso: lo medido de un corte duro a los 2 s con un whoosh, y una tira de ráfaga. Con MEDIR_FALLA, falla.
  motorFalso(
    "analisis_reel",
    `    import os
    from PIL import Image
    ctx.ruta_entrada("video")
    if os.environ.get("MEDIR_FALLA"):
        raise motor.ErrorMotor("video_ilegible", "No se pudo medir.")
    (ctx.salida / "rafagas").mkdir()
    t = ctx.salida / "rafagas" / "tira_00_2.00s_corte.jpg"
    Image.new("RGB", (40, 20)).save(t)
    ctx.anadir_archivo(t, "imagen")
    ctx.datos.update(json.loads(${JSON.stringify(JSON.stringify(MEDIDO))}))
    j = ctx.salida / "analisis_reel.json"
    j.write_text(json.dumps(ctx.datos))
    ctx.anadir_archivo(j, "json")`,
  );
  fs.symlinkSync(path.join(RAIZ_REAL, "motores", "reelkit"), path.join(raiz, "motores", "reelkit"));
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  process.env.MCLIPS_RAIZ = raiz;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  llamadas = [];
});
afterEach(() => {
  delete process.env.MCLIPS_RAIZ;
  delete process.env.MEDIR_FALLA;
  fijarEjecutorIA(null);
});

const marca = () => (db.prepare("SELECT id FROM marca LIMIT 1").get() as { id: string }).id;
const gastos = () => (db.prepare("SELECT COUNT(*) n FROM credito_gasto").get() as { n: number }).n;
const trabajos = () => (db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n;

const SPEC_BUENO = { ...SERIE, brand: { accent: "#FFD400", good: "#16A34A", bad: "#E5322D", ink: "#111111" }, captions: { ...SERIE.captions, max_words: 2 } };
const ANALISIS = {
  copiado: [{ que: "Subtítulos de 2 palabras", tiempo_s: 0.2 }],
  aproximado: [{ que: "Zoom en palabras clave", como: "zooms automáticos", tiempo_s: 1.0 }],
  no_copiado: [{ que: "Letra amarilla", por_que: "reelkit no cambia la letra", tiempo_s: null }],
};

/** Claude falso: contesta en orden las respuestas dadas y guarda los argumentos de cada llamada. */
function claude(...respuestas: unknown[]) {
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    llamadas.push(args);
    const r = JSON.stringify(respuestas[Math.min(llamadas.length - 1, respuestas.length - 1)]);
    return { codigo: 0, salida: r, stdout: r };
  };
  fijarEjecutorIA(ejecutor);
}

const pedirPrevia = (cuerpo: unknown) => previa.POST(peticion("POST", "/api/estilos/enlace/vista-previa", { cookie, cuerpo }));
const confirmar = (cuerpo: unknown) => enlace.POST(peticion("POST", "/api/estilos/enlace", { cookie, cuerpo }));

async function crear(nombre = "Copiado") {
  const p = await pedirPrevia({ url: URL_REEL, nombre });
  expect(p.status, await p.clone().text()).toBe(200);
  const { token_confirmacion } = await p.json();
  const r = await confirmar({ confirmar: true, token_confirmacion });
  expect(r.status, await r.clone().text()).toBe(202);
  const cuerpo = (await r.json()) as { trabajo_id: string; estilo_id: string };
  await colaDeLaApp(db).esperarVacia();
  return { ...cuerpo, trabajo: leerTrabajo(db, marca(), cuerpo.trabajo_id)! };
}

describe("urlReelInstagram", () => {
  it("admite /reel/, /p/ y /tv/ de instagram.com", () => {
    expect(urlReelInstagram(URL_REEL)).toBe(URL_REEL);
    expect(urlReelInstagram("https://instagram.com/p/ABC_d-1/?igsh=x")).toBeTruthy();
    expect(urlReelInstagram("https://www.instagram.com/tv/XYZ/")).toBeTruthy();
  });
  it("rechaza otros sitios, perfiles y dominios que imitan", () => {
    for (const u of ["https://youtube.com/shorts/x", "https://www.instagram.com/maestria/", "https://instagram.com.malo.com/reel/x/", "ftp://instagram.com/reel/x", "instagram.com/reel/x", " -https://instagram.com/reel/x", 5]) {
      expect(urlReelInstagram(u), String(u)).toBeNull();
    }
  });
});

describe("elegirTiempos", () => {
  it("cambios de plano y uno cada 0,5 s, sin repetir, ordenados", () => {
    expect(elegirTiempos(2, [1.2])).toEqual([0, 0.5, 1, 1.2, 1.5]);
  });
  it("como mucho 60, primero los cambios de plano", () => {
    const cambios = [3.3, 17.7, 41.1];
    const t = elegirTiempos(90, cambios);
    expect(t.length).toBe(60);
    for (const c of cambios) expect(t).toContain(c);
    expect([...t].sort((a, b) => a - b)).toEqual(t);
  });
});

describe("POST /api/estilos/enlace/vista-previa", () => {
  it("dice el gasto (1 crédito) y da un token; no gasta ni encola nada", async () => {
    const r = await pedirPrevia({ url: URL_REEL, nombre: "Copiado" });
    expect(r.status).toBe(200);
    const v = await r.json();
    expect(v.coste_creditos).toBe(1);
    expect(v.token_confirmacion).toMatch(/^conf_/);
    expect(v.que_pasara).toMatch(/1 crédito/);
    expect(v.que_pasara_en).toBeTruthy();
    expect(gastos()).toBe(0);
    expect(trabajos()).toBe(0);
  });

  it("400 con un enlace que no es un Reel de Instagram (campo url)", async () => {
    const r = await pedirPrevia({ url: "https://www.youtube.com/watch?v=x", nombre: "Copiado" });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "url" });
  });

  it("400 sin nombre y 409 con un nombre ya usado", async () => {
    expect((await pedirPrevia({ url: URL_REEL, nombre: "  " })).status).toBe(400);
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES ('E', ?, (SELECT id FROM persona LIMIT 1), 'Copiado', 'estilos/E', 'reelkit', 'borrador', 't', 't')").run(marca());
    expect((await pedirPrevia({ url: URL_REEL, nombre: "copiado" })).status).toBe(409);
  });

  it("con el tope alcanzado, pide confirmación extra", async () => {
    db.prepare("UPDATE marca SET tope_creditos_mes = 1").run();
    const v = await (await pedirPrevia({ url: URL_REEL, nombre: "Copiado" })).json();
    expect(v.requiere_confirmacion_extra).toBe(true);
    const r = await confirmar({ confirmar: true, token_confirmacion: v.token_confirmacion });
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("tope_alcanzado");
    expect(trabajos()).toBe(0);
  });
});

describe("POST /api/estilos/enlace", () => {
  it("sin confirmar o sin token, 400 sin_confirmacion; un token falso, 400 token_invalido", async () => {
    expect((await (await confirmar({})).json()).error.codigo).toBe("sin_confirmacion");
    expect((await (await confirmar({ confirmar: true, token_confirmacion: "conf_x" })).json()).error.codigo).toBe("token_invalido");
    expect(trabajos()).toBe(0);
  });

  it("crea el estilo en borrador con spec válido, analisis.json, fotogramas y 1 crédito anotado", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id, trabajo } = await crear();
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect((trabajo.resultado as { datos: { estilo_id: string } }).datos.estilo_id).toBe(estilo_id);
    expect(trabajo.dominio).toEqual({ estilo_id });

    const fila = db.prepare("SELECT nombre, estado, carpeta, cancion_original, pista_id FROM estilo WHERE id = ?").get(estilo_id) as { nombre: string; estado: string; carpeta: string };
    // La canción sale de la respuesta ya pagada de ScrapeCreators (grabada), sin otra llamada; la pista la elige el cliente.
    expect(fila).toEqual({ nombre: "Copiado", estado: "borrador", carpeta: `estilos/${estilo_id}`, cancion_original: "Canción de ejemplo — Artista de ejemplo", pista_id: null });
    const dir = path.join(datos, fila.carpeta);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
    expect(spec.brand.accent).toBe("#FFD400");
    expect(spec.footage).toBe("assets/talk_tight.mp4");
    const analisis = JSON.parse(fs.readFileSync(path.join(dir, "analisis.json"), "utf8"));
    expect(analisis).toMatchObject({ version: 1, url: URL_REEL, no_copiado: ANALISIS.no_copiado });
    expect(analisis.copiado).toEqual(expect.arrayContaining(ANALISIS.copiado));
    expect(analisis.aproximado).toEqual(expect.arrayContaining(ANALISIS.aproximado));
    expect(analisis.duracion_s).toBeGreaterThan(3);
    expect(fs.existsSync(path.join(dir, "referencia", "reel.mp4"))).toBe(true);
    const fotos = fs.readdirSync(path.join(dir, "referencia", "fotogramas"));
    expect(fotos.length).toBeGreaterThanOrEqual(8);
    expect(fotos.length).toBeLessThanOrEqual(60);
    // Sin vídeos tuyos transcritos no hay muestra ni prueba (la persona la elige después).
    expect(fs.existsSync(path.join(dir, "muestra.mp4"))).toBe(false);
    expect((trabajo.resultado as { datos: { validacion_trabajo_id?: string } }).datos.validacion_trabajo_id).toBeUndefined();
    expect(db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'reelkit'").get()).toEqual({ n: 0 });
    expect(gastos()).toBe(1);

    // Claude: Read solo en la carpeta de referencia, con la documentación de reelkit y los fotogramas.
    expect(llamadas).toHaveLength(1);
    const a = llamadas[0];
    expect(a[a.indexOf("--tools") + 1]).toBe("Read");
    expect(a[a.indexOf("--add-dir") + 1]).toBe(path.join(dir, "referencia"));
    const prompt = a[a.indexOf("-p") + 1];
    expect(prompt).toContain("spec.json reference");
    expect(prompt).toContain("Style bible");
    expect(prompt).toContain(fotos.sort()[0]);
    expect(prompt).toContain("Hola mundo.");

    // Fase 7 (réplica fiel): lo medido por analisis_reel va al prompt, a referencia/ y al spec (manda lo medido).
    expect(prompt).toContain("Cortes (segundo y tipo): 2.00 duro");
    expect(prompt).toContain("tira_00_2.00s_corte.jpg — corte en 2.00 s");
    expect(fs.existsSync(path.join(dir, "referencia", "rafagas", "tira_00_2.00s_corte.jpg"))).toBe(true);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "referencia", "analisis_reel.json"), "utf8")).cortes).toEqual(MEDIDO.cortes);
    expect(spec.ritmo).toEqual(MEDIDO.ritmo);
    expect(spec.audio).toMatchObject({ sfx: "propios", sfx_eventos: MEDIDO.audio.sfx_eventos, whoosh: true, pop: false });
    expect(spec.audio.musica).toBeUndefined();
    expect(analisis.copiado.map((p: { que: string }) => p.que)).toContain("Ritmo medido: un plano cada 2 s (1 duro)");
    expect(analisis.aproximado.map((p: { que: string }) => p.que)).toContain("Música: sin pulso claro que medir");
  });

  it("si el motor analisis_reel falla, el estilo sale igual (como antes) y aproximado dice que el ritmo no se midió", async () => {
    process.env.MEDIR_FALLA = "1";
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id, trabajo } = await crear();
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    const dir = path.join(datos, "estilos", estilo_id);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
    expect(spec.ritmo).toBeUndefined();
    const prompt = llamadas[0][llamadas[0].indexOf("-p") + 1];
    expect(prompt).toContain("posibles whooshes");
    expect(prompt).not.toContain("Ráfagas");
    const analisis = JSON.parse(fs.readFileSync(path.join(dir, "analisis.json"), "utf8"));
    expect(analisis.aproximado.at(-1).que).toMatch(/^Ritmo, sonidos y música sin medir \(No se pudo medir\.\)/);
  });

  it("si el spec no vale, un reintento con el error; con el segundo bueno, se crea", async () => {
    claude({ spec: { ...SPEC_BUENO, music: { src: "x.mp3" } }, analisis: ANALISIS }, { spec: SPEC_BUENO, analisis: ANALISIS });
    const { trabajo } = await crear();
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(llamadas).toHaveLength(2);
    expect(llamadas[1][llamadas[1].indexOf("-p") + 1]).toMatch(/music/);
  });

  it("si vuelve a fallar, el trabajo queda fallido con un motivo claro y no queda estilo ni carpeta", async () => {
    claude({ spec: { ...SPEC_BUENO, scenes: [{ id: "a" }] }, analisis: ANALISIS });
    const { estilo_id, trabajo } = await crear();
    expect(trabajo.estado).toBe("fallido");
    expect(trabajo.resultado).toMatchObject({ codigo: "estilo_no_copiado" });
    expect((trabajo.resultado as { error: string }).error).toMatch(/scenes/);
    expect(llamadas).toHaveLength(2);
    expect(db.prepare("SELECT 1 FROM estilo WHERE id = ?").get(estilo_id)).toBeUndefined();
    expect(fs.existsSync(path.join(datos, "estilos", estilo_id))).toBe(false);
    expect(gastos()).toBe(1); // el crédito ya se gastó
  });

  it("si tras el reintento solo fallan claves de réplica, se quitan esas y el estilo se crea con la nota en aproximado", async () => {
    const replica = { look: { font: "Montserrat", caption: { size: 70, hl: "accent", lines: 2 } }, transitions: { kinds: ["flash", "estrellas"] } };
    claude({ spec: { ...SPEC_BUENO, ...replica }, analisis: ANALISIS });
    const { estilo_id, trabajo } = await crear();
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    expect(llamadas).toHaveLength(2);
    const spec = JSON.parse(fs.readFileSync(path.join(datos, "estilos", estilo_id, "spec.json"), "utf8"));
    expect(spec.look).toEqual({ font: "Montserrat", caption: { size: 70, lines: 2 } });
    expect(spec.transitions).toEqual({ kinds: ["flash"] });
    const analisis = JSON.parse(fs.readFileSync(path.join(datos, "estilos", estilo_id, "analisis.json"), "utf8"));
    expect(JSON.stringify(analisis.aproximado)).toMatch(/look\.caption\.hl/);
    expect(JSON.stringify(analisis.aproximado)).toMatch(/transitions\.kinds/);
  });

  it("un análisis sin las tres listas tampoco vale", async () => {
    claude({ spec: SPEC_BUENO, analisis: { copiado: [] } });
    const { trabajo } = await crear();
    expect(trabajo.estado).toBe("fallido");
    expect((trabajo.resultado as { error: string }).error).toMatch(/no_copiado/);
  });

  it("en simulación (sin Claude de verdad) también sale un estilo válido", async () => {
    const { estilo_id, trabajo } = await crear("Simulado");
    expect(trabajo.estado, JSON.stringify(trabajo.resultado)).toBe("hecho");
    const analisis = JSON.parse(fs.readFileSync(path.join(datos, "estilos", estilo_id, "analisis.json"), "utf8"));
    expect(analisis.no_copiado.length).toBeGreaterThan(0);
  });

  it("si entre la vista previa y el final otro estilo coge el nombre, falla sin dejar nada", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const p = await (await pedirPrevia({ url: URL_REEL, nombre: "Copiado" })).json();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES ('E', ?, (SELECT id FROM persona LIMIT 1), 'Copiado', 'estilos/E', 'reelkit', 'borrador', 't', 't')").run(marca());
    const r = await confirmar({ confirmar: true, token_confirmacion: p.token_confirmacion });
    expect(r.status).toBe(409);
    expect(trabajos()).toBe(0);
    expect(gastos()).toBe(0);
  });
});

describe("T1 · carpeta del estilo copiado (V2-FR-060)", () => {
  it("la carpeta elegida en la vista previa viaja con el token y el estilo nace en ella", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const p = await pedirPrevia({ url: URL_REEL, nombre: "En carpeta", carpeta: " Talking head / Entrevistas " });
    expect(p.status, await p.clone().text()).toBe(200);
    const r = await confirmar({ confirmar: true, token_confirmacion: (await p.json()).token_confirmacion });
    expect(r.status, await r.clone().text()).toBe(202);
    const { estilo_id, trabajo_id } = (await r.json()) as { estilo_id: string; trabajo_id: string };
    await colaDeLaApp(db).esperarVacia();
    expect(leerTrabajo(db, marca(), trabajo_id)!.estado).toBe("hecho");
    expect((db.prepare("SELECT carpeta_menu FROM estilo WHERE id = ?").get(estilo_id) as { carpeta_menu: string }).carpeta_menu).toBe("Talking head/Entrevistas");
  });

  it("sin carpeta, Viral; una carpeta que no vale da 400 (campo carpeta) sin token ni gasto", async () => {
    claude({ spec: SPEC_BUENO, analisis: ANALISIS });
    const { estilo_id } = await crear("Sin carpeta");
    expect((db.prepare("SELECT carpeta_menu FROM estilo WHERE id = ?").get(estilo_id) as { carpeta_menu: string }).carpeta_menu).toBe("Viral");
    const mal = await pedirPrevia({ url: URL_REEL, nombre: "Otro", carpeta: "../fuera" });
    expect(mal.status).toBe(400);
    expect((await mal.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "carpeta" });
  });
});
