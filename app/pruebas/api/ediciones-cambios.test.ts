// Versiones v2 · F6 (diseño 2026-12-13 §4–§6 y §9): GET /api/ediciones/:id (lo editable, cortes en los dos relojes,
// recorte, palabras en el reloj del Reel) y POST /api/ediciones/:id/cambios (cambios directos sin Claude: edición hija,
// su carpeta y el render de reelkit sobre el vídeo del clip ORIGINAL con opciones.cortes y velocidad).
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
import * as edicionRuta from "@/app/api/ediciones/[id]/route";
import * as cambiosRuta from "@/app/api/ediciones/[id]/cambios/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { crearEdicion } from "@/lib/ediciones";
import { nuevoId } from "@/lib/ulid";
import { fijarLogo } from "@/lib/marca";
import { guardarBranding } from "@/lib/branding";
import type Database from "better-sqlite3";

vi.setConfig({ testTimeout: 90_000 }); // cola real con el kit falso: con el Mac cargado pasaba de 30 s

const KIT_FALSO = `
import os, shutil, sys
def detect_speech(src, noise=-35, min_sil=0.2, pad=0.06):
    return [[0.0, 16.0]]
if __name__ == "__main__":
    a = sys.argv[1:]
    if a[0] == "init":
        os.makedirs(os.path.join(a[1], "assets"), exist_ok=True)
        open(os.path.join(a[1], "index.html"), "w").write("<html></html>")
    elif a[0] == "render":
        os.makedirs("renders", exist_ok=True)
        shutil.copy("assets/talk_tight.mp4", "renders/" + a[1] + ".mp4")
        print("OK renders/" + a[1] + ".mp4")
`;

const SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
const specBase = () => ({ ...structuredClone(SERIE), cta: { ...SERIE.cta, keyword: "GRATIS" }, teaser: { html: "Comenta <b>GRATIS</b> ↓", from: 0 } });

let db: Database.Database;
let datos: string;
let cookie: string;
let muestra: string;
let largo: string;
let kit: string;
let sordoAlFinal: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const c = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-cambios-"));
  // testsrc y no mandelbrot: cada render de la cola real recodifica el clip a 1080x1920 crf 16, y mandelbrot (ruido fino en
  // todo el cuadro) costaba ~44 s de CPU por render frente a ~11 s; con el Mac a carga 100–200 eso pasaba de los 90 s.
  muestra = videoDePrueba(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "20", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  // Bruto de verdad para ampliar un clip (F10): 60 s.
  largo = videoDePrueba(["-f", "lavfi", "-i", "testsrc=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "60", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  // Bruto con más sonido que imagen (F10): 45 s de imagen y 60 s de audio. ffprobe dice 60 s para el archivo.
  sordoAlFinal = videoDePrueba(["-f", "lavfi", "-t", "45", "-i", "testsrc=size=160x90:rate=10", "-f", "lavfi", "-t", "60", "-i", "sine=frequency=440", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
  kit = path.join(c, "kit");
  fs.mkdirSync(kit);
  fs.writeFileSync(path.join(kit, "reelkit.py"), KIT_FALSO);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_REELKIT = kit;
  process.env.MCLIPS_YUNET_MODELO = "/no-existe.onnx"; // recortar sin detector de caras: encuadre al centro, rápido
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => {
  delete process.env.MCLIPS_REELKIT;
  delete process.env.MCLIPS_YUNET_MODELO;
});

function escribirJson(relativa: string, v: unknown): void {
  const abs = path.join(datos, relativa);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(v));
}
function ponerArchivo(relativa: string, origen: string): string {
  const destino = path.join(datos, relativa);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(origen, destino);
  return relativa;
}
const leerJsonDatos = (relativa: string) => JSON.parse(fs.readFileSync(path.join(datos, relativa), "utf8"));

// Bruto de 120 s; clip original de 20 a 40 s. Palabras del bruto (reloj del bruto).
const PALABRAS_BRUTO = [
  { texto: "margen", inicio: 12, fin: 12.5 },
  { texto: "Hola", inicio: 20.5, fin: 21 },
  { texto: "amigos,", inicio: 21.2, fin: 21.8 },
  { texto: "hoy", inicio: 26, fin: 26.4 },
  { texto: "dinero", inicio: 33, fin: 33.6 },
  { texto: "fuera", inicio: 45, fin: 45.5 },
];
// El montaje (segments.json) de la edición base, en el reloj del clip: dos tramos de voz, sin acelerar.
const SEGMENTOS = { speed: 1, segments: [[0, 5], [6, 16]] };

function brutoYClip(o: { video?: string } = {}): { bruto: string; clip: string } {
  const bruto = nuevoId(), clip = nuevoId();
  escribirJson(`brutos/${bruto}/transcripcion.json`, { idioma: "es", palabras: PALABRAS_BRUTO });
  if (o.video) ponerArchivo(`brutos/${bruto}/original.mp4`, o.video);
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, duracion_s, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?, ?)").run(
    bruto, ids.marca_id, ids.persona_id, `brutos/${bruto}/original.mp4`, o.video === largo ? 60 : 120, `brutos/${bruto}/transcripcion.json`, T, T,
  );
  const ruta = ponerArchivo(`clips/${clip}.mp4`, muestra);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 20, 40, 70, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, ruta, T, T);
  return { bruto, clip };
}

function estilo(spec: unknown = SERIE): string {
  const id = nuevoId();
  escribirJson(`estilos/${id}/spec.json`, spec);
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, 'Maestría', ?, 'reelkit', 'validado', ?, ?)").run(id, ids.marca_id, ids.persona_id, `estilos/${id}`, T, T);
  return id;
}

/**
 * Edición base ya hecha, metida a mano como la dejaría POST /api/clips/:id/editar + pipeline: trabajo reelkit hecho con
 * segments.json en su salida, clip editado y carpeta ediciones/<id> con spec.json y transcripcion.json (y estado.json si se da).
 */
function edicionHecha(clip: string, o: { estilo_id?: string; segmentos?: unknown | null; estadoJson?: unknown; conTranscripcion?: boolean; velocidad?: number; dominioClip?: string; calidad?: unknown } = {}) {
  const trabajo_id = nuevoId(), editado = nuevoId(), id = nuevoId();
  const salida = ponerArchivo(`trabajos/${trabajo_id}/salida/reel.mp4`, muestra);
  if (o.segmentos !== null) escribirJson(`trabajos/${trabajo_id}/salida/proyecto/segments.json`, o.segmentos ?? SEGMENTOS);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, bruto_id, inicio_s, fin_s, ?, ?, ? FROM clip WHERE id = ?").run(editado, salida, T, T, clip);
  const entrada = { entradas: { video: "/x/clip.mp4" }, opciones: {}, dominio: { clip_id: o.dominioClip ?? clip, ...(o.estilo_id ? { estilo_id: o.estilo_id } : {}) } };
  db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'hecho', ?, ?, ?, ?)").run(
    trabajo_id, ids.marca_id, ids.persona_id, JSON.stringify(entrada), JSON.stringify({ datos: { clip_id: editado, duracion_s: 15, velocidad: o.velocidad ?? 1.08 } }), T, T,
  );
  escribirJson(`ediciones/${id}/spec.json`, specBase());
  if (o.conTranscripcion !== false) {
    escribirJson(`ediciones/${id}/transcripcion.json`, { palabras: [{ texto: "Hola", inicio: 0.5, fin: 1 }, { texto: "amigos,", inicio: 1.2, fin: 1.8 }, { texto: "hoy", inicio: 6, fin: 6.4 }, { texto: "dinero", inicio: 13, fin: 13.6 }] });
  }
  if (o.estadoJson !== undefined) escribirJson(`ediciones/${id}/estado.json`, o.estadoJson);
  crearEdicion(db, { ...ids, id, clip_origen_id: clip, carpeta: `ediciones/${id}`, origen: "estilo", trabajo_id, estilo_id: o.estilo_id ?? null });
  db.prepare("UPDATE edicion SET estado = 'hecha', clip_id = ?, calidad_json = ? WHERE id = ?").run(editado, o.calidad === undefined ? null : JSON.stringify(o.calidad), id);
  return { id, trabajo_id, editado };
}

