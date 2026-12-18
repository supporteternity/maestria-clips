// Revisión de Q2-2 (13-dic): publicar() guarda en publicacion.texto el texto que manda de verdad (también al reintentar), y
// el reintento busca en Zernio con ese texto y descarta un post cuyo id ya es de otra publicación.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import { nuevoId } from "@/lib/ulid";
import { guardarClave } from "@/lib/conexiones";
import { prepararPublicacion, publicar } from "@/lib/publicaciones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type Database from "better-sqlite3";

let db: Database.Database;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;
let version: string;
const ZC = "66b2e19d8c3f5a7e9d0b1c2d";
const g = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });

beforeEach(() => {
  const app = prepararApp();
  db = app.db;
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
  const t = new Date().toISOString();
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'estudio', ?, ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, ZC, t, t);
  const bruto = nuevoId();
  const clip = nuevoId();
  version = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, t, t);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, t, t);
  fs.mkdirSync(path.join(app.datos, "versiones"), { recursive: true });
  fs.writeFileSync(path.join(app.datos, "versiones", `${version}.mp4`), "video de prueba");
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 'La descripción', ?, ?, 1, ?, ?)").run(
    version, ids.marca_id, ids.persona_id, clip, `h-${version}`, `versiones/${version}.mp4`, t, t,
  );
  guardarClave(db, ids, "zernio", "zk_clave_de_prueba_texto");
});

/** Zernio falso: lista `posts` en GET /v1/posts; POST /v1/posts responde `crear`. */
function zernio(posts: Record<string, unknown>[], crear: { status: number; cuerpo: unknown }) {
  return fetchFalso((metodo, url) => {
    if (url.pathname.endsWith("/media/presign")) return g(200, { uploadUrl: "https://almacen.invalid/s", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
    if (metodo === "PUT") return g(200, null);
    if (url.pathname.endsWith("/v1/posts") && metodo === "GET") return g(200, { posts, pagination: { page: 1, pages: 1 } });
    if (url.pathname.endsWith("/v1/posts") && metodo === "POST") return g(crear.status, crear.cuerpo);
    return g(404, {});
  });
}
const post = (id: string, texto: string) => ({ _id: id, content: texto, status: "published", createdAt: new Date().toISOString(), platforms: [{ platform: "instagram", accountId: ZC, status: "published" }] });
const creada = (id: string) => ({ status: 201, cuerpo: { post: { _id: id, status: "published", platforms: [{ platform: "instagram", status: "published" }] } } });
const filaDe = (id: string) => db.prepare("SELECT estado, zernio_post_id, texto FROM publicacion WHERE id = ?").get(id) as { estado: string; zernio_post_id: string | null; texto: string | null };

/** Una dudosa enviada con `texto` (500 de Zernio al crear). */
async function dudosaCon(texto?: string): Promise<string> {
  const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial", ...(texto ? { texto } : {}) });
  await publicar(db, ids, p, { fetch: zernio([], { status: 500, cuerpo: {} }).fetch, simular: false }).catch(() => null);
  return (db.prepare("SELECT id FROM publicacion WHERE estado = 'pendiente' AND zernio_post_id IS NULL").get() as { id: string }).id;
}

describe("publicacion.texto: el texto enviado de verdad", () => {
  it("al publicar guarda el texto propio de la pantalla (no la descripción)", async () => {
    const id = await dudosaCon("Texto propio");
    expect(filaDe(id).texto).toBe("Texto propio");
  });

  it("sin texto propio guarda la descripción de ese momento", async () => {
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    const r = await publicar(db, ids, p, { fetch: zernio([], creada("P1")).fetch, simular: false });
    expect(filaDe(r.id).texto).toBe("La descripción");
  });

  it("el reintento busca con el texto guardado (aunque la descripción haya cambiado) y no reenvía si ya está", async () => {
    const id = await dudosaCon("Texto propio");
    db.prepare("UPDATE version SET descripcion = 'Descripción reescrita' WHERE id = ?").run(version);
    const f = zernio([post("PX", "Texto propio")], { status: 201, cuerpo: {} });
    const r = await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: id }), { fetch: f.fetch, simular: false });
    expect(r).toMatchObject({ id, estado: "publicada", zernio_post_id: "PX" });
    expect(f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toBe(false);
  });

  it("al reintentar guarda el texto que se manda ahora", async () => {
    const id = await dudosaCon("Texto propio");
    db.prepare("UPDATE version SET descripcion = 'Descripción reescrita' WHERE id = ?").run(version);
    await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: id }), { fetch: zernio([], { status: 500, cuerpo: {} }).fetch, simular: false }).catch(() => null);
    expect(filaDe(id).texto).toBe("Descripción reescrita");
  });

  it("el reintento descarta un post cuyo id ya es de otra publicación: lo reenvía", async () => {
    const id = await dudosaCon("Texto propio");
    const otra = nuevoId();
    const t = new Date().toISOString();
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'fallida', 'PUSADO', ?, ?)").run(otra, ids.marca_id, ids.persona_id, version, cuenta, t, t);
    const f = zernio([post("PUSADO", "Texto propio")], creada("PNUEVO"));
    const r = await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: id, texto: "Texto propio" }), { fetch: f.fetch, simular: false });
    expect(r).toMatchObject({ id, zernio_post_id: "PNUEVO" });
  });
});

