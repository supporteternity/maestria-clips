// Versiones v2 · F2 (diseño 2026-12-13 §2, §6 y §9): POST /api/clips/:id/editar crea la fila `edicion` (origen 'estilo') y
// la devuelve como edicion_id; pipeline.ts la cierra (hecha con su clip, o fallida) y rellena version.estilo_id.
// Kit de reelkit falso, como en editar.test.ts; los motores Python y ffmpeg son los de verdad, sobre un vídeo sintético.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { videoDePrueba } from "../video-prueba";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as editar from "@/app/api/clips/[id]/editar/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { gancho } from "@/lib/pipeline";
import { crearEdicion } from "@/lib/ediciones";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 90_000 }); // cola real con el kit falso: con el Mac cargado pasaba de 30 s

const KIT_FALSO = `
import os, shutil, sys
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 3.0]]
if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "init":
        os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
        open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
    elif a[0] == "render":
        import json
        if json.load(open("spec.json")).get("romper"):
            sys.exit("check con errores: corrígelos antes de renderizar")
        os.makedirs("renders", exist_ok=True)
        shutil.copy("assets/talk_tight.mp4", "renders/" + a[1] + ".mp4")
        print("OK renders/" + a[1] + ".mp4")
`;

let db: Database.Database;
let datos: string;
let cookie: string;
let muestra: string;
let kit: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-edicion-"));
  muestra = videoDePrueba(["-f", "lavfi", "-i", "mandelbrot=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  kit = path.join(c, "kit");
  fs.mkdirSync(kit);
  fs.writeFileSync(path.join(kit, "reelkit.py"), KIT_FALSO);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_REELKIT = kit;
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => delete process.env.MCLIPS_REELKIT);

function ponerArchivo(relativa: string, origen: string): string {
  const destino = path.join(datos, relativa);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(origen, destino);
  return relativa;
}

/** Bruto transcrito y un clip de 10 a 16 s con su vídeo. */
function clipConBruto(): string {
  const bruto = nuevoId(), clip = nuevoId();
  const tr = `brutos/${bruto}/transcripcion.json`;
  fs.mkdirSync(path.join(datos, `brutos/${bruto}`), { recursive: true });
  fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: [{ texto: "hola", inicio: 10.5, fin: 11.0 }] }));
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, `brutos/${bruto}/original.mp4`, tr, T, T);
  const ruta = ponerArchivo(`clips/${clip}.mp4`, muestra);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, ruta, T, T);
  return clip;
}

function estilo(nombre = "Maestría"): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  fs.mkdirSync(path.join(datos, rel), { recursive: true });
  fs.writeFileSync(path.join(datos, rel, "spec.json"), JSON.stringify({ scenes: [] }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?)").run(id, ids.marca_id, ids.persona_id, nombre, rel, T, T);
  return id;
}

