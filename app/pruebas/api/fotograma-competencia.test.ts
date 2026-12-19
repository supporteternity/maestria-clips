// Competencia visual (diseño 2026-12-18, plan T3): GET /api/videos-competencia/:id/fotograma sirve el JPG que dejó la
// búsqueda en datos/posteres/competencia-<id>.jpg. Nunca saca un fotograma en la petición: ffmpeg no se llama.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as fotograma from "@/app/api/videos-competencia/[id]/fotograma/route";
import { fijarEjecutorPosteres } from "@/lib/posteres";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let llamadasFfmpeg: number;
const T = "2026-12-01T00:00:00Z";
const JPG = Buffer.from("JPG-FALSO");

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  llamadasFfmpeg = 0;
  fijarEjecutorPosteres(async () => {
    llamadasFfmpeg++;
    return { codigo: 1, salida: "" };
  });
});

afterEach(() => fijarEjecutorPosteres(null));

function video(opciones: { marca_id?: string; origen?: "video" | "imagen" | null; jpg?: boolean; eliminado?: boolean } = {}): string {
  const marca_id = opciones.marca_id ?? ids.marca_id;
  const cuenta = nuevoId(), id = nuevoId();
  db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', ?, ?, ?)").run(
    cuenta, marca_id, ids.persona_id, `rival_${cuenta.slice(-6).toLowerCase()}`, T, T,
  );
  db.prepare(
    "INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, fotograma_origen, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, marca_id, ids.persona_id, cuenta, `https://www.instagram.com/reel/${id}/`, opciones.origen === undefined ? "video" : opciones.origen, T, T, opciones.eliminado ? T : null);
  if (opciones.jpg !== false) {
    const abs = path.join(datos, "posteres", `competencia-${id}.jpg`);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, JPG);
  }
  return id;
}

function otraMarca(): string {
  const otra = nuevoId();
  db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
  return otra;
}

const pedir = (id: string, conCookie = true) =>
  fotograma.GET(peticion("GET", `/api/videos-competencia/${encodeURIComponent(id)}/fotograma`, conCookie ? { cookie } : {}), params({ id }));

describe("GET /api/videos-competencia/:id/fotograma", () => {
  it("con el JPG guardado responde 200 image/jpeg con sus bytes y sin llamar a ffmpeg", async () => {
    const r = await pedir(video());
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await r.arrayBuffer()).equals(JPG)).toBe(true);
    expect(llamadasFfmpeg).toBe(0);
  });

  it("también sirve la portada de reserva (origen imagen)", async () => {
    expect((await pedir(video({ origen: "imagen" }))).status).toBe(200);
  });

  it("sin el archivo → 404 no_encontrado (y no lo saca en la petición)", async () => {
    const r = await pedir(video({ jpg: false }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("no_encontrado");
    expect(llamadasFfmpeg).toBe(0);
  });

  it("sin fotograma_origen → 404 aunque haya un archivo", async () => {
    expect((await pedir(video({ origen: null }))).status).toBe(404);
  });

  it("vídeo de otra marca → 404", async () => {
    const r = await pedir(video({ marca_id: otraMarca() }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("no_encontrado");
  });

  it("vídeo borrado → 404", async () => {
    expect((await pedir(video({ eliminado: true }))).status).toBe(404);
  });

  it("id con ../ → 404", async () => {
    video();
    for (const id of ["../competencia-x", "..%2F..%2Fsecreto", "a/../../b"]) {
      expect((await pedir(id)).status).toBe(404);
    }
  });

  it("id inexistente → 404", async () => {
    expect((await pedir(nuevoId())).status).toBe(404);
  });

  it("sin sesión → 401", async () => {
    expect((await pedir(video(), false)).status).toBe(401);
  });
});