// P4-2 (auditoría 17-dic): el reintento de una dudosa programada respeta su hora.
describe("reintento de una dudosa programada (P4-2)", () => {
  const manana = () => new Date(Date.now() + 24 * 3600_000).toISOString();
  const programado = (id: string, texto: string) => ({ ...post(id, texto), status: "scheduled", platforms: [{ platform: "instagram", accountId: ZC, status: "pending" }] });

  async function dudosaProgramada(hora: string): Promise<string> {
    const p = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial", texto: "Texto propio", programada_para: hora });
    await publicar(db, ids, p, { fetch: zernio([], { status: 500, cuerpo: {} }).fetch, simular: false }).catch(() => null);
    return (db.prepare("SELECT id FROM publicacion WHERE estado = 'pendiente' AND zernio_post_id IS NULL").get() as { id: string }).id;
  }

  it("la vista previa del reintento (solo reintentar_id) conserva la hora programada", async () => {
    const hora = manana();
    const id = await dudosaProgramada(hora);
    expect(prepararPublicacion(db, ids.marca_id, { reintentar_id: id }).pedido.programada_para).toBe(hora);
  });

  it("si el post hallado está programado en Zernio, queda pendiente con su hora (no «publicada ahora»)", async () => {
    const hora = manana();
    const id = await dudosaProgramada(hora);
    const f = zernio([programado("PPROG", "Texto propio")], { status: 201, cuerpo: {} });
    const r = await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: id }), { fetch: f.fetch, simular: false });
    expect(r).toMatchObject({ id, estado: "pendiente", zernio_post_id: "PPROG", publicada_en: hora });
    expect(db.prepare("SELECT estado, publicada_en FROM publicacion WHERE id = ?").get(id)).toEqual({ estado: "pendiente", publicada_en: hora });
    expect(f.llamadas.some((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"))).toBe(false);
  });

  it("si no se halla, se reenvía programada para su hora (scheduledFor), no ya", async () => {
    const hora = manana();
    const id = await dudosaProgramada(hora);
    const f = zernio([], { status: 201, cuerpo: { post: { _id: "PN", status: "scheduled", platforms: [{ platform: "instagram", status: "pending" }] } } });
    await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { reintentar_id: id }), { fetch: f.fetch, simular: false });
    const envio = f.llamadas.find((l) => l.metodo === "POST" && l.url.pathname.endsWith("/v1/posts"));
    expect((envio?.cuerpo as { scheduledFor?: string }).scheduledFor).toBe(hora);
  });
});