const pedirEditar = (clip: string, cuerpo: unknown) => editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo }), params({ id: clip }));
const edicion = (id: string) => db.prepare("SELECT * FROM edicion WHERE id = ?").get(id) as Record<string, unknown> | undefined;
const resultadoDe = (trabajo_id: string) => JSON.parse((db.prepare("SELECT resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { resultado_json: string }).resultado_json);

describe("POST /api/clips/:id/editar crea la edición", () => {
  it("202 con trabajo_id y edicion_id; la edición queda en cola, número 1, origen estilo, sin padre y con su carpeta", async () => {
    const clip = clipConBruto(), e = estilo();
    const r = await pedirEditar(clip, { estilo_id: e });
    expect(r.status).toBe(202);
    const { trabajo_id, edicion_id } = await r.json();
    expect(typeof edicion_id).toBe("string");
    expect(edicion(edicion_id)).toMatchObject({
      marca_id: ids.marca_id, persona_id: ids.persona_id, clip_origen_id: clip, padre_id: null, numero: 1, estilo_id: e,
      carpeta: `ediciones/${edicion_id}`, origen: "estilo", trabajo_id, clip_id: null, estado: "en_cola",
    });
    // La carpeta de la edición es la que recibe el motor (spec.json y transcripcion.json).
    expect(fs.existsSync(path.join(datos, "ediciones", edicion_id, "spec.json"))).toBe(true);
    expect(fs.existsSync(path.join(datos, "ediciones", edicion_id, "transcripcion.json"))).toBe(true);
    await colaDeLaApp(db).esperarVacia();
  });

  it("al terminar el render, la edición queda hecha con el clip editado que salió", async () => {
    const clip = clipConBruto();
    const { trabajo_id, edicion_id } = await (await pedirEditar(clip, { estilo_id: estilo() })).json();
    await colaDeLaApp(db).esperarVacia();
    const clipNuevo = resultadoDe(trabajo_id).datos.clip_id;
    expect(clipNuevo).toBeTruthy();
    expect(edicion(edicion_id)).toMatchObject({ estado: "hecha", clip_id: clipNuevo });
  });

  it("si el render falla, la edición queda fallida y sin clip", async () => {
    const clip = clipConBruto();
    const { edicion_id } = await (await pedirEditar(clip, { estilo_id: estilo(), spec: { romper: true } })).json();
    await colaDeLaApp(db).esperarVacia();
    expect(edicion(edicion_id)).toMatchObject({ estado: "fallida", clip_id: null });
  });

  it("editar otra vez el clip original da la edición 2; editar el clip ya editado cuenta en el clip original", async () => {
    const clip = clipConBruto(), e = estilo();
    const r1 = await (await pedirEditar(clip, { estilo_id: e })).json();
    await colaDeLaApp(db).esperarVacia();
    const editado = resultadoDe(r1.trabajo_id).datos.clip_id;
    const r2 = await (await pedirEditar(clip, { estilo_id: e })).json();
    await colaDeLaApp(db).esperarVacia();
    const r3 = await (await pedirEditar(editado, { estilo_id: estilo() })).json();
    await colaDeLaApp(db).esperarVacia();
    expect([edicion(r1.edicion_id)!.numero, edicion(r2.edicion_id)!.numero, edicion(r3.edicion_id)!.numero]).toEqual([1, 2, 3]);
    expect(edicion(r3.edicion_id)).toMatchObject({ clip_origen_id: clip, padre_id: null, origen: "estilo", estado: "hecha" });
  });

  it("409 edicion_en_curso no crea otra edición", async () => {
    const clip = clipConBruto(), e = estilo();
    const r1 = await pedirEditar(clip, { estilo_id: e });
    expect(r1.status).toBe(202);
    const r2 = await pedirEditar(clip, { estilo_id: e });
    expect(r2.status).toBe(409);
    expect((await r2.json()).error.codigo).toBe("edicion_en_curso");
    expect((db.prepare("SELECT COUNT(*) AS n FROM edicion").get() as { n: number }).n).toBe(1);
    await colaDeLaApp(db).esperarVacia();
  });

  it("un error de la petición (400, 404, 409) no deja ninguna edición", async () => {
    const clip = clipConBruto();
    expect((await pedirEditar(clip, { spec: {} })).status).toBe(400);
    expect((await pedirEditar("NOEXISTE", { estilo_id: estilo() })).status).toBe(404);
    expect((db.prepare("SELECT COUNT(*) AS n FROM edicion").get() as { n: number }).n).toBe(0);
  });
});

describe("pipeline.ts y la edición", () => {
  /** Edición en cola de un trabajo reelkit metido a mano (sin pasar por la cola). */
  function edicionDeTrabajoAMano(clip: string, estilo_id: string | null = null): { trabajo_id: string; edicion_id: string } {
    const trabajo_id = nuevoId();
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'en_curso', '{}', ?, ?)").run(trabajo_id, ids.marca_id, ids.persona_id, T, T);
    const id = nuevoId();
    crearEdicion(db, { ...ids, id, clip_origen_id: clip, carpeta: `ediciones/${id}`, origen: "estilo", trabajo_id, estilo_id });
    return { trabajo_id, edicion_id: id };
  }
  const ctx = (trabajo_id: string) => ({ marca_id: ids.marca_id, trabajo_id, avisar: () => {} }) as never;
  const resultado = (datosMotor: Record<string, unknown>, archivos: { ruta_absoluta: string; tipo: string }[]) =>
    ({ estado: "ok", datos: datosMotor, archivos: archivos.map((a) => ({ ruta: path.basename(a.ruta_absoluta), ...a })), avisos: [], tiempos_s: {}, carpeta: datos }) as never;

  it("si el motor devuelve calidad (Q1), se guarda en calidad_json", async () => {
    const clip = clipConBruto();
    const { trabajo_id, edicion_id } = edicionDeTrabajoAMano(clip);
    const video = ponerArchivo(`trabajos/${trabajo_id}/salida/reel.mp4`, muestra);
    const r = resultado({ calidad: { semaforo: "amarillo", avisos: ["silencio largo"] } }, [{ ruta_absoluta: path.join(datos, video), tipo: "video" }]);
    await gancho("reelkit")!(db, ctx(trabajo_id), { clip_id: clip, estilo_id: "X" }, r, ids);
    const fila = edicion(edicion_id)!;
    expect(fila.estado).toBe("hecha");
    expect(JSON.parse(fila.calidad_json as string)).toEqual({ semaforo: "amarillo", avisos: ["silencio largo"] });
  });

  it("si lo que devuelve el motor no vale (sin vídeo), la edición queda fallida", async () => {
    const clip = clipConBruto();
    const { trabajo_id, edicion_id } = edicionDeTrabajoAMano(clip);
    await expect(gancho("reelkit")!(db, ctx(trabajo_id), { clip_id: clip }, resultado({}, []), ids)).rejects.toThrow();
    expect(edicion(edicion_id)).toMatchObject({ estado: "fallida", clip_id: null });
  });

  it("las versiones de un clip editado llevan el estilo de su edición; las de un clip sin editar, ninguno", async () => {
    const original = clipConBruto();
    const e = estilo();
    const { trabajo_id, edicion_id } = edicionDeTrabajoAMano(original, e);
    const salida = ponerArchivo(`trabajos/${trabajo_id}/salida/reel.mp4`, muestra);
    const r = resultado({}, [{ ruta_absoluta: path.join(datos, salida), tipo: "video" }]) as unknown as { datos: { clip_id: string } };
    await gancho("reelkit")!(db, ctx(trabajo_id), { clip_id: original, estilo_id: e }, r as never, ids);
    const editado = r.datos.clip_id;
    expect(edicion(edicion_id)!.clip_id).toBe(editado);

    for (const clip of [editado, original]) {
      const tv = nuevoId();
      const v = ponerArchivo(`trabajos/${tv}/salida/base.mp4`, muestra);
      const rv = resultado({ versiones: [{ formato: "base", archivo: v, huella_dhash: ["0f0f"] }] }, []);
      await gancho("versiones")!(db, ctx(tv), { clip_id: clip }, rv, ids);
    }
    const estilos = db.prepare("SELECT clip_id, estilo_id FROM version WHERE eliminado_en IS NULL").all() as { clip_id: string; estilo_id: string | null }[];
    expect(estilos).toEqual(expect.arrayContaining([{ clip_id: editado, estilo_id: e }, { clip_id: original, estilo_id: null }]));
    expect(estilos).toHaveLength(2);
  });
});

describe("mejoras 19-dic: varias ediciones de un clip, una por estilo", () => {
  it("«estilos: [a, b, c]» encola una edición por estilo (en cola, una tras otra) y todas terminan hechas", async () => {
    const clip = clipConBruto();
    const es = [estilo("Uno"), estilo("Dos"), estilo("Tres")];
    const r = await pedirEditar(clip, { estilos: es });
    expect(r.status, await r.clone().text()).toBe(202);
    const { ediciones } = (await r.json()) as { ediciones: { estilo_id: string; edicion_id: string; trabajo_id: string }[] };
    expect(ediciones.map((e) => e.estilo_id)).toEqual(es);
    await colaDeLaApp(db).esperarVacia();
    expect(ediciones.map((e) => edicion(e.edicion_id)!.estado)).toEqual(["hecha", "hecha", "hecha"]);
    expect(ediciones.map((e) => edicion(e.edicion_id)!.estilo_id)).toEqual(es);
  });

  it("un estilo con música (p. ej. guardado desde una edición) lleva el archivo de su pista al motor", async () => {
    const clip = clipConBruto(), e = estilo("Con música");
    ponerArchivo("marca/musica/P1.mp3", muestra);
    db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES ('P1', ?, ?, 'Lo-fi', 'marca/musica/P1.mp3', 6, ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    const carpeta = (db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(e) as { carpeta: string }).carpeta;
    fs.writeFileSync(path.join(datos, carpeta, "spec.json"), JSON.stringify({ scenes: [], music: { pista: "P1", src: "assets/music.m4a", bed: 0.2 } }));
    const { trabajo_id } = await (await pedirEditar(clip, { estilo_id: e })).json();
    const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
    expect(entrada.entradas.musica).toBe(path.join(datos, "marca/musica/P1.mp3"));
    await colaDeLaApp(db).esperarVacia();
  });

  it("un estilo con pista elegida (estilo.pista_id) pone esa pista en music.pista del spec, con el formato de las ediciones", async () => {
    const clip = clipConBruto(), e = estilo("Con pista");
    ponerArchivo("marca/musica/P2.mp3", muestra);
    db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES ('P2', ?, ?, 'Canción', 'marca/musica/P2.mp3', 6, ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    db.prepare("UPDATE estilo SET pista_id = 'P2' WHERE id = ?").run(e);
    const { trabajo_id } = await (await pedirEditar(clip, { estilo_id: e })).json();
    const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
    expect(entrada.entradas.musica).toBe(path.join(datos, "marca/musica/P2.mp3"));
    expect(JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8")).music).toEqual({ pista: "P2", src: "assets/music.m4a", bed: 0.2, intro: 0.2, media_start: 0 });
    await colaDeLaApp(db).esperarVacia();
  });

  // Réplica idéntica P5 (22-dic): un estilo «texto y música» no sale sin música: sin pista elegida, la de la marca con el
  // ritmo (bpm y energía de audio.musica) más parecido; la elegida en la ficha sigue mandando.
  it("P5: con formato texto_musica y sin pista elegida, la pista de la marca de ritmo más parecido", async () => {
    const clip = clipConBruto(), sin = estilo("Texto y música"), con = estilo("Texto y música con pista");
    for (const [id, nombre] of [["P3", "Lenta"], ["P4", "Rápida"]]) {
      ponerArchivo(`marca/musica/${id}.mp3`, muestra);
      db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 6, ?, ?)").run(id, ids.marca_id, ids.persona_id, nombre, `marca/musica/${id}.mp3`, T, T);
    }
    fs.writeFileSync(path.join(datos, "marca/musica/P3.mp3.bpm.json"), JSON.stringify({ bpm: 80, energia: "baja" }));
    fs.writeFileSync(path.join(datos, "marca/musica/P4.mp3.bpm.json"), JSON.stringify({ bpm: 126, energia: "alta" }));
    db.prepare("UPDATE estilo SET pista_id = 'P3' WHERE id = ?").run(con);
    for (const e of [sin, con]) {
      const carpeta = (db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(e) as { carpeta: string }).carpeta;
      fs.writeFileSync(path.join(datos, carpeta, "spec.json"), JSON.stringify({ scenes: [], formato: "texto_musica", audio: { musica: { bpm: 124, energia: "alta" } } }));
    }
    const leer = async (estilo_id: string) => {
      const { trabajo_id } = await (await pedirEditar(clip, { estilo_id })).json();
      const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
      await colaDeLaApp(db).esperarVacia();
      return { musica: entrada.entradas.musica, spec: JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8")) };
    };
    const a = await leer(sin);
    expect(a.musica).toBe(path.join(datos, "marca/musica/P4.mp3"));
    expect(a.spec.music).toEqual({ pista: "P4", src: "assets/music.m4a", bed: 0.2, intro: 0.2, media_start: 0 });
    expect((await leer(con)).spec.music.pista).toBe("P3");
  });

  it("D8: la música nunca va por defecto; aunque el spec traiga audio.musica medido, sin pista elegida no hay música, y con una, va esa", async () => {
    const clip = clipConBruto(), sin = estilo("Sin pista"), con = estilo("Con pista");
    for (const [id, nombre] of [["P3", "Lenta"], ["P4", "Rápida"]]) {
      ponerArchivo(`marca/musica/${id}.mp3`, muestra);
      db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 6, ?, ?)").run(id, ids.marca_id, ids.persona_id, nombre, `marca/musica/${id}.mp3`, T, T);
    }
    fs.writeFileSync(path.join(datos, "marca/musica/P3.mp3.bpm.json"), JSON.stringify({ bpm: 80, energia: "baja" }));
    fs.writeFileSync(path.join(datos, "marca/musica/P4.mp3.bpm.json"), JSON.stringify({ bpm: 126, energia: "alta" }));
    db.prepare("UPDATE estilo SET pista_id = 'P3' WHERE id = ?").run(con);
    for (const e of [sin, con]) {
      const carpeta = (db.prepare("SELECT carpeta FROM estilo WHERE id = ?").get(e) as { carpeta: string }).carpeta;
      fs.writeFileSync(path.join(datos, carpeta, "spec.json"), JSON.stringify({ scenes: [], audio: { musica: { bpm: 124, energia: "alta" } } }));
    }
    const leer = async (estilo_id: string) => {
      const { trabajo_id } = await (await pedirEditar(clip, { estilo_id })).json();
      const entrada = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
      await colaDeLaApp(db).esperarVacia();
      return { musica: entrada.entradas.musica, spec: JSON.parse(fs.readFileSync(entrada.entradas.spec, "utf8")) };
    };
    const a = await leer(sin);
    expect(a.musica).toBeUndefined();
    expect(a.spec.music).toBeUndefined();
    const b = await leer(con);
    expect(b.musica).toBe(path.join(datos, "marca/musica/P3.mp3"));
    expect(b.spec.music.pista).toBe("P3");
  });

  it("con una edición ya en curso del clip, 409 y no crea ninguna; «estilos» vacío o con algo que no es texto, 400", async () => {
    const clip = clipConBruto();
    const primero = await pedirEditar(clip, { estilo_id: estilo("Uno") });
    expect(primero.status).toBe(202);
    const r = await pedirEditar(clip, { estilos: [estilo("Dos"), estilo("Tres")] });
    expect(r.status).toBe(409);
    await colaDeLaApp(db).esperarVacia();
    expect((db.prepare("SELECT COUNT(*) n FROM edicion").get() as { n: number }).n).toBe(1);
    for (const estilos of [[], [3], "x"]) expect((await pedirEditar(clip, { estilos })).status).toBe(400);
  });
});
