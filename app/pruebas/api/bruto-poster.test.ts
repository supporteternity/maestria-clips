// Front fácil (plan 2026-12-20, «la foto del gancho siempre visible»): GET /api/brutos/:id/poster, igual que el de clips.
// JPG de 360 px con un fotograma de los primeros segundos del bruto, guardado en datos/posteres/bruto-<id>.jpg. ffmpeg es falso.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as brutoPoster from "@/app/api/brutos/[id]/poster/route";
import { fijarEjecutorPosteres } from "@/lib/posteres";
import { nuevoId } from "@/lib/ulid";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";
const JPG = Buffer.from("JPG-FALSO");

let llamadas: string[][];
const ffmpegFalso: Ejecutor = async (programa, args) => {
  llamadas.push([programa, ...args]);
  fs.writeFileSync(args[args.length - 1], JPG);
  return { codigo: 0, salida: "" };
};

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  llamadas = [];
  fijarEjecutorPosteres(ffmpegFalso);
});

afterEach(() => fijarEjecutorPosteres(null));

function brutoCon(ruta: string | null, opciones: { escribir?: boolean; marca_id?: string; eliminado?: boolean } = {}): string {
  const id = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, ruta, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?, ?)").run(
    id, opciones.marca_id ?? ids.marca_id, ids.persona_id, ruta, T, T, opciones.eliminado ? T : null,
  );
  if (ruta && opciones.escribir !== false) {
    const abs = path.join(datos, ruta);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, "video");
  }
  return id;
}

function otraMarca(): string {
  const otra = nuevoId();
  db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
  return otra;
}

const pedir = (id: string, sinSesion = false) => brutoPoster.GET(peticion("GET", `/api/brutos/${id}/poster`, sinSesion ? {} : { cookie }), params({ id }));

describe("GET /api/brutos/:id/poster", () => {
  it("saca el fotograma del segundo 1 la primera vez, lo guarda en bruto-<id>.jpg y lo reutiliza después", async () => {
    const id = brutoCon("brutos/b1/original.mp4");
    const r = await pedir(id);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toMatch(/private/);
    expect(Buffer.from(await r.arrayBuffer())).toEqual(JPG);
    const args = llamadas[0];
    expect(args[args.indexOf("-i") + 1]).toBe(path.join(datos, "brutos/b1/original.mp4"));
    expect(args[args.indexOf("-ss") + 1]).toBe("1");
    expect(fs.readFileSync(path.join(datos, "posteres", `bruto-${id}.jpg`))).toEqual(JPG);
    expect((await pedir(id)).status).toBe(200);
    expect(llamadas).toHaveLength(1);
  });

  it("401 sin sesión; 404 si no existe, está borrado, es de otra marca, no tiene archivo o sale de datos (sin ffmpeg)", async () => {
    expect((await pedir(brutoCon("brutos/b2/o.mp4"), true)).status).toBe(401);
    expect((await pedir("NOEXISTE")).status).toBe(404);
    expect((await pedir(brutoCon("brutos/b3/o.mp4", { eliminado: true }))).status).toBe(404);
    const ajeno = await pedir(brutoCon("brutos/b4/o.mp4", { marca_id: otraMarca() }));
    expect(ajeno.status).toBe(404);
    expect((await ajeno.json()).error.codigo).toBe("no_encontrado");
    const falta = await pedir(brutoCon("brutos/b5/o.mp4", { escribir: false }));
    expect((await falta.json()).error.codigo).toBe("archivo_falta");
    expect((await pedir(brutoCon(null))).status).toBe(404);
    fs.writeFileSync(path.join(path.dirname(datos), "fuera-bruto.mp4"), "video");
    expect((await pedir(brutoCon("../fuera-bruto.mp4", { escribir: false }))).status).toBe(404);
    expect(llamadas).toHaveLength(0);
  });
});
