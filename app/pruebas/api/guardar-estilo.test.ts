// Mejoras 19-dic: «Guardar como estilo» (POST /api/ediciones/:id/guardar-estilo) copia el spec de una edición hecha a un estilo nuevo.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as guardar from "@/app/api/ediciones/[id]/guardar-estilo/route";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

const escribir = (rel: string, contenido: string) => {
  fs.mkdirSync(path.dirname(path.join(datos, rel)), { recursive: true });
  fs.writeFileSync(path.join(datos, rel), contenido);
};

const SPEC_EDICION = {
  brand: { accent: "#123456" },
  captions: { style: "pop", highlight: ["dinero"] },
  transitions: { tipo: "zoom" },
  hook: { texto: "Nadie te cuenta esto", objeto: "moneda", archivo: "assets/3d/obj3d_99.webm", origen: "/x/3d/obj3d_99.webm" },
  graficos: { cada_s: 6 },
  graficos_clip: [{ t: 1, tipo: "dato" }],
  broll: { fuentes: ["stock"] },
  broll_clip: [{ t: 2, dur: 1, archivo: "assets/broll/broll_0.mp4" }],
  music: { pista: "P1", src: "assets/music.m4a", bed: 0.2 },
};

/** Estilo de origen (con muestra y transcripción), un clip editado con su vídeo y una edición con el spec de arriba. */
function edicion(estado: "hecha" | "en_cola" = "hecha"): string {
  const estilo = nuevoId(), clip = nuevoId(), bruto = nuevoId(), ed = nuevoId();
  escribir(`estilos/${estilo}/spec.json`, JSON.stringify({ captions: { style: "simple" } }));
  escribir(`estilos/${estilo}/muestra.mp4`, "muestra");
  escribir(`estilos/${estilo}/transcripcion.json`, JSON.stringify({ palabras: [] }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, validado_en, carpeta_menu, creado_en, actualizado_en) VALUES (?, ?, ?, 'Viral rojo', ?, 'reelkit', 'validado', ?, 'Motion', ?, ?)").run(estilo, ids.marca_id, ids.persona_id, `estilos/${estilo}`, T, T, T);
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, T, T);
  escribir(`clips/${clip}.mp4`, "video editado");
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 10, ?, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, `clips/${clip}.mp4`, T, T);
  escribir(`ediciones/${ed}/spec.json`, JSON.stringify(SPEC_EDICION));
  db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, numero, estilo_id, carpeta, origen, clip_id, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 1, ?, ?, 'estilo', ?, ?, ?, ?)").run(
    ed, ids.marca_id, ids.persona_id, clip, estilo, `ediciones/${ed}`, estado === "hecha" ? clip : null, estado, T, T,
  );
  return ed;
}

const pedir = (id: string, cuerpo: unknown = {}) => guardar.POST(peticion("POST", `/api/ediciones/${id}/guardar-estilo`, { cookie, cuerpo }), params({ id }));

describe("POST /api/ediciones/:id/guardar-estilo", () => {
  it("crea un estilo nuevo, ya validado, con todo el spec de la edición (sin lo que es solo de ese clip) y su vídeo de prueba", async () => {
    const r = await pedir(edicion());
    expect(r.status, await r.clone().text()).toBe(201);
    const { estilo } = await r.json();
    expect(estilo).toMatchObject({ nombre: "Viral rojo (copia de edición)", estado: "validado" });
    const fila = db.prepare("SELECT carpeta, carpeta_menu, motor FROM estilo WHERE id = ?").get(estilo.id) as { carpeta: string; carpeta_menu: string; motor: string };
    expect(fila).toMatchObject({ carpeta_menu: "Motion", motor: "reelkit" });
    const dir = path.join(datos, fila.carpeta);
    const spec = JSON.parse(fs.readFileSync(path.join(dir, "spec.json"), "utf8"));
    const { graficos_clip: _g, broll_clip: _b, ...resto } = SPEC_EDICION;
    expect(spec).toEqual({ ...resto, hook: { texto: "Nadie te cuenta esto", objeto: "moneda" } });
    expect(fs.readFileSync(path.join(dir, "muestra.mp4"), "utf8")).toBe("muestra");
    expect(fs.existsSync(path.join(dir, "transcripcion.json"))).toBe(true);
    expect(fs.readFileSync(path.join(dir, "prueba.mp4"), "utf8")).toBe("video editado");
  });

  it("con nombre propio; el nombre repetido da 409 y una edición sin terminar, 409", async () => {
    const ed = edicion();
    expect((await pedir(ed, { nombre: "  Mi favorito " })).status).toBe(201);
    expect((db.prepare("SELECT COUNT(*) n FROM estilo WHERE nombre = 'Mi favorito'").get() as { n: number }).n).toBe(1);
    const otra = await pedir(ed, { nombre: "mi FAVORITO" });
    expect(otra.status).toBe(409);
    expect((await otra.json()).error.codigo).toBe("nombre_repetido");
    const r = await pedir(edicion("en_cola"));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("edicion_no_hecha");
    expect((await pedir("NOEXISTE")).status).toBe(404);
  });
});
