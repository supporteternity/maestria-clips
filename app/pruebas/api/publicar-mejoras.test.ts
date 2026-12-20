// Mejoras de la plataforma (diseño 2026-12-19 §Publicar): último tipo por cuenta, enlace y vistas en recientes, y
// ubicación sin coordenadas (solo ciudad y país): se publica sin escribir GPS.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as ruta from "@/app/api/publicaciones/route";
import { nuevoId } from "@/lib/ulid";
import { guardarClave } from "@/lib/conexiones";
import { prepararPublicacion, publicar, listarPublicaciones } from "@/lib/publicaciones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = {
    marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id,
    persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id,
  };
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES ('C1', ?, ?, 'instagram', 'maestria', 'Z1', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
  guardarClave(db, ids, "zernio", "clave-falsa-de-prueba-0000");
});

function crearVersion(): string {
  const [bruto, clip, v] = [nuevoId(), nuevoId(), nuevoId()];
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 2, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, T, T);
  fs.mkdirSync(path.join(datos, "versiones"), { recursive: true });
  fs.writeFileSync(path.join(datos, `versiones/${v}.mp4`), "no es un vídeo"); // sin GPS no se toca: basta un archivo
  db.prepare(
    "INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 'Texto', ?, ?, 1, ?, ?)",
  ).run(v, ids.marca_id, ids.persona_id, clip, `h-${v}`, `versiones/${v}.mp4`, T, T);
  return v;
}

const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });
const zernio = () =>
  fetchFalso((metodo, url) => {
    if (url.pathname === "/api/v1/media/presign") return grabada(200, { uploadUrl: "https://almacen.invalid/sube", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
    if (metodo === "PUT") return grabada(200, null);
    if (url.pathname === "/api/v1/posts") return grabada(201, { post: { _id: "P1", status: "published", platforms: [{ platform: "instagram", status: "published", platformPostUrl: "https://www.instagram.com/reel/ABC/" }] } });
    return grabada(404, {});
  });

const publicarVersion = (tipo: "trial" | "normal") =>
  publicar(db, ids, prepararPublicacion(db, ids.marca_id, { version_id: crearVersion(), cuenta_social_id: "C1", tipo }), { fetch: zernio().fetch, simular: false });

describe("Publicar: último tipo de la cuenta", () => {
  it("al publicar se guarda en la cuenta y GET /api/publicaciones lo da por cuenta", async () => {
    const vacio = await (await ruta.GET(peticion("GET", "/api/publicaciones", { cookie }))).json();
    expect(vacio.ultimos_tipos).toEqual({});
    await publicarVersion("normal");
    expect((db.prepare("SELECT ultimo_tipo FROM cuenta_social WHERE id = 'C1'").get() as { ultimo_tipo: string }).ultimo_tipo).toBe("normal");
    const r = await (await ruta.GET(peticion("GET", "/api/publicaciones", { cookie }))).json();
    expect(r.ultimos_tipos).toEqual({ C1: "normal" });
  });
});

describe("Publicar: recientes con enlace y vistas", () => {
  it("guarda el enlace del post que da Zernio y la lista trae el enlace y las vistas de la última métrica", async () => {
    const hecha = await publicarVersion("trial");
    expect(hecha.url).toBe("https://www.instagram.com/reel/ABC/");
    const m = (leida: string, vistas: number | null) =>
      db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, hecha.id, leida, vistas, T, T);
    expect(listarPublicaciones(db, ids.marca_id)[0]).toMatchObject({ url: "https://www.instagram.com/reel/ABC/", vistas: null });
    m("2026-12-02T00:00:00Z", 120);
    m("2026-12-03T00:00:00Z", 450);
    expect(listarPublicaciones(db, ids.marca_id)[0]).toMatchObject({ vistas: 450 });
  });
});

describe("Publicar: ubicación sin coordenadas", () => {
  it("con solo ciudad y país se publica sin escribir GPS (ni ubicacion_fallida)", async () => {
    db.prepare("INSERT INTO ubicacion (id, marca_id, ciudad, pais, creado_en, actualizado_en) VALUES ('U1', ?, 'Madrid', 'España', ?, ?)").run(ids.marca_id, T, T);
    db.prepare("UPDATE cuenta_social SET ubicacion_id = 'U1' WHERE id = 'C1'").run();
    const hecha = await publicarVersion("trial");
    expect(hecha.estado).toBe("publicada");
    expect((db.prepare("SELECT COUNT(*) n FROM error_app WHERE sitio = 'publicar.ubicacion'").get() as { n: number }).n).toBe(0);
  });
});
