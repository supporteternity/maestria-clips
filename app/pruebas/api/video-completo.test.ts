// Mejoras 19-dic (flujo de vídeo): «Vídeo completo» (un clip 0→duración sin el mínimo de habla) y borrar el vídeo original.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { videoDePrueba } from "../video-prueba";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as brutos from "@/app/api/brutos/route";
import * as unBruto from "@/app/api/brutos/[id]/route";
import * as recortar from "@/app/api/brutos/[id]/recortar/route";
import * as clips from "@/app/api/clips/route";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let corto: string;

beforeAll(() => {
  corto = videoDePrueba(["-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "12", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]);
}, 60_000);

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

async function brutoTranscrito(): Promise<{ id: string; ruta: string }> {
  const b = (await (await brutos.POST(peticion("POST", "/api/brutos", { cookie, cuerpo: { archivo: corto } }))).json()).bruto;
  const rel = `brutos/${b.id}/transcripcion.json`;
  // Solo dos palabras: el recorte normal pide 15 s de habla; el vídeo completo no.
  fs.writeFileSync(path.join(datos, rel), JSON.stringify({ idioma: "es", texto: "hola mundo", palabras: [{ texto: "hola", inicio: 1, fin: 1.4 }, { texto: "mundo", inicio: 1.5, fin: 2 }] }));
  db.prepare("UPDATE bruto SET transcripcion_ruta = ? WHERE id = ?").run(rel, b.id);
  return b;
}

const pedirCompleto = (id: string) => recortar.POST(peticion("POST", `/api/brutos/${id}/recortar`, { cookie, cuerpo: { completo: true } }), params({ id }));

describe("vídeo completo", () => {
  it("crea un solo clip 0→duración sin puntuar y no borra los clips que ya había", async () => {
    const b = await brutoTranscrito();
    const t = "2026-12-01T00:00:00Z";
    const previo = nuevoId();
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, id, 1, 5, 50, ruta, ?, ? FROM bruto WHERE id = ?").run(previo, t, t, b.id);
    const r = await pedirCompleto(b.id);
    expect(r.status, await r.clone().text()).toBe(202);
    const { trabajo_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    const tr = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
    expect(tr.estado, tr.resultado_json).toBe("hecho");
    const vivos = db.prepare("SELECT id, inicio_s, fin_s, puntuacion FROM clip WHERE bruto_id = ? AND eliminado_en IS NULL ORDER BY creado_en").all(b.id) as { id: string; inicio_s: number; fin_s: number; puntuacion: number | null }[];
    expect(vivos).toHaveLength(2);
    expect(vivos[0].id).toBe(previo);
    expect(vivos[1]).toMatchObject({ inicio_s: 0, puntuacion: null });
    expect(vivos[1].fin_s).toBeGreaterThan(11);
    expect(JSON.parse(tr.resultado_json).datos.clip_id).toBe(vivos[1].id);
  }, 60_000);

  it("con más de 90 s (o sin transcribir) no se encola nada y lo dice", async () => {
    const b = await brutoTranscrito();
    db.prepare("UPDATE bruto SET duracion_s = 120 WHERE id = ?").run(b.id);
    const r = await pedirCompleto(b.id);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("demasiado_largo");
    db.prepare("UPDATE bruto SET duracion_s = 12, transcripcion_ruta = NULL WHERE id = ?").run(b.id);
    expect((await pedirCompleto(b.id)).status).toBe(409);
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'recortar'").get() as { n: number }).n).toBe(0);
  });
});

describe("DELETE /api/brutos/:id", () => {
  const borrar = (id: string) => unBruto.DELETE(peticion("DELETE", `/api/brutos/${id}`, { cookie }), params({ id }));

  it("borra solo el original: el bruto sale de la lista y su archivo del disco; la transcripción y los clips se quedan", async () => {
    const b = await brutoTranscrito();
    const t = "2026-12-01T00:00:00Z";
    const clipRuta = `brutos/${b.id}/clip.mp4`;
    fs.copyFileSync(corto, path.join(datos, clipRuta));
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, id, 1, 5, 50, ?, ?, ? FROM bruto WHERE id = ?").run(nuevoId(), clipRuta, t, t, b.id);
    const r = await borrar(b.id);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(fs.existsSync(path.join(datos, b.ruta))).toBe(false);
    expect(fs.existsSync(path.join(datos, `brutos/${b.id}/transcripcion.json`))).toBe(true);
    expect(fs.existsSync(path.join(datos, clipRuta))).toBe(true);
    expect((await (await brutos.GET(peticion("GET", "/api/brutos", { cookie }))).json()).brutos).toHaveLength(0);
    expect((await (await clips.GET(peticion("GET", "/api/clips", { cookie }))).json()).clips).toHaveLength(1);
    expect((await borrar(b.id)).status).toBe(404);
  });

  it("no borra un vídeo con un trabajo suyo en cola o en curso (409)", async () => {
    const b = await brutoTranscrito();
    const t = "2026-12-01T00:00:00Z";
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, 'recortar', 1, 'en_curso', ?, ?, ? FROM bruto WHERE id = ?").run(nuevoId(), JSON.stringify({ dominio: { bruto_id: b.id } }), t, t, b.id);
    const r = await borrar(b.id);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("bruto_ocupado");
    expect(fs.existsSync(path.join(datos, b.ruta))).toBe(true);
  });

  // M7 (auditoría 21-dic): «ampliar ±10 s» (F10) recorta del original, pero su dominio solo lleva clip_id.
  it("no borra un vídeo del que recorta una edición ampliada en cola (409), ni por la ruta ni por el clip", async () => {
    const b = await brutoTranscrito();
    const t = "2026-12-01T00:00:00Z";
    const clip_id = nuevoId();
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, id, 0, 5, ?, ? FROM bruto WHERE id = ?").run(clip_id, t, t, b.id);
    const video = path.join(datos, b.ruta);
    const conRecorte = (v: string) => JSON.stringify({ entradas: { transcripcion: "x" }, opciones: {}, dominio: { clip_id }, recortar: { entradas: { video: v, transcripcion: "x" }, opciones: {}, guardar_en: "x" } });
    const trabajo = nuevoId();
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, 'reelkit', 1, 'en_cola', ?, ?, ? FROM bruto WHERE id = ?").run(trabajo, conRecorte(video), t, t, b.id);
    const r = await borrar(b.id);
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("bruto_ocupado");
    // La misma edición con la ruta escrita de otra forma: la reconoce por su clip.
    db.prepare("UPDATE trabajo SET entrada_json = ? WHERE id = ?").run(conRecorte(`${datos}/./${b.ruta}`), trabajo);
    expect((await borrar(b.id)).status).toBe(409);
    expect(fs.existsSync(video)).toBe(true);
    // Una edición normal del clip (sin recortar del original) no lo bloquea.
    db.prepare("UPDATE trabajo SET entrada_json = ? WHERE id = ?").run(JSON.stringify({ entradas: { video: "clip.mp4" }, dominio: { clip_id } }), trabajo);
    expect((await borrar(b.id)).status).toBe(200);
  });
});
