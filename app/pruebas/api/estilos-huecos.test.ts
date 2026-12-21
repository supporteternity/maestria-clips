// FR-043 (regla 46, fase C): GET /api/estilos da los huecos de captura de cada estilo (los `img` de sus capas `window`),
// para que Versiones deje elegir qué página oficial va en cada hueco.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import { huecosDeSpec } from "@/lib/capturas";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

const T = "2026-12-01T00:00:00Z";
let db: Database.Database;
let datos: string;
let cookie: string;

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});

const ventana = (img: unknown) => ({ type: "window", full: true, img, steps: [] });

function estilo(spec: unknown | null): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  fs.mkdirSync(path.join(datos, rel), { recursive: true });
  if (spec !== null) fs.writeFileSync(path.join(datos, rel, "spec.json"), typeof spec === "string" ? spec : JSON.stringify(spec));
  const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
  const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?)").run(id, marca, persona, `E${id}`, rel, T, T);
  return id;
}

describe("huecosDeSpec", () => {
  it("saca los img de las capas window de todas las escenas, sin repetir y en orden", () => {
    const spec = { scenes: [{ layers: [ventana("producto"), { type: "text", img: "no" }] }, { layers: [ventana("precios"), ventana("producto")] }] };
    expect(huecosDeSpec(spec)).toEqual(["producto", "precios"]);
  });

  it("ignora img que el motor no admite (solo a-z y _) y specs sin escenas", () => {
    expect(huecosDeSpec({ scenes: [{ layers: [ventana("Mal-Nombre"), ventana(3), ventana("bien_")] }] })).toEqual(["bien_"]);
    expect(huecosDeSpec({})).toEqual([]);
    expect(huecosDeSpec(null)).toEqual([]);
    expect(huecosDeSpec({ scenes: "x" })).toEqual([]);
  });
});

describe("GET /api/estilos con huecos", () => {
  it("cada estilo trae `huecos`; sin spec o con un spec roto, []", async () => {
    const a = estilo({ scenes: [{ layers: [ventana("producto")] }] });
    const b = estilo(null);
    const c = estilo("{ no es json");
    const r = await estilos.GET(peticion("GET", "/api/estilos", { cookie }));
    expect(r.status).toBe(200);
    const lista = (await r.json()).estilos as { id: string; huecos: string[] }[];
    const de = (id: string) => lista.find((e) => e.id === id)!;
    expect(de(a).huecos).toEqual(["producto"]);
    expect(de(b).huecos).toEqual([]);
    expect(de(c).huecos).toEqual([]);
    expect(Object.keys(de(a)).sort()).toEqual(["apariencia", "bpm_original", "cancion_original", "creado_en", "energia_original", "estado", "huecos", "id", "motor", "nombre", "origen", "pista_id", "tiene_muestra", "tiene_poster", "tiene_video", "validado_en"]);
  });
});