const leer = async (id: string) => {
  const r = await edicionRuta.GET(peticion("GET", `/api/ediciones/${id}`, { cookie }), params({ id }));
  return { status: r.status, cuerpo: await r.json() };
};
const cambiar = async (id: string, cuerpo: unknown) => {
  const r = await cambiosRuta.POST(peticion("POST", `/api/ediciones/${id}/cambios`, { cookie, cuerpo }), params({ id }));
  return { status: r.status, cuerpo: await r.json() };
};
const fila = (id: string) => db.prepare("SELECT * FROM edicion WHERE id = ?").get(id) as Record<string, unknown>;
const entradaDe = (trabajo_id: string) => JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
const cuantas = () => (db.prepare("SELECT COUNT(*) AS n FROM edicion").get() as { n: number }).n;

describe("GET /api/ediciones/:id", () => {
  it("lo editable con su valor, el recorte con sus límites, el Reel (duración y palabras en su reloj), calidad, vídeo y póster", async () => {
    const { clip } = brutoYClip();
    const e = estilo();
    const ed = edicionHecha(clip, { estilo_id: e, calidad: { semaforo: "verde" } });
    const { status, cuerpo } = await leer(ed.id);
    expect(status).toBe(200);
    expect(cuerpo).toMatchObject({ id: ed.id, numero: 1, clip_origen_id: clip, clip_id: ed.editado, estado: "hecha", calidad: { semaforo: "verde" } });
    expect(cuerpo.editable).toEqual({
      "cta.keyword": "GRATIS",
      "cta.label": "Comenta:",
      "cta.dm_text": "y te mando el link por DM",
      "cta.desde_el_final": 5,
      "captions.max_words": 3,
      "captions.highlight": [],
      "captions.green": [],
      "captions.join_next": [],
      "captions.no_break_after": ["comenta"],
      "captions.break_before": [],
      "captions.fix": {},
      "captions.replace": [],
      "teaser.texto": "Comenta GRATIS ↓",
      velocidad: 1.08,
      // F11: claves de réplica; sin valor en el spec, null (el motor pone el suyo). presenter.face_y sale de presenter.face.
      "hook.words": null,
      "hook.dur": null,
      "hook.style": null,
      "hook.objeto": null,
      "transitions.intro": null,
      "transitions.kinds": null,
      "transitions.every": null,
      "look.caption.size": null,
      "look.caption.y": null,
      "look.caption.anim": null,
      "presenter.face_y": 560,
      "presenter.auto.zoom": null,
      "presenter.auto.every": null,
      "audio.sfx": null,
      "audio.whoosh": null,
      "audio.pop": null,
      "audio.impact": null,
      "audio.riser": null,
      "rotulo.texto": null,
      "cta.logo": true,
      "captions.color": null,
      "captions.color_resaltado": null,
      "captions.letra": null,
      "rotulo.letra": null,
      "presenter.alejar": null,
      "musica.pista": null,
      "musica.volumen": null,
    });
    expect(cuerpo.cortes).toEqual([]);
    expect(cuerpo.recorte).toEqual({ inicio_s: 20, fin_s: 40, min_inicio_s: 10, min_fin_s: 30, max_fin_s: 50 });
    expect(cuerpo.duracion_reel_s).toBe(15);
    // «hoy» (6–6,4 en el clip) sale en el segundo 5 del Reel: el hueco 5–6 está quitado.
    expect(cuerpo.palabras).toEqual([
      { i: 0, t: 0.5, fin: 1, w: "Hola" },
      { i: 1, t: 1.2, fin: 1.8, w: "amigos," },
      { i: 2, t: 5, fin: 5.4, w: "hoy" },
      { i: 3, t: 12, fin: 12.6, w: "dinero" },
    ]);
    expect(cuerpo.video).toBe(`/api/clips/${ed.editado}/video`);
    expect(cuerpo.poster).toBe(`/api/clips/${ed.editado}/poster`);
    // Nada de rutas del disco.
    expect(JSON.stringify(cuerpo)).not.toContain(datos);
  });

  it("con estado.json: los cortes en los dos relojes, el recorte y la velocidad guardados", async () => {
    const { clip } = brutoYClip();
    const ed = edicionHecha(clip, { estadoJson: { cortes: [{ id: "c1", desde_clip: 5, hasta_clip: 6 }], recorte: { inicio_s: 21, fin_s: 39 }, velocidad: 1.2 } });
    const { cuerpo } = await leer(ed.id);
    expect(cuerpo.cortes).toEqual([{ id: "c1", desde_clip: 5, hasta_clip: 6, desde_reel: 5, hasta_reel: 5 }]);
    expect(cuerpo.recorte).toEqual({ inicio_s: 21, fin_s: 39, min_inicio_s: 10, min_fin_s: 30, max_fin_s: 50 });
    expect(cuerpo.editable.velocidad).toBe(1.2);
  });

  it("edición vieja sin estado.json ni transcripcion.json: velocidad del trabajo y palabras sacadas del bruto", async () => {
    const { clip } = brutoYClip();
    const ed = edicionHecha(clip, { conTranscripcion: false, velocidad: 1.15 });
    const { cuerpo } = await leer(ed.id);
    expect(cuerpo.editable.velocidad).toBe(1.15);
    expect(cuerpo.palabras.map((p: { w: string }) => p.w)).toEqual(["Hola", "amigos,", "hoy", "dinero"]);
  });

  it("sin segments.json (la edición aún no terminó o se limpió): sin palabras ni duración del Reel", async () => {
    const { clip } = brutoYClip();
    const ed = edicionHecha(clip, { segmentos: null });
    const { status, cuerpo } = await leer(ed.id);
    expect(status).toBe(200);
    expect(cuerpo).toMatchObject({ duracion_reel_s: null, palabras: [] });
  });

  it("404 si no existe o es de otra marca", async () => {
    expect((await leer("NOEXISTE")).status).toBe(404);
  });
});

