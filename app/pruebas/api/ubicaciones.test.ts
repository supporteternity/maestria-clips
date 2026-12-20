// B2 · regla 20 (FR-010, FR-023): ubicaciones, ubicación por cuenta o de la marca, y escrita en una copia al publicar.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as cuenta from "@/app/api/cuentas/[id]/route";
import * as ubicaciones from "@/app/api/ubicaciones/route";
import * as marca from "@/app/api/marca/route";
import * as previa from "@/app/api/publicaciones/vista-previa/route";
import { nuevoId } from "@/lib/ulid";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { guardarClave } from "@/lib/conexiones";
import { prepararPublicacion, publicar } from "@/lib/publicaciones";
import { ubicacionLocal } from "@/lib/central/cuentas-central";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuentaId: string;
let mp4: string;

const PV = { ciudad: "Puerto Vallarta", estado: "Jalisco", pais: "México", codigo: "48300", latitud: 20.6597, longitud: -105.2253 };
const CDMX = { ciudad: "Ciudad de México", pais: "México", latitud: 19.4326, longitud: -99.1332 };

beforeAll(() => {
  mp4 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mclips-ubi-")), "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=108x192:rate=10", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", mp4]);
});

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = {
    marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id,
    persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id,
  };
  const r = await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "prueba", zernio_cuenta_id: "Z1" } }));
  cuentaId = (await r.json()).cuenta.id;
});

const crear = (cuerpo: object) => ubicaciones.POST(peticion("POST", "/api/ubicaciones", { cookie, cuerpo }));
const crearId = async (cuerpo: object) => (await (await crear(cuerpo)).json()).ubicacion.id as string;
const ponerEnCuenta = (id: string, cuerpo: object) => cuenta.PUT(peticion("PUT", `/api/cuentas/${id}`, { cookie, cuerpo }), params({ id }));
const ponerEnMarca = (id: string) => marca.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { ubicacion_defecto_id: id } }));

function crearVersion(origen: string | null): string {
  const ahora = new Date().toISOString();
  const [bruto, clip, v] = [nuevoId(), nuevoId(), nuevoId()];
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, ahora, ahora);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 2, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, ahora, ahora);
  const ruta = `versiones/${v}.mp4`;
  fs.mkdirSync(path.join(datos, "versiones"), { recursive: true });
  if (origen) fs.copyFileSync(origen, path.join(datos, ruta));
  else fs.writeFileSync(path.join(datos, ruta), "no es un vídeo");
  db.prepare(
    "INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 'Texto', ?, ?, 1, ?, ?)",
  ).run(v, ids.marca_id, ids.persona_id, clip, `h-${v}`, ruta, ahora, ahora);
  return v;
}

const queDice = async (v: string) =>
  (await (await previa.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo: { version_id: v, cuenta_social_id: cuentaId, tipo: "trial" } }))).json()).que_pasara as string;

describe("/api/ubicaciones", () => {
  it("lista vacía, crea una válida y la lista con todos sus campos", async () => {
    expect((await (await ubicaciones.GET(peticion("GET", "/api/ubicaciones", { cookie }))).json()).ubicaciones).toEqual([]);
    const r = await crear({ ...PV, ciudad: "  Puerto Vallarta " });
    expect(r.status).toBe(201);
    const u = (await r.json()).ubicacion;
    expect(u).toEqual({ id: expect.any(String), ...PV });
    // FR-040 (migración 0018): la ubicación guarda la marca y la persona de la sesión.
    expect(db.prepare("SELECT marca_id, persona_id FROM ubicacion WHERE id = ?").get(u.id)).toEqual(ids);
    const l = (await (await ubicaciones.GET(peticion("GET", "/api/ubicaciones", { cookie }))).json()).ubicaciones;
    expect(l).toEqual([u]);
    const sinOpcionales = (await (await crear(CDMX)).json()).ubicacion;
    expect(sinOpcionales).toMatchObject({ estado: null, codigo: null });
  });

  it.each([
    [{ ...PV, latitud: 91 }],
    [{ ...PV, longitud: -181 }],
    [{ ...PV, longitud: "10" }],
    [{ ...PV, ciudad: " " }],
    [{ ...PV, pais: "x".repeat(81) }],
    [{ ...PV, codigo: "x".repeat(21) }],
    // Diseño 2026-12-19: sin coordenadas vale (ciudad y país bastan); con una sola, no.
    [{ ciudad: "A", pais: "B", latitud: 20 }],
    // Auditoría 20-dic §6.12: acaban como argumentos de adaptar.sh; ni saltos de línea ni caracteres de control.
    [{ ...PV, ciudad: "Puerto\n--sin-gps" }],
    [{ ...PV, estado: "Jal\risco" }],
    [{ ...PV, pais: "Mé\u0000xico" }],
    [{ ...PV, codigo: "48\t300" }],
  ])("rechaza con 400 datos_invalidos: %j", async (cuerpo) => {
    const r = await crear(cuerpo);
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("datos_invalidos");
  });

  it("sin sesión: 401", async () => {
    expect((await ubicaciones.GET(peticion("GET", "/api/ubicaciones"))).status).toBe(401);
    expect((await ubicaciones.POST(peticion("POST", "/api/ubicaciones", { cuerpo: PV }))).status).toBe(401);
  });
});

