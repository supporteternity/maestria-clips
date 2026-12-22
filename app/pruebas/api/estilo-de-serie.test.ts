// Estilo de serie «Maestria (de serie)» (regla 48, 2026-12-11). Desde el 22-dic la app no lo crea sola (dueño: una instalación
// nueva no trae estilos, ver sin-estilos-de-serie.test.ts); asegurarEstiloDeSerie lo crea validado y no lo duplica.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params, sembrarEstilosDeSerie } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as estilos from "@/app/api/estilos/route";
import * as estilo from "@/app/api/estilos/[id]/route";
import { NOMBRE_DE_SERIE, ESTILOS_DE_SERIE } from "@/lib/estilos";
import type Database from "better-sqlite3";

const SPEC_DE_SERIE = path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json");

let db: Database.Database;
let datos: string;
let cookie: string;

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  await sembrarEstilosDeSerie(db); // la app ya no los crea sola (dueño, 22-dic): aquí se prueba asegurarEstiloDeSerie
});

const listarTodos = async () => (await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos as { id: string; nombre: string; estado: string; motor: string; huecos: string[]; tiene_muestra: boolean }[];
/** Sin los 5 estilos medidos que también vienen con la app (fase 5 del plan v2; los prueba estilos-medidos.test.ts). */
const MEDIDOS = new Set(ESTILOS_DE_SERIE.filter((e) => e.nombre !== NOMBRE_DE_SERIE).map((e) => e.nombre));
const listar = async () => (await listarTodos()).filter((e) => !MEDIDOS.has(e.nombre));

describe("estilo de serie", () => {
  it("asegurarEstiloDeSerie lo crea una vez, validado, con el spec de motores/reelkit/estilos/maestria", async () => {
    const lista = await listar();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ nombre: NOMBRE_DE_SERIE, estado: "validado", motor: "reelkit", huecos: [] });
    const fila = db.prepare("SELECT carpeta, validado_en FROM estilo WHERE id = ?").get(lista[0].id) as { carpeta: string; validado_en: string | null };
    expect(fila.validado_en).toBeTruthy();
    expect(fs.readFileSync(path.join(datos, fila.carpeta, "spec.json"), "utf8")).toBe(fs.readFileSync(SPEC_DE_SERIE, "utf8"));
    expect(await listar()).toHaveLength(1);
    expect((db.prepare("SELECT COUNT(*) n FROM estilo WHERE nombre = ?").get(NOMBRE_DE_SERIE) as { n: number }).n).toBe(1);
    expect((db.prepare("SELECT COUNT(*) n FROM estilo").get() as { n: number }).n).toBe(ESTILOS_DE_SERIE.length);
  });

  it("si la persona lo borra, no vuelve", async () => {
    const [e] = await listar();
    expect((await estilo.DELETE(peticion("DELETE", `/api/estilos/${e.id}`, { cookie }), params({ id: e.id }))).status).toBe(200);
    await sembrarEstilosDeSerie(db);
    expect(await listar()).toEqual([]);
  });

  it("H40 (regla 26): si ya hay un estilo «maestria (DE SERIE)» con otras mayúsculas, no crea un duplicado", async () => {
    db.prepare("DELETE FROM estilo").run();
    const marca = db.prepare("SELECT m.id marca_id, p.id persona_id FROM marca m JOIN persona p").get() as { marca_id: string; persona_id: string };
    const T = "2026-12-01T00:00:00Z";
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES ('ESTILO_PROPIO', ?, ?, 'maestria (DE SERIE)', 'estilos/ESTILO_PROPIO', 'reelkit', 'borrador', ?, ?)").run(
      marca.marca_id, marca.persona_id, T, T,
    );
    await sembrarEstilosDeSerie(db);
    const lista = await listar();
    expect(lista.map((e) => e.nombre)).toEqual(["maestria (DE SERIE)"]);
  });
});

describe("tiene_muestra en GET /api/estilos (con el mismo criterio que validar: muestra.mp4 en su carpeta de datos)", () => {
  it("el de serie no tiene muestra; uno con muestra.mp4 sí; sin ella, con la carpeta borrada o con una carpeta fuera de datos, no", async () => {
    const serie = (await listar())[0];
    const marca = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
    const persona = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    const crear = (nombre: string, carpeta: string | null, conMuestra: boolean) => {
      if (carpeta && conMuestra) {
        fs.mkdirSync(path.join(datos, carpeta), { recursive: true });
        fs.writeFileSync(path.join(datos, carpeta, "muestra.mp4"), "mp4");
      } else if (carpeta) fs.mkdirSync(path.join(datos, carpeta), { recursive: true });
      const id = `E_${nombre}`;
      db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'roto', 'a', 'a')").run(id, marca, persona, nombre, carpeta);
      return id;
    };
    const con = crear("con", "estilos/con", true);
    const sin = crear("sin", "estilos/sin", false);
    const sinCarpeta = crear("sincarpeta", "estilos/no-existe", false);
    fs.rmSync(path.join(datos, "estilos/no-existe"), { recursive: true });
    const fuera = crear("fuera", "../fuera", false);
    fs.mkdirSync(path.join(datos, "..", "fuera"), { recursive: true });
    fs.writeFileSync(path.join(datos, "..", "fuera", "muestra.mp4"), "mp4");
    const l = await listar();
    const de = (id: string) => l.find((e) => e.id === id)!.tiene_muestra;
    expect(de(serie.id)).toBe(false);
    expect(de(con)).toBe(true);
    expect(de(sin)).toBe(false);
    expect(de(sinCarpeta)).toBe(false);
    expect(de(fuera)).toBe(false);
    expect(l.every((e) => typeof e.tiene_muestra === "boolean")).toBe(true);
    fs.rmSync(path.join(datos, "..", "fuera"), { recursive: true, force: true });
  });
});