describe("POST /api/ediciones/:id/cambios", () => {
  it("un cambio crea la edición hija (cambio_directo) con su carpeta y encola reelkit con el vídeo del clip ORIGINAL", async () => {
    const { clip } = brutoYClip();
    const e = estilo();
    const base = edicionHecha(clip, { estilo_id: e });
    const cambios = [{ op: "poner", clave: "cta.keyword", valor: "GUIA" }];
    const { status, cuerpo } = await cambiar(base.id, { cambios });
    expect(status).toBe(202);
    const { edicion_id, trabajo_id } = cuerpo;
    expect(fila(edicion_id)).toMatchObject({
      clip_origen_id: clip, padre_id: base.id, numero: 2, origen: "cambio_directo", pedido: null, estilo_id: e, trabajo_id, carpeta: `ediciones/${edicion_id}`,
    });
    expect(JSON.parse(fila(edicion_id).cambios_json as string)).toEqual(cambios);
    const spec = leerJsonDatos(`ediciones/${edicion_id}/spec.json`);
    expect(spec.cta.keyword).toBe("GUIA");
    expect(spec.teaser.html).toBe("Comenta <b>GUIA</b> ↓");
    expect(leerJsonDatos(`ediciones/${edicion_id}/transcripcion.json`)).toEqual(leerJsonDatos(`ediciones/${base.id}/transcripcion.json`));
    expect(leerJsonDatos(`ediciones/${edicion_id}/estado.json`)).toEqual({ cortes: [], recorte: { inicio_s: 20, fin_s: 40 }, velocidad: 1.08 });
    const entrada = entradaDe(trabajo_id);
    expect(entrada.entradas).toMatchObject({
      video: path.join(datos, `clips/${clip}.mp4`),
      transcripcion: path.join(datos, "ediciones", edicion_id, "transcripcion.json"),
      spec: path.join(datos, "ediciones", edicion_id, "spec.json"),
    });
    expect(entrada.opciones).toEqual({ cortes: [], velocidad: 1.08 });
    expect(entrada.dominio).toEqual({ clip_id: clip, estilo_id: e });
    // El render de verdad (kit falso): la hija queda hecha con su clip y se puede volver a editar.
    await colaDeLaApp(db).esperarVacia();
    expect(fila(edicion_id)).toMatchObject({ estado: "hecha" });
    expect(fila(edicion_id).clip_id).toBeTruthy();
    expect(fs.existsSync(path.join(datos, "trabajos", trabajo_id, "salida", "proyecto", "segments.json"))).toBe(true);
    expect((await leer(edicion_id)).cuerpo.editable["cta.keyword"]).toBe("GUIA");
  });

  it("resaltado automático: con highlight y green vacíos, editable enseña los que eligió el motor y «anadir» parte de ellos (no los apaga)", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    // El motor (Q2, enfasis_auto) rellenó las dos listas en el spec del proyecto; el spec de la edición las deja vacías.
    escribirJson(`trabajos/${base.trabajo_id}/salida/proyecto/spec.json`, { ...specBase(), captions: { ...specBase().captions, highlight: ["dinero"], green: ["Hola"] } });
    const vista = (await leer(base.id)).cuerpo.editable;
    expect(vista["captions.highlight"]).toEqual(["dinero"]);
    expect(vista["captions.green"]).toEqual(["Hola"]);
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "anadir", clave: "captions.highlight", valores: ["hoy"] }] });
    expect(status).toBe(202);
    const caps = leerJsonDatos(`ediciones/${cuerpo.edicion_id}/spec.json`).captions;
    expect(caps.highlight).toEqual(["dinero", "hoy"]);
    expect(caps.green).toEqual(["Hola"]); // también se fija: con una lista llena, el motor ya no rellena ninguna
  });

  it("resaltado automático: un cambio que no toca highlight ni green deja las listas vacías", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    escribirJson(`trabajos/${base.trabajo_id}/salida/proyecto/spec.json`, { ...specBase(), captions: { ...specBase().captions, highlight: ["dinero"], green: [] } });
    const { cuerpo } = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    const caps = leerJsonDatos(`ediciones/${cuerpo.edicion_id}/spec.json`).captions;
    expect(caps.highlight).toEqual([]);
    expect(caps.green).toEqual([]);
  });

  it("resaltado automático: quitar todas las resaltadas lo apaga (mejoras.enfasis false) y las hijas lo heredan", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    escribirJson(`trabajos/${base.trabajo_id}/salida/proyecto/spec.json`, { ...specBase(), captions: { ...specBase().captions, highlight: ["dinero", "Hola"], green: ["Hola"] } });
    const r = await cambiar(base.id, { cambios: [{ op: "quitar", clave: "captions.highlight", valores: ["dinero", "Hola"] }] });
    expect(r.status).toBe(202);
    const caps = leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).captions;
    expect(caps.highlight).toEqual([]);
    expect(caps.green).toEqual([]);
    expect(entradaDe(r.cuerpo.trabajo_id).opciones.mejoras).toEqual({ enfasis: false });
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/estado.json`).sin_enfasis).toBe(true);
    // La hija: termina su render (el motor no resaltó nada) y luego un cambio que no toca el resaltado.
    db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(r.cuerpo.edicion_id);
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(r.cuerpo.trabajo_id);
    escribirJson(`trabajos/${r.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
    escribirJson(`trabajos/${r.cuerpo.trabajo_id}/salida/proyecto/spec.json`, { ...specBase(), captions: { ...specBase().captions, highlight: [], green: [] } });
    const n = await cambiar(r.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(n.status).toBe(202);
    expect(entradaDe(n.cuerpo.trabajo_id).opciones.mejoras).toEqual({ enfasis: false });
    // Volver a resaltar una palabra lo deja en manos de la persona: ya no hace falta apagar nada.
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(n.cuerpo.trabajo_id);
    db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(n.cuerpo.edicion_id);
    escribirJson(`trabajos/${n.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
    const h = await cambiar(n.cuerpo.edicion_id, { cambios: [{ op: "anadir", clave: "captions.highlight", valores: ["hoy"] }] });
    expect(h.status).toBe(202);
    expect(entradaDe(h.cuerpo.trabajo_id).opciones.mejoras).toBeUndefined();
  });

  it("resaltado automático: un cambio que no toca el resaltado sobre una edición automática NO lo apaga", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const { cuerpo } = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(entradaDe(cuerpo.trabajo_id).opciones.mejoras).toBeUndefined();
  });

  it("música de la marca: el render lleva entradas.musica con su archivo; la hija la hereda; si se borra la pista → 409", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const pista = nuevoId();
    const archivo = path.join(datos, ponerArchivo(`marca/musica/${pista}.m4a`, muestra));
    db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES (?, ?, ?, 'Trap suave', ?, 20, ?, ?)").run(pista, ids.marca_id, ids.persona_id, `marca/musica/${pista}.m4a`, T, T);
    expect((await leer(base.id)).cuerpo.pistas).toEqual([{ id: pista, nombre: "Trap suave", duracion_s: 20 }]);
    const r = await cambiar(base.id, { cambios: [{ op: "poner", clave: "musica.pista", valor: pista }, { op: "poner", clave: "musica.volumen", valor: 25 }] });
    expect(r.status).toBe(202);
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).music).toEqual({ pista, src: "assets/music.m4a", bed: 0.25, intro: 0.25, media_start: 0 });
    expect(entradaDe(r.cuerpo.trabajo_id).entradas.musica).toBe(archivo);
    // La hija de la hija: un cambio que no toca la música la conserva y vuelve a mandar el archivo.
    db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(r.cuerpo.edicion_id);
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(r.cuerpo.trabajo_id);
    escribirJson(`trabajos/${r.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
    const n = await cambiar(r.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(n.status).toBe(202);
    expect(entradaDe(n.cuerpo.trabajo_id).entradas.musica).toBe(archivo);
    // Borrada la pista, la edición con música no se puede volver a montar sin quitarla.
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(n.cuerpo.trabajo_id);
    db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(n.cuerpo.edicion_id);
    escribirJson(`trabajos/${n.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
    db.prepare("UPDATE pista_musica SET eliminado_en = ? WHERE id = ?").run(T, pista);
    const antes = cuantas();
    const b = await cambiar(n.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 3 }] });
    expect(b.status).toBe(422);
    expect(b.cuerpo.error.codigo).toBe("cambio_invalido");
    expect(JSON.stringify(b.cuerpo.error.motivos)).toMatch(/Trap suave/);
    expect(cuantas()).toBe(antes);
    const q = await cambiar(n.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "musica.pista", valor: null }] });
    expect(q.status).toBe(202);
    expect(entradaDe(q.cuerpo.trabajo_id).entradas.musica).toBeUndefined();
  });

  it("logo de Mi marca: cada render de una hija lleva el logo que hay en ese momento (cambiarlo en Mi marca vale para el siguiente)", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const cerrar = (r: { cuerpo: { edicion_id: string; trabajo_id: string } }) => {
      db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(r.cuerpo.edicion_id);
      db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(r.cuerpo.trabajo_id);
      escribirJson(`trabajos/${r.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
    };
    const logo = (nombre: string) => {
      fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
      fs.writeFileSync(path.join(datos, "marca", nombre), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7]));
      fijarLogo(db, ids.marca_id, `marca/${nombre}`);
      return path.join(datos, "marca", nombre);
    };
    const sin = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(sin.status).toBe(202);
    expect(entradaDe(sin.cuerpo.trabajo_id).entradas.logo).toBeUndefined();
    cerrar(sin);
    const primero = logo("logo-1.limpio.png");
    const r = await cambiar(sin.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 3 }] });
    expect(entradaDe(r.cuerpo.trabajo_id).entradas.logo).toBe(primero);
    cerrar(r);
    const segundo = logo("logo-2.limpio.png");
    const n = await cambiar(r.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(entradaDe(n.cuerpo.trabajo_id).entradas.logo).toBe(segundo);
    // El spec de la edición no guarda el logo: solo la entrada del trabajo.
    expect(JSON.stringify(leerJsonDatos(`ediciones/${n.cuerpo.edicion_id}/spec.json`))).not.toContain("logo-");
  });

  it("branding de Mi marca (diseño 2026-12-18 §2): cada hija lleva los colores y el @usuario que hay en ese momento, con el acento del estilo aparte", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const acentoEstilo = SERIE.brand.accent;
    const colores = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };
    guardarBranding(ids.marca_id, { ...colores, handle: "@primera" });
    const r = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(r.status).toBe(202);
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).brand).toEqual({ ...colores, handle: "@primera", estilo_accent: acentoEstilo });
    db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(r.cuerpo.edicion_id);
    db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(r.cuerpo.trabajo_id);
    escribirJson(`trabajos/${r.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
    guardarBranding(ids.marca_id, { ...colores, accent: "#00FF00" });
    const n = await cambiar(r.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 3 }] });
    expect(n.status).toBe(202);
    // La hija de la hija: los colores nuevos y el acento del estilo de siempre (no el de la marca de la primera hija).
    expect(leerJsonDatos(`ediciones/${n.cuerpo.edicion_id}/spec.json`).brand).toEqual({ ...colores, accent: "#00FF00", estilo_accent: acentoEstilo });
  });

  it("branding en hijas con estilo conocido: el acento del estilo sale del ESTILO (también en specs de antes), sin branding vuelven sus colores y el @ del carrusel llega solo", async () => {
    const { clip } = brutoYClip();
    const e = estilo();
    const base = edicionHecha(clip, { estilo_id: e });
    // Edición hecha antes de §2 con colores de marca: su brand no trae estilo_accent.
    const deMarca = { accent: "#FF0000", good: "#00AA55", bad: "#CC0000", ink: "#101010" };
    escribirJson(`ediciones/${base.id}/spec.json`, { ...specBase(), brand: { ...deMarca, font: "Poppins", handle: "@vieja" } });
    const hija = async () => {
      const r = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
      expect(r.status).toBe(202);
      db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(r.cuerpo.edicion_id);
      db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(r.cuerpo.trabajo_id);
      return leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).brand;
    };
    guardarBranding(ids.marca_id, deMarca);
    expect(await hija()).toEqual({ ...deMarca, estilo_accent: SERIE.brand.accent });
    guardarBranding(ids.marca_id, null);
    expect(await hija()).toEqual(SERIE.brand);
    db.prepare("INSERT INTO marca_carrusel (id, marca_id, persona_id, handle, creado_en, actualizado_en) VALUES ('mc1', ?, ?, '@carrusel', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
    expect(await hija()).toEqual({ ...SERIE.brand, handle: "@carrusel" });
  });

  it("B3 (revisión 2026-12-18): las hijas de una edición con spec propio (CLI --spec) conservan sus colores, con y sin branding de marca", async () => {
    const { clip } = brutoYClip();
    const e = estilo();
    const propio = { ...SERIE.brand, accent: "#00FFAA" };
    const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: e, spec: { ...specBase(), brand: propio } } }), params({ id: clip }));
    expect(r.status).toBe(202);
    const { edicion_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    expect(fila(edicion_id).estado).toBe("hecha");
    const hija = async (de: string, valor = 2) => {
      const c = await cambiar(de, { cambios: [{ op: "poner", clave: "captions.max_words", valor }] });
      expect(c.status).toBe(202);
      db.prepare("UPDATE edicion SET estado = 'hecha' WHERE id = ?").run(c.cuerpo.edicion_id);
      db.prepare("UPDATE trabajo SET estado = 'hecho' WHERE id = ?").run(c.cuerpo.trabajo_id);
      escribirJson(`trabajos/${c.cuerpo.trabajo_id}/salida/proyecto/segments.json`, SEGMENTOS);
      return { id: c.cuerpo.edicion_id as string, brand: leerJsonDatos(`ediciones/${c.cuerpo.edicion_id}/spec.json`).brand };
    };
    const sinMarca = await hija(edicion_id);
    expect(sinMarca.brand).toEqual(propio);
    guardarBranding(ids.marca_id, { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" });
    expect((await hija(edicion_id)).brand).toEqual(propio);
    // La nieta también: la marca de spec propio pasa de hija en hija.
    expect((await hija(sinMarca.id, 3)).brand).toEqual(propio);
  });

  it("revisión F11: alargar el gancho aparta el gráfico que quedaría tapado; sin tocar el gancho no se mueve nada", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const carpeta = `ediciones/${base.id}`;
    escribirJson(`${carpeta}/spec.json`, { ...specBase(), hook: { words: 3, dur: 0.8 }, graficos_clip: [{ tipo: "nota", t: 1, dur: 2, texto: "Ojo" }, { tipo: "nota", t: 10, dur: 2, texto: "Luego" }] });
    const r = await cambiar(base.id, { cambios: [{ op: "poner", clave: "hook.dur", valor: 1 }] });
    expect(r.status).toBe(202);
    // Como el motor, en el reloj del Reel (x1,08): «Hola» (clip 0,5) suena en 0,463; el gancho acaba en 1,463 de Reel = 1,58 de
    // clip; el gráfico va 0,3 s de Reel después: 1,763 de Reel = 1,904 de clip.
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).graficos_clip.map((g: { t: number }) => g.t)).toEqual([1.904, 10]);
    // Otro clip con el mismo spec: un cambio que no toca el gancho deja los gráficos como estaban.
    const otro = edicionHecha(brutoYClip().clip);
    escribirJson(`ediciones/${otro.id}/spec.json`, { ...specBase(), hook: { words: 3, dur: 0.8 }, graficos_clip: [{ tipo: "nota", t: 1, dur: 2, texto: "Ojo" }, { tipo: "nota", t: 10, dur: 2, texto: "Luego" }] });
    const n = await cambiar(otro.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(n.status).toBe(202);
    expect(leerJsonDatos(`ediciones/${n.cuerpo.edicion_id}/spec.json`).graficos_clip.map((g: { t: number }) => g.t)).toEqual([1, 10]);
  });

  it("revisión F11: subir la velocidad (sin tocar el gancho) también aparta lo que el gancho taparía", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    // A x1,08 el gancho (0,8 s) acaba en 1,263 de Reel = 1,364 de clip: el gráfico en 1,45 se ve. A x1,25 acaba en 1,2 de
    // Reel = 1,5 de clip y lo taparía: va 0,3 s de Reel después, 1,5 de Reel = 1,875 de clip.
    escribirJson(`ediciones/${base.id}/spec.json`, { ...specBase(), hook: { words: 3, dur: 0.8 }, graficos_clip: [{ tipo: "nota", t: 1.45, dur: 2, texto: "Ojo" }] });
    const r = await cambiar(base.id, { cambios: [{ op: "poner", clave: "velocidad", valor: 1.25 }] });
    expect(r.status).toBe(202);
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).graficos_clip.map((g: { t: number }) => g.t)).toEqual([1.875]);
  });

  it("quitar un trozo del Reel lo guarda como corte en el reloj del clip y va en opciones.cortes", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "quitar_tramo", desde_s: 7, hasta_s: 8 }] });
    expect(status).toBe(202);
    // Reel 7–8 = clip 8–9 (el hueco 5–6 ya estaba quitado).
    expect(leerJsonDatos(`ediciones/${cuerpo.edicion_id}/estado.json`).cortes).toEqual([{ id: "c1", desde_clip: 8, hasta_clip: 9 }]);
    expect(entradaDe(cuerpo.trabajo_id).opciones.cortes).toEqual([[8, 9]]);
    await colaDeLaApp(db).esperarVacia();
  });

  it("recorte dentro del clip → cortes al principio y al final; velocidad nueva en opciones", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip, { estadoJson: { cortes: [{ id: "c1", desde_clip: 8, hasta_clip: 9 }], recorte: { inicio_s: 20, fin_s: 40 }, velocidad: 1.08 } });
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 22, fin_s: 38.5 }, { op: "poner", clave: "velocidad", valor: 1.2 }] });
    expect(status).toBe(202);
    expect(leerJsonDatos(`ediciones/${cuerpo.edicion_id}/estado.json`)).toEqual({ cortes: [{ id: "c1", desde_clip: 8, hasta_clip: 9 }], recorte: { inicio_s: 22, fin_s: 38.5 }, velocidad: 1.2 });
    expect(entradaDe(cuerpo.trabajo_id).opciones).toEqual({ cortes: [[0, 2], [8, 9], [18.5, 20]], velocidad: 1.2 });
    await colaDeLaApp(db).esperarVacia();
    // El clip editado lleva el tramo del recorte, no el del clip original.
    const editado = db.prepare("SELECT inicio_s, fin_s FROM clip WHERE id = ?").get(fila(cuerpo.edicion_id).clip_id as string);
    expect(editado).toEqual({ inicio_s: 22, fin_s: 38.5 });
  });

  it("F10: recorte que empieza antes del clip → recortar (tramo del bruto) y reelkit en un solo trabajo; la hija toma el clip nuevo como base", async () => {
    const { bruto, clip } = brutoYClip({ video: largo });
    const e = estilo();
    const base = edicionHecha(clip, { estilo_id: e });
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 15, fin_s: 40 }] });
    expect(status).toBe(202);
    const { edicion_id, trabajo_id } = cuerpo;
    expect(fila(edicion_id)).toMatchObject({ estado: "en_cola", padre_id: base.id, trabajo_id });
    const entrada = entradaDe(trabajo_id);
    expect(entrada.recortar).toMatchObject({ entradas: { video: path.join(datos, `brutos/${bruto}/original.mp4`) }, opciones: { tramo: { inicio: 15, fin: 40 } } });
    expect(entrada.entradas.video).toBeUndefined(); // el vídeo es el T1 que saca recortar
    expect(entrada.opciones).toEqual({ cortes: [], velocidad: 1.08 });
    expect(entrada.dominio).toEqual({ clip_id: clip, estilo_id: e });
    // La transcripción de la hija, en el reloj del clip nuevo (0 = segundo 15 del bruto).
    expect(leerJsonDatos(`ediciones/${edicion_id}/transcripcion.json`).palabras).toEqual([
      { texto: "Hola", inicio: 5.5, fin: 6 },
      { texto: "amigos,", inicio: 6.2, fin: 6.8 },
      { texto: "hoy", inicio: 11, fin: 11.4 },
      { texto: "dinero", inicio: 18, fin: 18.6 },
    ]);
    expect(leerJsonDatos(`ediciones/${edicion_id}/estado.json`)).toEqual({
      cortes: [], recorte: { inicio_s: 15, fin_s: 40 }, velocidad: 1.08, base: { inicio_s: 15, fin_s: 40, video: `ediciones/${edicion_id}/clip.mp4` },
    });
    // H45: con la ampliación en cola, otro cambio sobre el mismo clip original → 409.
    const otra = await cambiar(base.id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "OTRA" }] });
    expect(otra.status).toBe(409);
    expect(otra.cuerpo.error).toMatchObject({ codigo: "edicion_en_curso", trabajo_id });

    await colaDeLaApp(db).esperarVacia();
    expect(fila(edicion_id).estado).toBe("hecha");
    expect(fs.existsSync(path.join(datos, "ediciones", edicion_id, "clip.mp4"))).toBe(true);
    const editado = db.prepare("SELECT inicio_s, fin_s, bruto_id FROM clip WHERE id = ?").get(fila(edicion_id).clip_id as string);
    expect(editado).toEqual({ inicio_s: 15, fin_s: 40, bruto_id: bruto });
    // Ni un clip original nuevo: el T1 no sale en la lista del bruto.
    expect((db.prepare("SELECT COUNT(*) AS n FROM clip WHERE bruto_id = ? AND id NOT IN (SELECT clip_id FROM edicion WHERE clip_id IS NOT NULL)").get(bruto) as { n: number }).n).toBe(1);
    const g = await leer(edicion_id);
    expect(g.cuerpo.recorte).toEqual({ inicio_s: 15, fin_s: 40, min_inicio_s: 10, min_fin_s: 30, max_fin_s: 50 });
    // El kit falso monta la voz de 0 a 16 s del clip nuevo: «dinero» (18 s) queda fuera; «Hola» sale a 5,5 / velocidad.
    expect(g.cuerpo.palabras.map((p: { w: string }) => p.w)).toEqual(["Hola", "amigos,", "hoy"]);
    expect(g.cuerpo.palabras[0].t).toBeCloseTo(5.5 / 1.08, 2);

    // La siguiente edición sale de la hija sin casos especiales: su vídeo es el clip nuevo y sus cortes, en su reloj.
    const nieta = await cambiar(edicion_id, { cambios: [{ op: "recorte", inicio_s: 15, fin_s: 39.5 }, { op: "poner", clave: "cta.keyword", valor: "NIETA" }] });
    expect(nieta.status).toBe(202);
    const en = entradaDe(nieta.cuerpo.trabajo_id);
    expect(en.recortar).toBeUndefined();
    expect(en.entradas.video).toBe(path.join(datos, "ediciones", edicion_id, "clip.mp4"));
    expect(en.opciones).toEqual({ cortes: [[24.5, 25]], velocidad: 1.08 }); // el final, en el reloj del clip nuevo
    expect(leerJsonDatos(`ediciones/${nieta.cuerpo.edicion_id}/estado.json`).base).toEqual({ inicio_s: 15, fin_s: 40, video: `ediciones/${edicion_id}/clip.mp4` });
    expect(leerJsonDatos(`ediciones/${nieta.cuerpo.edicion_id}/transcripcion.json`)).toEqual(leerJsonDatos(`ediciones/${edicion_id}/transcripcion.json`));
    await colaDeLaApp(db).esperarVacia();
    expect(fila(nieta.cuerpo.edicion_id).estado).toBe("hecha");
  });

  it("F10 con velocidad: sin montaje del tramo nuevo, el fin del gancho se estima a la velocidad de la hija (menor F11)", async () => {
    const { clip } = brutoYClip({ video: largo });
    const base = edicionHecha(clip);
    // Voz del clip: Hola 0,5–1; amigos 1,2–1,8; hoy 6–6,4. Gancho de 1,1 s: a x1,08 acaba en 1,8 (el gráfico en 3 se ve);
    // a x1,25, en 6,4 (lo taparía): va a 6,7 del clip viejo, que en el reloj del tramo 15–40 es 11,7.
    escribirJson(`ediciones/${base.id}/spec.json`, { ...specBase(), hook: { words: 3, dur: 1.1 }, graficos_clip: [{ tipo: "nota", t: 3, dur: 2, texto: "Ojo" }] });
    const r = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 15, fin_s: 40 }, { op: "poner", clave: "velocidad", valor: 1.25 }] });
    expect(r.status).toBe(202);
    expect(entradaDe(r.cuerpo.trabajo_id).recortar).toBeDefined();
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).graficos_clip.map((g: { t: number }) => g.t)).toEqual([11.7]);
    await colaDeLaApp(db).esperarVacia();
  });

  it("F10: el gancho y el tope del cierre se miden con las palabras del tramo nuevo, no con las del clip base", async () => {
    // Tramo 21–45 del bruto (base 20–40): su voz empieza con «amigos» 21,2–21,8, luego «hoy» 26–26,4 y «dinero» 33–33,6
    // (1,2; 6 y 13 del reloj base). Gancho de 1,1 s a x1,08: con esas palabras acaba en 6,4; con las del clip base («Hola
    // amigos») acabaría en 1,8 y el gráfico en 3 parecería libre. Queda tapado: va a 6,7 del reloj base = 5,7 del tramo.
    const { clip } = brutoYClip({ video: largo });
    const base = edicionHecha(clip);
    escribirJson(`ediciones/${base.id}/spec.json`, { ...specBase(), hook: { words: 3, dur: 1.1 }, graficos_clip: [{ tipo: "nota", t: 3, dur: 2, texto: "Ojo" }] });
    const r = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 21, fin_s: 45 }] });
    expect(r.status).toBe(202);
    expect(leerJsonDatos(`ediciones/${r.cuerpo.edicion_id}/spec.json`).graficos_clip.map((g: { t: number }) => g.t)).toEqual([5.7]);
    await colaDeLaApp(db).esperarVacia();
    // Tramo 22–45: la voz es «hoy» y «dinero» y el gancho acaba en 13,6. Con el cierre de serie (desde_el_final 5, dm_at
    // 1,6) el cierre puede ir en 13,6 − 1,4 − 1,6 = 10,6: el gráfico en 8 movido a 13,9 caería dentro y se quita, como haría el motor.
    const otro = edicionHecha(brutoYClip({ video: largo }).clip);
    escribirJson(`ediciones/${otro.id}/spec.json`, { ...specBase(), hook: { words: 3, dur: 1.1 }, graficos_clip: [{ tipo: "nota", t: 8, dur: 2, texto: "Ojo" }] });
    const b = await cambiar(otro.id, { cambios: [{ op: "recorte", inicio_s: 22, fin_s: 45 }] });
    expect(b.status).toBe(202);
    expect(leerJsonDatos(`ediciones/${b.cuerpo.edicion_id}/spec.json`).graficos_clip ?? []).toEqual([]);
    await colaDeLaApp(db).esperarVacia();
  });

  it("F10: los gráficos y el B-roll pasan al reloj del clip nuevo (como los cortes); lo que queda fuera del tramo se quita", async () => {
    const { clip } = brutoYClip({ video: largo });
    const graficos_clip = [{ tipo: "nota", t: 3, dur: 2, texto: "Ojo" }, { tipo: "nota", t: 10, dur: 2, texto: "Luego" }];
    const broll_clip = [{ t: 1, dur: 1.5, archivo: "assets/broll/broll_1.mp4", mov: "in" }, { t: 12, dur: 1.5, archivo: "assets/broll/broll_2.mp4", mov: "out" }];
    // Clip base 20–40 del bruto. Tramo 15–40: el reloj nuevo empieza 5 s antes, todo +5.
    const antes = edicionHecha(clip);
    escribirJson(`ediciones/${antes.id}/spec.json`, { ...specBase(), graficos_clip, broll_clip });
    const a = await cambiar(antes.id, { cambios: [{ op: "recorte", inicio_s: 15, fin_s: 40 }] });
    expect(a.status).toBe(202);
    const sa = leerJsonDatos(`ediciones/${a.cuerpo.edicion_id}/spec.json`);
    expect(sa.graficos_clip.map((g: { t: number }) => g.t)).toEqual([8, 15]);
    expect(sa.broll_clip.map((b: { t: number; archivo: string }) => [b.t, b.archivo])).toEqual([[6, "assets/broll/broll_1.mp4"], [17, "assets/broll/broll_2.mp4"]]);
    await colaDeLaApp(db).esperarVacia();
    // Tramo 22–45 (amplía por el final): todo −2; el B-roll del segundo 1 quedaría en −1, fuera del clip nuevo: se quita.
    const otro = edicionHecha(brutoYClip({ video: largo }).clip);
    escribirJson(`ediciones/${otro.id}/spec.json`, { ...specBase(), graficos_clip, broll_clip });
    const b = await cambiar(otro.id, { cambios: [{ op: "recorte", inicio_s: 22, fin_s: 45 }] });
    expect(b.status).toBe(202);
    const sb = leerJsonDatos(`ediciones/${b.cuerpo.edicion_id}/spec.json`);
    expect(sb.graficos_clip.map((g: { t: number }) => g.t)).toEqual([1, 8]);
    expect(sb.broll_clip.map((x: { t: number }) => x.t)).toEqual([10]);
    await colaDeLaApp(db).esperarVacia();
  });

  it("F10: los cortes y la velocidad pasan al reloj del clip nuevo; lo que queda fuera del tramo se pierde", async () => {
    const { clip } = brutoYClip({ video: largo });
    // Cortes en el reloj del clip original (0 = segundo 20 del bruto): 8–9 (bruto 28–29) y 18–19 (bruto 38–39).
    const base = edicionHecha(clip, { estadoJson: { cortes: [{ id: "c1", desde_clip: 8, hasta_clip: 9 }, { id: "c2", desde_clip: 18, hasta_clip: 19 }], recorte: { inicio_s: 20, fin_s: 40 }, velocidad: 1.2 } });
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 12, fin_s: 38.5 }] });
    expect(status).toBe(202);
    // Tramo 12–38,5: c1 → 16–17; c2 queda a medias (26–26,5 en el reloj nuevo); el tramo acaba en 26,5.
    expect(leerJsonDatos(`ediciones/${cuerpo.edicion_id}/estado.json`)).toMatchObject({ cortes: [{ id: "c1", desde_clip: 16, hasta_clip: 17 }, { id: "c2", desde_clip: 26, hasta_clip: 26.5 }], recorte: { inicio_s: 12, fin_s: 38.5 }, velocidad: 1.2 });
    expect(entradaDe(cuerpo.trabajo_id).opciones).toEqual({ cortes: [[16, 17], [26, 26.5]], velocidad: 1.2 });
    await colaDeLaApp(db).esperarVacia();
    expect(fila(cuerpo.edicion_id).estado).toBe("hecha");
  });

  it("F10: si falla el recorte del bruto, la edición queda fallida y el trabajo también", async () => {
    // El vídeo del bruto no se lee (la app no puede medirlo y se fía de los 120 s guardados): recortar da video_ilegible.
    const roto = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mclips-roto-")), "roto.mp4");
    fs.writeFileSync(roto, "esto no es un vídeo");
    const { clip } = brutoYClip({ video: roto });
    const base = edicionHecha(clip);
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 20, fin_s: 45 }] });
    expect(status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect(fila(cuerpo.edicion_id).estado).toBe("fallida");
    const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(cuerpo.trabajo_id) as { estado: string; resultado_json: string };
    expect(t.estado).toBe("fallido");
    expect(JSON.parse(t.resultado_json).codigo).toBe("video_ilegible");
  });

  it("F10: max_fin_s no pasa de lo que dura la IMAGEN del bruto (no el audio); un recorte más allá → 422", async () => {
    const { bruto, clip } = brutoYClip({ video: sordoAlFinal });
    db.prepare("UPDATE bruto SET duracion_s = 60 WHERE id = ?").run(bruto); // lo que guardó la app al importar (duración del archivo)
    const base = edicionHecha(clip, { estilo_id: estilo() });
    const { cuerpo } = await leer(base.id);
    expect(cuerpo.recorte.max_fin_s).toBeCloseTo(45, 1);
    const r = await cambiar(base.id, { cambios: [{ op: "recorte", inicio_s: 20, fin_s: 48 }] });
    expect(r.status).toBe(422);
    expect(r.cuerpo.error.motivos).toEqual([expect.objectContaining({ indice: 0, motivo: expect.stringMatching(/dentro del vídeo \(0 a 45/) })]);
    expect(cuantas()).toBe(1);
  });

  it("500 archivo_falta (en los dos idiomas) si el vídeo del clip original ya no está en el disco", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    fs.rmSync(path.join(datos, `clips/${clip}.mp4`));
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(status).toBe(500);
    expect(cuerpo.error).toMatchObject({ codigo: "archivo_falta", mensaje: expect.stringMatching(/vídeo/), mensaje_en: expect.stringMatching(/video/) });
    expect(cuantas()).toBe(1);
  });

  it("F10: sin el vídeo del bruto no se puede ampliar → 422 con motivo y nada encolado", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }, { op: "recorte", inicio_s: 15, fin_s: 40 }] });
    expect(status).toBe(422);
    expect(cuerpo.error.motivos).toEqual([{ indice: 1, motivo: expect.stringMatching(/vídeo original/), motivo_en: expect.stringMatching(/original video/) }]);
    expect(cuantas()).toBe(1);
  });

  it("F11: gancho, efectos propios, subtítulo y encuadre → la hija lleva las claves de réplica en su spec.json y se encola", async () => {
    const { clip } = brutoYClip();
    const e = estilo();
    const base = edicionHecha(clip, { estilo_id: e });
    const cambios = [
      { op: "poner", clave: "hook.words", valor: 4 },
      { op: "poner", clave: "audio.sfx", valor: "propios" },
      { op: "poner", clave: "audio.riser", valor: true },
      { op: "poner", clave: "transitions.intro", valor: "zoom_blur" },
      { op: "poner", clave: "look.caption.size", valor: 110 },
      { op: "poner", clave: "presenter.face_y", valor: 760 },
    ];
    const { status, cuerpo } = await cambiar(base.id, { cambios });
    expect(status, JSON.stringify(cuerpo)).toBe(202);
    const { edicion_id, trabajo_id } = cuerpo;
    expect(JSON.parse(fila(edicion_id).cambios_json as string)).toEqual(cambios);
    const spec = leerJsonDatos(`ediciones/${edicion_id}/spec.json`);
    expect(spec.hook).toEqual({ words: 4 });
    expect(spec.audio).toEqual({ ...SERIE.audio, sfx: "propios", riser: true });
    expect(spec.transitions).toEqual({ kinds: ["zoom_blur"], intro: "zoom_blur" });
    expect(spec.look).toEqual({ caption: { size: 110 } });
    expect(spec.presenter).toEqual({ ...SERIE.presenter, face: [SERIE.presenter.face[0], 760] });
    // Lo demás, como en la base.
    expect(spec.brand).toEqual(SERIE.brand);
    expect(spec.cta.keyword).toBe("GRATIS");
    expect(entradaDe(trabajo_id).entradas.spec).toBe(path.join(datos, "ediciones", edicion_id, "spec.json"));
    expect(fila(edicion_id)).toMatchObject({ trabajo_id, origen: "cambio_directo" });
    await colaDeLaApp(db).esperarVacia();
    expect(fila(edicion_id)).toMatchObject({ estado: "hecha" });
    const vista = (await leer(edicion_id)).cuerpo.editable;
    expect(vista).toMatchObject({ "hook.words": 4, "audio.sfx": "propios", "audio.riser": true, "transitions.intro": "zoom_blur", "transitions.kinds": ["zoom_blur"], "look.caption.size": 110, "presenter.face_y": 760 });
  });

  it("F11: fuera de los límites del motor o tocando sfx_gain → 422 y nada encolado", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "poner", clave: "hook.words", valor: 12 }, { op: "poner", clave: "audio.sfx_gain", valor: 1 }] });
    expect(status).toBe(422);
    expect(cuerpo.error.motivos.map((m: { indice: number }) => m.indice)).toEqual([0, 1]);
    expect(cuantas()).toBe(1);
  });

  it("sin cambios reales → 200 { sin_cambios: true } y no se crea nada", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const { status, cuerpo } = await cambiar(base.id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "GRATIS" }] });
    expect(status).toBe(200);
    expect(cuerpo).toEqual({ sin_cambios: true });
    expect(cuantas()).toBe(1);
  });

  it("422 cambio_invalido con un motivo por cambio (clave prohibida, palabra que no sale) y todo o nada", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const { status, cuerpo } = await cambiar(base.id, {
      cambios: [{ op: "poner", clave: "cta.keyword", valor: "OK" }, { op: "poner", clave: "brand.accent", valor: "#FF0000" }, { op: "anadir", clave: "captions.highlight", valores: ["inventada"] }],
    });
    expect(status).toBe(422);
    expect(cuerpo.error.motivos.map((m: { indice: number }) => m.indice)).toEqual([1, 2]);
    expect(cuantas()).toBe(1);
  });

  it("400 si cambios no es una lista; 404 si la edición no existe", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    expect((await cambiar(base.id, { cambios: "quita" })).status).toBe(400);
    expect((await cambiar(base.id, {})).status).toBe(400);
    expect((await cambiar("NOEXISTE", { cambios: [] })).status).toBe(404);
  });

  it("409 edicion_en_curso si el clip ya tiene una edición en cola; 409 sin_segmentos si falta el montaje", async () => {
    const { clip } = brutoYClip();
    const base = edicionHecha(clip);
    const r1 = await cambiar(base.id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "UNO" }] });
    expect(r1.status).toBe(202);
    const r2 = await cambiar(base.id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "DOS" }] });
    expect(r2.status).toBe(409);
    expect(r2.cuerpo.error).toMatchObject({ codigo: "edicion_en_curso", trabajo_id: r1.cuerpo.trabajo_id });
    await colaDeLaApp(db).esperarVacia();
    const sin = edicionHecha(clip, { segmentos: null });
    const r3 = await cambiar(sin.id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "TRES" }] });
    expect(r3.status).toBe(409);
    expect(r3.cuerpo.error.codigo).toBe("sin_segmentos");
  });

  it("409 sin_segmentos si la edición base se montó sobre un clip ya editado (otro reloj)", async () => {
    const { clip } = brutoYClip();
    const primera = edicionHecha(clip);
    const sobreEditado = edicionHecha(clip, { dominioClip: primera.editado });
    const r = await cambiar(sobreEditado.id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "OTRA" }] });
    expect(r.status).toBe(409);
    expect(r.cuerpo.error.codigo).toBe("sin_segmentos");
  });

  it("de punta a punta: editar con un estilo y luego cambiar la palabra sobre lo que dejó el motor", async () => {
    const { clip } = brutoYClip();
    const e = estilo();
    const r = await editar.POST(peticion("POST", `/api/clips/${clip}/editar`, { cookie, cuerpo: { estilo_id: e, palabra: "GRATIS" } }), params({ id: clip }));
    expect(r.status).toBe(202);
    const { edicion_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    expect(fila(edicion_id).estado).toBe("hecha");
    const g = await leer(edicion_id);
    // La duración del Reel sale del montaje que dejó el motor (tramos de voz / velocidad).
    const seg = leerJsonDatos(`trabajos/${fila(edicion_id).trabajo_id}/salida/proyecto/segments.json`) as { speed: number; segments: [number, number][] };
    const esperada = seg.segments.reduce((s, [a, b]) => s + b - a, 0) / seg.speed;
    expect(esperada).toBeGreaterThan(2);
    expect(g.cuerpo.duracion_reel_s).toBeCloseTo(esperada, 2);
    const c = await cambiar(edicion_id, { cambios: [{ op: "poner", clave: "cta.keyword", valor: "CURSO" }] });
    expect(c.status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect(fila(c.cuerpo.edicion_id)).toMatchObject({ estado: "hecha", padre_id: edicion_id, numero: 2 });
  });
});

describe("anadir_apoyo por /cambios (23-dic)", () => {
  const anadir = (o: object) => ({ op: "anadir_apoyo", dur_s: 1.5, ...o });
  function preparar(spec: object = {}) {
    const { clip, bruto } = brutoYClip({ video: largo });
    const e = edicionHecha(clip);
    escribirJson(`ediciones/${e.id}/spec.json`, { ...specBase(), ...spec });
    return { id: e.id, bruto };
  }
  const mandar = async (id: string, cambios: unknown[]) => {
    const r = await cambiosRuta.POST(peticion("POST", `/api/ediciones/${id}/cambios`, { cookie, cuerpo: { cambios } }), params({ id }));
    return { status: r.status, cuerpo: await r.json() };
  };

  it("stock: solo si ese vídeo ya está en la caché", async () => {
    const { id } = preparar();
    const c = anadir({ t_s: 5, stock: "pixabay:77" });
    const sin = await mandar(id, [c]);
    expect(sin.status).toBe(422);
    expect(sin.cuerpo.error.motivos[0].motivo).toContain("no está bajado");
    ponerArchivo("broll/pixabay/77.mp4", muestra);
    const con = await mandar(id, [c]);
    expect(con.status, JSON.stringify(con.cuerpo)).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    const [p] = leerJsonDatos(`ediciones/${con.cuerpo.edicion_id}/spec.json`).broll_clip;
    expect(p).toMatchObject({ t: 6, stock: "pixabay:77", desde: 0.5 });
    expect(fs.existsSync(p.origen)).toBe(true);
  });

  it("en el gancho, en el cierre o sobre un gráfico lleno: 422 con el sitio libre; cuenta el gancho del mismo lote", async () => {
    const { id, bruto } = preparar({ hook: undefined, graficos_clip: [{ tipo: "golpe", palabra: "YA", t: 7, dur: 2 }] });
    const en = (t_s: number, antes: unknown[] = []) => mandar(id, [...antes, anadir({ t_s, bruto_id: bruto, desde_s: 1 })]);
    for (const [r, por_que, indice] of [
      [await en(6.5), "gráfico a pantalla completa", 0],
      [await en(13), "cierre", 0],
      [await en(2, [{ op: "poner", clave: "hook.dur", valor: 3 }]), "gancho", 1],
    ] as const) {
      expect(r.status, por_que).toBe(422);
      expect(r.cuerpo.error.motivos).toHaveLength(1);
      expect(r.cuerpo.error.motivos[0]).toMatchObject({ indice, motivo: expect.stringContaining(por_que) });
      expect(r.cuerpo.error.motivos[0].motivo).toContain("Huecos libres: de ");
    }
  });
});

describe("objetos 3D, imágenes y quitar gráficos (diseño 2026-12-23, trozo 3)", () => {
  const conLogo = () => {
    const logo = ponerArchivo("marca/logo-x.limpio.png", videoDePrueba(["-f", "lavfi", "-i", "color=c=red:s=300x100", "-frames:v", "1"], { extension: "png" }));
    fijarLogo(db, ids.marca_id, logo);
  };
  const specDe = (id: string) => leerJsonDatos(`ediciones/${id}/spec.json`);

  it("GET enseña los gráficos con su id, sus segundos y lo que se dice, y las imágenes que hay, sin rutas", async () => {
    conLogo();
    const ed = edicionHecha(brutoYClip().clip);
    escribirJson(`ediciones/${ed.id}/spec.json`, { ...specBase(), graficos_clip: [{ tipo: "nota", t: 6, dur: 2, texto: "Ojo" }] });
    const { cuerpo } = await leer(ed.id);
    expect(cuerpo.graficos).toEqual([{ id: "g1", desde_reel: 5, hasta_reel: 7, tipo: "nota", texto: "Ojo", dice: "hoy" }]);
    expect(cuerpo.imagenes).toEqual([{ id: "logo", nombre: "Logo de la marca", de: "Mi marca" }]);
    expect(JSON.stringify(cuerpo)).not.toContain(datos);
  });

  it("añade el logo y quita la nota: la hija lo copia a su carpeta y el motor lo recibe; una nieta lo reutiliza", async () => {
    conLogo();
    const ed = edicionHecha(brutoYClip().clip);
    escribirJson(`ediciones/${ed.id}/spec.json`, { ...specBase(), graficos_clip: [{ tipo: "nota", t: 6, dur: 2, texto: "Ojo" }] });
    const r = await cambiar(ed.id, { cambios: [{ op: "quitar_grafico", id: "g1" }, { op: "anadir_imagen", t_s: 5, dur_s: 2, imagen: "logo", texto: "Marca" }] });
    expect(r.status, JSON.stringify(r.cuerpo)).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect(fila(r.cuerpo.edicion_id).estado).toBe("hecha");
    const [g] = specDe(r.cuerpo.edicion_id).graficos_clip;
    const copia = path.join(datos, "ediciones", r.cuerpo.edicion_id, "imagenes", "imagen_0.png");
    expect(g).toEqual({ id: "g2", tipo: "imagen", imagen: "logo", t: 6, dur: 2, texto: "Marca", archivo: "assets/imagenes/imagen_0.png", origen: copia });
    expect(fs.existsSync(copia)).toBe(true);

    fijarLogo(db, ids.marca_id, null);
    const n = await cambiar(r.cuerpo.edicion_id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }] });
    expect(n.status, JSON.stringify(n.cuerpo)).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect(specDe(n.cuerpo.edicion_id).graficos_clip).toEqual([g]);
  });

  it("422 con motivo y segundos libres si choca con el gancho, el cierre, otro gráfico o un vídeo de apoyo; no crea nada", async () => {
    conLogo();
    const ed = edicionHecha(brutoYClip().clip, { velocidad: 1 });
    // Reel de 15 s: gancho 0,5–2,5; nota 5–7; apoyo 8–9,5; cierre 5 s antes del final de la voz (10 s).
    escribirJson(`ediciones/${ed.id}/spec.json`, {
      ...specBase(), hook: { words: 3, dur: 2 }, graficos_clip: [{ tipo: "nota", t: 6, dur: 2, texto: "Ojo" }],
      broll_clip: [{ t: 9, dur: 1.5, archivo: "assets/broll/broll_0.mp4", origen: "/x/broll_0.mp4" }],
    });
    const antes = cuantas();
    for (const [t_s, porque] of [[1, /gancho \(hasta el 2,5 s\)/], [6, /otro gráfico \(g1, 5–7 s\)/], [7.4, /vídeo de apoyo \(b0, 8–9,5 s\)/], [11, /cierre/]] as const) {
      const r = await cambiar(ed.id, { cambios: [{ op: "poner", clave: "captions.max_words", valor: 2 }, { op: "anadir_imagen", t_s, dur_s: 1.2, imagen: "logo" }] });
      expect(r.status, String(t_s)).toBe(422);
      expect(r.cuerpo.error.motivos).toHaveLength(1);
      expect(r.cuerpo.error.motivos[0]).toMatchObject({ indice: 1, motivo: expect.stringMatching(porque) });
      expect(r.cuerpo.error.motivos[0].motivo).toMatch(/Segundos libres: 2,5–4,7/);
    }
    expect(cuantas()).toBe(antes);
    const bien = await cambiar(ed.id, { cambios: [{ op: "anadir_imagen", t_s: 2.6, dur_s: 2, imagen: "logo" }] });
    expect(bien.status, JSON.stringify(bien.cuerpo)).toBe(202);
    await colaDeLaApp(db).esperarVacia();
  });
});