describe("PUT /api/cuentas/:id (ubicación de la cuenta)", () => {
  it("la fija, sale en GET /api/cuentas y se quita con null", async () => {
    const u = await crearId(PV);
    const r = await ponerEnCuenta(cuentaId, { ubicacion_id: u });
    expect(r.status).toBe(200);
    expect((await r.json()).cuenta).toMatchObject({ id: cuentaId, ubicacion_id: u });
    expect((await (await cuentas.GET(peticion("GET", "/api/cuentas", { cookie }))).json()).cuentas[0].ubicacion_id).toBe(u);
    expect((await (await ponerEnCuenta(cuentaId, { ubicacion_id: null })).json()).cuenta.ubicacion_id).toBeNull();
  });

  it("400 si la ubicación no existe o falta; 404 si la cuenta no existe", async () => {
    expect((await ponerEnCuenta(cuentaId, { ubicacion_id: "NO" })).status).toBe(400);
    expect((await ponerEnCuenta(cuentaId, {})).status).toBe(400);
    const u = await crearId(PV);
    const r = await ponerEnCuenta("NO", { ubicacion_id: u });
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("no_encontrado");
  });
});

describe("publicar con ubicación", () => {
  it("la vista previa dice la ubicación: la de la cuenta manda sobre la de la marca; sin ninguna, lo avisa", async () => {
    const v = crearVersion(mp4);
    expect(await queDice(v)).toMatch(/Sin ubicación configurada/);
    expect((await ponerEnMarca(await crearId(CDMX))).status).toBe(200);
    expect(await queDice(v)).toMatch(/Ubicación: Ciudad de México, México/);
    await ponerEnCuenta(cuentaId, { ubicacion_id: await crearId(PV) });
    expect(await queDice(v)).toMatch(/Ubicación: Puerto Vallarta, México/);
  });

  const grabada = (status: number, cuerpo: unknown) => ({ _origen: "prueba", status, cuerpo });
  const zernio = () =>
    fetchFalso((metodo, url) => {
      if (url.pathname === "/api/v1/media/presign") return grabada(200, { uploadUrl: "https://almacen.invalid/sube", publicUrl: "https://media.zernio.com/v.mp4", expiresIn: 3600 });
      if (metodo === "PUT") return grabada(200, null);
      if (url.pathname === "/api/v1/posts") return grabada(201, { post: { _id: "P1", status: "published", platforms: [] } });
      return grabada(404, {});
    });

  it("sube una copia con las coordenadas de la cuenta; el archivo de la versión no cambia", async () => {
    guardarClave(db, ids, "zernio", "clave-falsa-de-prueba-0000");
    await ponerEnCuenta(cuentaId, { ubicacion_id: await crearId(PV) });
    const v = crearVersion(mp4);
    const ruta = path.join(datos, `versiones/${v}.mp4`);
    const antes = crypto.createHash("sha1").update(fs.readFileSync(ruta)).digest("hex");
    const f = zernio();
    const r = await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { version_id: v, cuenta_social_id: cuentaId, tipo: "trial" }), { fetch: f.fetch, simular: false });
    expect(r.estado).toBe("publicada");
    const subida = f.llamadas.find((l) => l.metodo === "PUT")!;
    const copia = path.join(path.dirname(mp4), "subida.mp4");
    fs.writeFileSync(copia, Buffer.from(subida.cuerpo as Uint8Array));
    const gps = JSON.parse(execFileSync("exiftool", ["-j", "-n", "-GPSCoordinates", copia], { encoding: "utf8" }))[0].GPSCoordinates;
    const [lat, lon] = String(gps).replace(/,/g, " ").split(/\s+/).map(Number);
    expect(lat).toBeCloseTo(20.6597, 3);
    expect(lon).toBeCloseTo(-105.2253, 3);
    expect(crypto.createHash("sha1").update(fs.readFileSync(ruta)).digest("hex")).toBe(antes);
    expect(fs.existsSync(path.join(datos, "trabajos", r.id))).toBe(false); // la copia temporal no se queda en el disco
  });

  it("si no se puede escribir la ubicación: 500 ubicacion_fallida, no se envía nada ni queda publicación, y el error va a Logs", async () => {
    guardarClave(db, ids, "zernio", "clave-falsa-de-prueba-0000");
    await ponerEnCuenta(cuentaId, { ubicacion_id: await crearId(PV) });
    const v = crearVersion(null);
    const f = zernio();
    const e = await publicar(db, ids, prepararPublicacion(db, ids.marca_id, { version_id: v, cuenta_social_id: cuentaId, tipo: "trial" }), { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("ubicacion_fallida");
    expect(e.estado).toBe(500);
    expect(e.mensaje_en).toMatch(/location/i); // regla 41 (H9)
    expect(f.llamadas).toHaveLength(0);
    expect((db.prepare("SELECT COUNT(*) n FROM publicacion").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT COUNT(*) n FROM error_app WHERE sitio = 'publicar.ubicacion'").get() as { n: number }).n).toBe(1);
  });
});

describe("ubicación que baja del central (auditoría 20-dic §6.12)", () => {
  it("con un salto de línea o un carácter de control no vale (obligatorio) o queda vacía (opcional)", () => {
    const base = { ciudad: "Mazatlán", pais: "México", latitud: 23.2, longitud: -106.4 };
    expect(ubicacionLocal({ ...base, ciudad: "Maz\natlán" }, "c1")).toBeNull();
    expect(ubicacionLocal({ ...base, estado: "Sina\u0007loa", codigo: "82\n000" }, "c1")).toMatchObject({ estado: null, codigo: null });
  });
});
