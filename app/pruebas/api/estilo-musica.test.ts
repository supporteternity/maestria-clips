// Mejoras 19-dic (música, decisión 5 del dueño): cada estilo guarda la canción del reel original (solo el nombre) y la
// pista de Mi marca → Música que usa al editar. PUT /api/estilos/:id/musica la elige («Sin música» = null, que también
// quita la música que traiga su spec); GET /api/estilos la enseña; subir una pista con el nombre de la canción la asigna sola.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import * as musicaEstilo from "@/app/api/estilos/[id]/musica/route";
import * as musica from "@/app/api/marca/musica/route";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let MP3: Buffer;
const T = "2026-12-01T00:00:00Z";

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-estilo-musica-"));
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", path.join(dir, "a.mp3")]);
  MP3 = fs.readFileSync(path.join(dir, "a.mp3"));
});
beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function estilo(cancion: string | null = null, spec: Record<string, unknown> = { captions: { style: "pop" } }): string {
  const id = nuevoId();
  fs.mkdirSync(path.join(datos, `estilos/${id}`), { recursive: true });
  fs.writeFileSync(path.join(datos, `estilos/${id}/spec.json`), JSON.stringify(spec));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, cancion_original) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?, ?)").run(id, ids.marca_id, ids.persona_id, `E ${id}`, `estilos/${id}`, T, T, cancion);
  return id;
}
function pista(nombre = "Lo-fi"): string {
  const id = nuevoId();
  db.prepare("INSERT INTO pista_musica (id, marca_id, persona_id, nombre, ruta, duracion_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 6, ?, ?)").run(id, ids.marca_id, ids.persona_id, nombre, `marca/musica/${id}.mp3`, T, T);
  return id;
}
const elegir = (id: string, pista_id: unknown) => musicaEstilo.PUT(peticion("PUT", `/api/estilos/${id}/musica`, { cookie, cuerpo: { pista_id } }), params({ id }));
const fila = (id: string) => db.prepare("SELECT pista_id, cancion_original FROM estilo WHERE id = ?").get(id) as { pista_id: string | null; cancion_original: string | null };
const subir = (nombre: string) => {
  const form = new FormData();
  form.set("archivo", new File([new Uint8Array(MP3)], nombre));
  return musica.POST(new Request("http://127.0.0.1:3000/api/marca/musica", { method: "POST", headers: { cookie }, body: form }));
};

describe("PUT /api/estilos/:id/musica", () => {
  it("guarda la pista elegida y GET /api/estilos la enseña con la canción del original", async () => {
    const e = estilo("Flowers — Miley Cyrus"), p = pista();
    const r = await elegir(e, p);
    expect(r.status, await r.clone().text()).toBe(200);
    expect((await r.json()).pista_id).toBe(p);
    expect(fila(e).pista_id).toBe(p);
    const lista = (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos as { id: string; pista_id: string | null; cancion_original: string | null }[];
    expect(lista.find((x) => x.id === e)).toMatchObject({ pista_id: p, cancion_original: "Flowers — Miley Cyrus" });
  });

  it("Fase 7 · R3: GET /api/estilos da el ritmo del original (audio.musica.bpm del spec) o null", async () => {
    const con = estilo(null, { audio: { musica: { bpm: 124.5, energia: "alta" } } }), sin = estilo(), raro = estilo(null, { audio: { musica: { bpm: "120" } } });
    const lista = (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos as { id: string; bpm_original: number | null }[];
    expect(lista.find((x) => x.id === con)?.bpm_original).toBe(124.5);
    expect(lista.find((x) => x.id === sin)?.bpm_original).toBeNull();
    expect(lista.find((x) => x.id === raro)?.bpm_original).toBeNull();
  });

  it("Front fácil · S2: GET /api/estilos da la energía de la música del original (audio.musica.energia del spec) o null", async () => {
    const con = estilo(null, { audio: { musica: { bpm: 124.5, energia: "alta" } } }), sin = estilo(), raro = estilo(null, { audio: { musica: { energia: 3 } } });
    const lista = (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos as { id: string; energia_original: string | null }[];
    expect(lista.find((x) => x.id === con)?.energia_original).toBe("alta");
    expect(lista.find((x) => x.id === sin)?.energia_original).toBeNull();
    expect(lista.find((x) => x.id === raro)?.energia_original).toBeNull();
  });

  it("«Sin música» (null) borra la elección y la música que traiga el spec del estilo", async () => {
    const p = pista();
    const e = estilo(null, { captions: { style: "pop" }, music: { pista: p, src: "assets/music.m4a", bed: 0.2 } });
    // Sin elección propia, la lista enseña la pista del spec (p. ej. un estilo guardado desde una edición).
    let lista = (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos as { id: string; pista_id: string | null }[];
    expect(lista.find((x) => x.id === e)?.pista_id).toBe(p);
    expect((await elegir(e, null)).status).toBe(200);
    expect(fila(e).pista_id).toBeNull();
    expect(JSON.parse(fs.readFileSync(path.join(datos, `estilos/${e}/spec.json`), "utf8"))).toEqual({ captions: { style: "pop" } });
    lista = (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos;
    expect(lista.find((x) => x.id === e)?.pista_id).toBeNull();
  });

  it("una pista que no existe (o borrada) da 400 en el campo pista_id; un estilo que no existe, 404", async () => {
    const e = estilo(), p = pista();
    db.prepare("UPDATE pista_musica SET eliminado_en = ? WHERE id = ?").run(T, p);
    const r = await elegir(e, p);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "pista_id" });
    expect((await elegir(e, 5)).status).toBe(400);
    expect((await elegir("NOEXISTE", null)).status).toBe(404);
  });

  it("L5: sin el campo pista_id da 400 y no toca la música del spec; un estilo del central da 409", async () => {
    const p = pista();
    const spec = { captions: { style: "pop" }, music: { pista: p, src: "assets/music.m4a", bed: 0.2 } };
    const e = estilo(null, spec);
    const r = await musicaEstilo.PUT(peticion("PUT", `/api/estilos/${e}/musica`, { cookie, cuerpo: {} }), params({ id: e }));
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "pista_id" });
    expect(JSON.parse(fs.readFileSync(path.join(datos, `estilos/${e}/spec.json`), "utf8"))).toEqual(spec);
    const central = estilo(null, spec);
    db.prepare("UPDATE estilo SET origen = 'central' WHERE id = ?").run(central);
    const c = await elegir(central, null);
    expect(c.status).toBe(409);
    expect((await c.json()).error.codigo).toBe("estilo_del_central");
    expect(JSON.parse(fs.readFileSync(path.join(datos, `estilos/${central}/spec.json`), "utf8"))).toEqual(spec);
  });
});

describe("subir una pista con el nombre de la canción del original", () => {
  it("se asigna sola a los estilos sin pista cuya canción se llama igual (sin mayúsculas ni acentos)", async () => {
    const conArtista = estilo("Canción Bonita — Artista"), soloTitulo = estilo("cancion bonita"), otra = estilo("Otra cosa");
    const yaElegida = estilo("Canción bonita");
    const previa = pista("Previa");
    db.prepare("UPDATE estilo SET pista_id = ? WHERE id = ?").run(previa, yaElegida);
    const r = await subir("CANCIÓN BONITA.mp3");
    expect(r.status).toBe(201);
    const { id } = await r.json();
    expect(fila(conArtista).pista_id).toBe(id);
    expect(fila(soloTitulo).pista_id).toBe(id);
    expect(fila(otra).pista_id).toBeNull();
    expect(fila(yaElegida).pista_id).toBe(previa);
  });
});
