// Diseño 2026-12-18 competencia §7.4 paso 4: validar un estilo prueba con la marca. encolarValidacion aplica el branding
// a una copia temporal del spec y pasa el logo de Mi marca; el spec.json del estilo no cambia.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as validar from "@/app/api/estilos/[id]/validar/route";
import { guardarBranding } from "@/lib/branding";
import { fijarLogo } from "@/lib/marca";
import { encolarValidacion } from "@/lib/estilos";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";
const DE_LA_MARCA = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };
const SPEC = { scenes: [], cta: { keyword: "PALABRA", label: "Comenta:" } };

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function estiloEnBorrador(): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  fs.mkdirSync(path.join(datos, rel), { recursive: true });
  fs.writeFileSync(path.join(datos, rel, "muestra.mp4"), "x");
  fs.writeFileSync(path.join(datos, rel, "spec.json"), JSON.stringify(SPEC));
  fs.writeFileSync(path.join(datos, rel, "transcripcion.json"), JSON.stringify({ palabras: [] }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?)").run(id, ids.marca_id, ids.persona_id, `Estilo ${id.slice(-4)}`, rel, T, T);
  return id;
}

function ponerLogo(): string {
  fs.mkdirSync(path.join(datos, "marca"), { recursive: true });
  fs.writeFileSync(path.join(datos, "marca/logo.limpio.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]));
  fijarLogo(db, ids.marca_id, "marca/logo.limpio.png");
  return path.join(datos, "marca/logo.limpio.png");
}

async function entradaDe(trabajo_id: string) {
  await colaDeLaApp(db).esperarVacia(); // el render falla (sin kit): solo importa lo encolado
  const e = JSON.parse((db.prepare("SELECT entrada_json FROM trabajo WHERE id = ?").get(trabajo_id) as { entrada_json: string }).entrada_json);
  return { entradas: e.entradas as Record<string, string>, spec: JSON.parse(fs.readFileSync(e.entradas.spec, "utf8")), dominio: e.dominio };
}

async function validarPorRuta(id: string) {
  const r = await validar.POST(peticion("POST", `/api/estilos/${id}/validar`, { cookie }), params({ id }));
  expect(r.status, await r.clone().text()).toBe(202);
  return entradaDe((await r.json()).trabajo_id);
}

describe("validar un estilo con la marca", () => {
  it("con branding y logo: el trabajo reelkit lleva logo y un spec con el brand de la marca; spec.json no cambia", async () => {
    const id = estiloEnBorrador();
    guardarBranding(ids.marca_id, { ...DE_LA_MARCA, letra: "Poppins" });
    const logo = ponerLogo();
    const { entradas, spec, dominio } = await validarPorRuta(id);
    expect(entradas.logo).toBe(logo);
    expect(spec.brand).toEqual({ ...DE_LA_MARCA, font: "Poppins", estilo_accent: null }); // null: el estilo no tenía acento (señal de marca puesta)
    expect(spec.cta).toEqual(SPEC.cta);
    expect(dominio).toEqual({ validar_estilo_id: id });
    const enDisco = path.join(datos, "estilos", id, "spec.json");
    expect(entradas.spec).not.toBe(enDisco);
    expect(JSON.parse(fs.readFileSync(enDisco, "utf8"))).toEqual(SPEC);
    expect(entradas.video).toBe(path.join(datos, "estilos", id, "muestra.mp4"));
  });

  it("sin branding ni logo: igual que antes (spec del estilo, sin logo)", async () => {
    const id = estiloEnBorrador();
    const { entradas, spec } = await validarPorRuta(id);
    expect(entradas.logo).toBeUndefined();
    expect(spec).toEqual(SPEC);
    expect(entradas.spec).toBe(path.join(datos, "estilos", id, "spec.json"));
  });

  it("encolarValidacion directa devuelve el trabajo y falla con estilo_incompleto si falta algo", async () => {
    const id = estiloEnBorrador();
    guardarBranding(ids.marca_id, DE_LA_MARCA);
    const t = encolarValidacion(db, ids, id);
    expect((await entradaDe(t.id)).spec.brand).toEqual({ ...DE_LA_MARCA, estilo_accent: null });
    fs.rmSync(path.join(datos, "estilos", id, "muestra.mp4"));
    expect(() => encolarValidacion(db, ids, id)).toThrow(/muestra\.mp4/);
  });
});
