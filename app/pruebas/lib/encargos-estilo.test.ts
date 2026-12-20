// Hallazgo 12a (decisión del dueño, 16-dic): `crear_versiones` del MCP remoto y del CLI con `estilo` hace lo mismo que
// «Editar con un estilo» en la app (editarConEstilo: estilo validado del cliente, reelkit) y después las versiones del clip
// editado; `cuantas` (1–5) = con cuántas de las 5 versiones del motor se queda. El resultado trae los ids.
// La edición de verdad la prueban las rutas de editar; aquí, editarConEstilo se sustituye por uno que encola un reelkit
// de mentira, y el motor de versiones también es de mentira.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { crearVersion, entrarComo, type Ids } from "../central-fixtura";
import { tokenCentralDe } from "@/lib/central/sesion-central";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import { ErrorApiLocal } from "@/lib/api";

const pedidos: Record<string, unknown>[] = [];
let fallarCon: ErrorApiLocal | null = null;
vi.mock("@/lib/editar-con-estilo", () => ({
  editarConEstilo: (o: { db: Database.Database; marca_id: string; persona_id: string; clip: { id: string }; estilo_id: string; palabra?: unknown }) => {
    pedidos.push({ clip_id: o.clip.id, estilo_id: o.estilo_id, persona_id: o.persona_id, palabra: o.palabra });
    if (fallarCon) throw fallarCon;
    const t = colaDeLaApp(o.db).encolar({ marca_id: o.marca_id, persona_id: o.persona_id, tipo: "reelkit", entrada: { dominio: { clip_id: o.clip.id, estilo_id: o.estilo_id } } });
    return { trabajo_id: t.id, edicion_id: "ED1" };
  },
}));

const { atenderEncargos } = await import("@/lib/central/encargos");

let db: Database.Database;
let datos: string;
let doble: DobleCentral;
let ids: Ids;
let token: string;
const NAVARRO = "6b1d2a3c-0000-4000-8000-00000000000d";

function encargo(d: Record<string, unknown>): string {
  const id = nuevoId();
  doble.poner("encargo", { id, cliente_id: ID_HUGO, pedido_por: NAVARRO, ejecuta: MATEO.id, tipo: "crear_versiones", datos: d, estado: "pendiente", resultado: null, actualizado_en: new Date().toISOString() });
  return id;
}
const enCentral = (id: string) => doble.tabla("encargo").get(id)!;

function clipConVideo(nombre = "charla.mp4"): { clip: string; bruto: string } {
  const { clip } = crearVersion(db, datos, ids);
  const bruto = (db.prepare("SELECT bruto_id FROM clip WHERE id = ?").get(clip) as { bruto_id: string }).bruto_id;
  db.prepare("UPDATE bruto SET nombre = ? WHERE id = ?").run(nombre, bruto);
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  fs.writeFileSync(path.join(datos, "clips", `${clip}.mp4`), "video");
  db.prepare("UPDATE clip SET ruta = ? WHERE id = ?").run(`clips/${clip}.mp4`, clip);
  return { clip, bruto };
}

function estilo(nombre: string, estado = "validado"): string {
  const id = nuevoId();
  const ahora = new Date().toISOString();
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', ?, ?, ?)").run(
    id, ID_HUGO, MATEO.id, nombre, `estilos/${id}`, estado, ahora, ahora,
  );
  return id;
}

/** reelkit de mentira: deja un clip editado (como pipeline.ts) y versiones de mentira: 5 filas `version` del clip. */
function motores(): { versionesDe: string[] } {
  const versionesDe: string[] = [];
  const cola = colaDeLaApp(db);
  cola.registrar("reelkit", { pesado: true }, async (entrada) => {
    const origen = (entrada as { dominio: { clip_id: string } }).dominio.clip_id;
    const id = nuevoId();
    const ahora = new Date().toISOString();
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) SELECT ?, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, ?, ? FROM clip WHERE id = ?").run(id, ahora, ahora, origen);
    return { datos: { clip_id: id } };
  });
  cola.registrar("versiones", { pesado: true }, async (entrada) => {
    const clip = (entrada as { dominio: { clip_id: string } }).dominio.clip_id;
    versionesDe.push(clip);
    for (let i = 0; i < 5; i++) {
      const ahora = new Date(Date.now() + i).toISOString();
      db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', '[]', ?, 1, ?, ?)").run(
        nuevoId(), ID_HUGO, MATEO.id, clip, `versiones/${clip}_${i}.mp4`, ahora, ahora,
      );
    }
    return { datos: { ok: true } };
  });
  return { versionesDe };
}

const vivas = (clip: string) => (db.prepare("SELECT id FROM version WHERE clip_id = ? AND eliminado_en IS NULL ORDER BY creado_en, id").all(clip) as { id: string }[]).map((v) => v.id);

