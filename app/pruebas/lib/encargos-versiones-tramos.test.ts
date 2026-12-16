// V2-FR-061 (hallazgo 6): el encargo «crear_versiones» del central manda al motor lo mismo que la ruta local: tramos en
// los límites de frase de la transcripción del clip y, sin título, la primera frase como gancho.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { atenderEncargos } from "@/lib/central/encargos";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let ids: Ids;
let token: string;

const PALABRAS = [
  ["Hoy", 0, 0.4], ["te", 0.5, 0.7], ["cuento", 0.8, 1.3], ["algo.", 1.4, 2], ["Es", 2.4, 2.7], ["fácil.", 2.8, 4],
  ["Mira", 4.2, 6], ["esto.", 6.1, 7], ["Comenta", 7.4, 8], ["ahora.", 8.1, 9],
].map(([texto, inicio, fin]) => ({ texto: String(texto), inicio: Number(inicio), fin: Number(fin) }));

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  activarModoCentral();
  doble = new DobleCentral().instalar();
  doble.usuario(MATEO);
  doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
  doble.membresia(MATEO.id, ID_HUGO, "clipper");
  const { tokenLocal } = await entrarComo(MATEO);
  token = (await tokenCentralDe(tokenLocal))!;
  ids = { marca_id: ID_HUGO, persona_id: MATEO.id };
});

afterEach(() => {
  doble.quitar();
  desactivarModoCentral();
});

function encargo(d: Record<string, unknown>): string {
  const id = nuevoId();
  doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: "6b1d2a3c-0000-4000-8000-00000000000d", ejecuta: MATEO.id, tipo: "crear_versiones", datos: d, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
  return id;
}

function clipConTranscripcion(): string {
  const { clip } = crearVersion(db, datos, ids);
  const bruto = (db.prepare("SELECT bruto_id FROM clip WHERE id = ?").get(clip) as { bruto_id: string }).bruto_id;
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  fs.writeFileSync(path.join(datos, "clips", "c.mp4"), "video");
  fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
  fs.writeFileSync(path.join(datos, "brutos", bruto, "transcripcion.json"), JSON.stringify({ palabras: PALABRAS }));
  db.prepare("UPDATE bruto SET transcripcion_ruta = ? WHERE id = ?").run(`brutos/${bruto}/transcripcion.json`, bruto);
  db.prepare("UPDATE clip SET ruta = 'clips/c.mp4' WHERE id = ?").run(clip);
  return clip;
}

describe("atenderEncargos · crear_versiones con transcripción", () => {
  it("manda tramos de frase y, sin título, la primera frase como gancho", async () => {
    const clip = clipConTranscripcion();
    const vistos: { opciones: Record<string, unknown> }[] = [];
    colaDeLaApp(db).registrar("versiones", { pesado: true }, async (entrada) => {
      vistos.push(entrada as { opciones: Record<string, unknown> });
      return { datos: { ok: true } };
    });
    encargo({ clip_id: clip });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(vistos[0].opciones).toEqual({ titulo_texto: "Hoy te cuento algo.", tramos: [[0, 2.2], [2.2, 4.1], [4.1, 7.2], [7.2, 9]] });
  });

  it("marca en inglés: manda idioma en (ganchos con plantillas en inglés); en español no lo manda", async () => {
    const vistos: { opciones: Record<string, unknown> }[] = [];
    colaDeLaApp(db).registrar("versiones", { pesado: true }, async (entrada) => {
      vistos.push(entrada as { opciones: Record<string, unknown> });
      return { datos: { ok: true } };
    });
    encargo({ clip_id: clipConTranscripcion() });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(vistos[0].opciones.idioma).toBeUndefined();
    db.prepare("UPDATE marca SET idioma_textos = 'en' WHERE id = ?").run(ID_HUGO);
    encargo({ clip_id: clipConTranscripcion() });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(vistos[1].opciones.idioma).toBe("en");
  });

  it("con título, el título manda", async () => {
    const clip = clipConTranscripcion();
    const vistos: { opciones: Record<string, unknown> }[] = [];
    colaDeLaApp(db).registrar("versiones", { pesado: true }, async (entrada) => {
      vistos.push(entrada as { opciones: Record<string, unknown> });
      return { datos: { ok: true } };
    });
    encargo({ clip_id: clip, titulo: "Tres errores" });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(vistos[0].opciones.titulo_texto).toBe("Tres errores");
  });
});
