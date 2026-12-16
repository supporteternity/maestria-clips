// T1 · V2-FR-060: al añadir un estilo (POST /api/estilos) se elige su carpeta del menú; sin elegir, Viral.
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";

const TRANSCRIPCION = { idioma: "es", palabras: [{ texto: "hola", inicio: 0.2, fin: 0.6 }] };
let db: Database.Database;
let datos: string;
let cookie: string;
let corta: string;

beforeAll(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-carpeta-"));
  corta = path.join(dir, "corta.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=180x320:rate=10", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", corta]);
}, 60_000);

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const archivo = (contenido: Buffer | string, nombre: string, tipo: string) => new File([typeof contenido === "string" ? contenido : new Uint8Array(contenido)], nombre, { type: tipo });

function crear(nombre: string, carpetas: string[]): Promise<Response> {
  const f = new FormData();
  f.append("nombre", nombre);
  f.append("spec", archivo(JSON.stringify({ scenes: [] }), "spec.json", "application/json"));
  f.append("muestra", archivo(fs.readFileSync(corta), "muestra.mp4", "video/mp4"));
  f.append("transcripcion", archivo(JSON.stringify(TRANSCRIPCION), "transcripcion.json", "application/json"));
  for (const c of carpetas) f.append("carpeta", c);
  return estilos.POST(new Request("http://127.0.0.1:3000/api/estilos", { method: "POST", headers: { cookie }, body: f }));
}
const carpetaDe = (id: string) => (db.prepare("SELECT carpeta_menu FROM estilo WHERE id = ?").get(id) as { carpeta_menu: string }).carpeta_menu;
const filas = () => (db.prepare("SELECT COUNT(*) n FROM estilo").get() as { n: number }).n;

describe("POST /api/estilos · carpeta", () => {
  it("guarda la carpeta elegida, limpia (también una nueva con subcarpeta); la respuesta no cambia", async () => {
    const r = await crear("Con carpeta", [" Motion / Rápidos "]);
    expect(r.status, await r.clone().text()).toBe(201);
    const { estilo } = await r.json();
    expect(Object.keys(estilo).sort()).toEqual(["creado_en", "estado", "id", "motor", "nombre", "validado_en"]);
    expect(carpetaDe(estilo.id)).toBe("Motion/Rápidos");
  });

  it("sin carpeta, Viral", async () => {
    const r = await crear("Sin carpeta", []);
    expect(r.status, await r.clone().text()).toBe(201);
    expect(carpetaDe((await r.json()).estilo.id)).toBe("Viral");
  });

  it("400 (campo carpeta) si no vale o va dos veces, sin dejar fila ni carpeta", async () => {
    for (const mal of [["../fuera"], ["a/b/c/d"], ["  "], ["Viral", "Motion"]]) {
      const r = await crear("Mal", mal);
      expect(r.status, JSON.stringify(mal)).toBe(400);
      expect((await r.json()).error).toMatchObject({ codigo: "datos_invalidos", campo: "carpeta" });
    }
    expect(filas()).toBe(0);
    expect(fs.existsSync(path.join(datos, "estilos")) ? fs.readdirSync(path.join(datos, "estilos")) : []).toEqual([]);
  });
});