beforeEach(async () => {
  pedidos.length = 0;
  fallarCon = null;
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

describe("crear_versiones con estilo (MCP/CLI)", () => {
  it("edita el clip con el estilo validado (por nombre, sin mayúsculas) y crea las versiones del clip EDITADO", async () => {
    const { clip } = clipConVideo();
    const est = estilo("Salvaje");
    const { versionesDe } = motores();
    const id = encargo({ bruto: "charla.mp4", estilo: "salvaje", cuantas: 5, palabra: "GUIA", origen: "mcp", clave: "k" });
    expect(await atenderEncargos(db, token)).toBe(1);
    expect(enCentral(id).estado, JSON.stringify(enCentral(id).resultado)).toBe("hecho");
    expect(pedidos).toEqual([{ clip_id: clip, estilo_id: est, persona_id: MATEO.id, palabra: "GUIA" }]);
    const r = enCentral(id).resultado as { clip_id: string; clip_editado_id: string; edicion_id: string; version_ids: string[]; estilo_id: string };
    expect(versionesDe).toEqual([r.clip_editado_id]);
    expect(r.clip_id).toBe(clip);
    expect(r.edicion_id).toBe("ED1");
    expect(r.estilo_id).toBe(est);
    expect(r.version_ids).toEqual(vivas(r.clip_editado_id));
    expect(r.version_ids).toHaveLength(5);
  });

  it("`cuantas` = 2: el motor hace 5 y se queda con las 2 primeras (las otras 3, borradas)", async () => {
    clipConVideo();
    estilo("Salvaje");
    motores();
    const id = encargo({ bruto: "charla.mp4", estilo: "Salvaje", cuantas: 2, origen: "mcp", clave: "k" });
    await atenderEncargos(db, token);
    const r = enCentral(id).resultado as { clip_editado_id: string; version_ids: string[] };
    expect(r.version_ids).toHaveLength(2);
    expect(vivas(r.clip_editado_id)).toEqual(r.version_ids);
  });

  it("`cuantas` = 2 en un clip que ya tenía una versión: devuelve 2 de las NUEVAS y no toca la de antes", async () => {
    const { clip } = clipConVideo();
    const [antigua] = vivas(clip);
    motores();
    const id = encargo({ bruto: "charla.mp4", estilo: null, cuantas: 2, origen: "mcp", clave: "k" });
    await atenderEncargos(db, token);
    const r = enCentral(id).resultado as { version_ids: string[] };
    expect(r.version_ids).toHaveLength(2);
    expect(r.version_ids).not.toContain(antigua);
    expect(vivas(clip)).toEqual([antigua, ...r.version_ids]);
  });

  it("sin estilo: las versiones del clip tal cual, con sus ids; sin `cuantas`, las 5", async () => {
    const { clip } = clipConVideo();
    const { versionesDe } = motores();
    const id = encargo({ bruto: "charla.mp4", estilo: null, origen: "mcp", clave: "k" });
    await atenderEncargos(db, token);
    expect(pedidos).toEqual([]);
    expect(versionesDe).toEqual([clip]);
    const r = enCentral(id).resultado as { version_ids: string[]; aviso?: string };
    expect(r.version_ids).toHaveLength(5);
    expect(r.aviso).toBeUndefined();
  });

  it("un estilo que no existe o no está validado: fallido con un motivo claro y sin encolar nada", async () => {
    clipConVideo();
    estilo("Borrador", "borrador");
    motores();
    const e1 = encargo({ bruto: "charla.mp4", estilo: "No existe" });
    const e2 = encargo({ bruto: "charla.mp4", estilo: "Borrador" });
    await atenderEncargos(db, token);
    expect([enCentral(e1).estado, (enCentral(e1).resultado as { codigo: string }).codigo]).toEqual(["fallido", "estilo_no_esta"]);
    expect([enCentral(e2).estado, (enCentral(e2).resultado as { codigo: string }).codigo]).toEqual(["fallido", "estilo_no_validado"]);
    expect(pedidos).toEqual([]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo").get()).toEqual({ n: 0 });
  });

  it("`cuantas` fuera de 1–5: fallido (el motor hace 5 como mucho)", async () => {
    clipConVideo();
    motores();
    const id = encargo({ bruto: "charla.mp4", cuantas: 8 });
    await atenderEncargos(db, token);
    expect([enCentral(id).estado, (enCentral(id).resultado as { codigo: string }).codigo]).toEqual(["fallido", "dato_malo"]);
  });

  it("si la edición no se puede hacer (p. ej. falta la palabra del cierre), fallido con el motivo de la app", async () => {
    clipConVideo();
    estilo("Salvaje");
    motores();
    fallarCon = new ErrorApiLocal("datos_invalidos", "Escribe la palabra que la gente comentará (sale en el cierre del reel).", 400);
    const id = encargo({ bruto: "charla.mp4", estilo: "Salvaje" });
    await atenderEncargos(db, token);
    expect(enCentral(id).estado).toBe("fallido");
    expect((enCentral(id).resultado as { motivo: string }).motivo).toMatch(/palabra/);
  });
});
