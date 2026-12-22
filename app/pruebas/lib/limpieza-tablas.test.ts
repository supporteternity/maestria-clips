// L9 (auditoría 21-dic): la limpieza no lee las tablas que no guardan rutas ni ids de carpeta (metrica puede tener cientos
// de miles de filas y congelaba la app unos segundos), sin dejar de leer ninguna de las que sí pueden nombrar una carpeta.
import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import { planDeLimpieza } from "@/lib/limpieza";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

const SALTADAS = ["metrica", "credito_gasto", "bandeja_central", "sesion_central"];
const T = "2020-01-01T00:00:00Z";
let db: Database.Database;
let datos: string;
let ids: { marca_id: string; persona_id: string };

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function edicionVieja(): string {
  const id = nuevoId();
  const abs = path.join(datos, "ediciones", id);
  fs.mkdirSync(abs, { recursive: true });
  fs.writeFileSync(path.join(abs, "a.bin"), "x");
  const viejo = new Date(Date.now() - 3 * 86_400_000);
  fs.utimesSync(abs, viejo, viejo);
  return id;
}
const huerfanas = () => planDeLimpieza(db).por_tipo.ediciones.elementos.map((e) => e.ruta);

describe("L9 · tablas que la limpieza no lee", () => {
  it("un id en metrica, credito_gasto o bandeja_central no salva una carpeta que nada más nombra", () => {
    const e = edicionVieja();
    db.pragma("foreign_keys = OFF");
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 1, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, e, T, T, T);
    db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, referencia, creado_en, actualizado_en) VALUES (?, ?, ?, 'claude_x', 1, '2020-01', ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, e, T, T);
    db.prepare("INSERT INTO bandeja_central (id, tabla, fila, intentos, creado_en, actualizado_en) VALUES (?, 'publicacion', ?, 0, ?, ?)").run(nuevoId(), JSON.stringify({ id: e }), T, T);
    expect(huerfanas()).toEqual([`ediciones/${e}`]);
  });

  it("lee todas las demás tablas (una tabla nueva cuenta sin tocar nada) y lo que nombran sigue a salvo", () => {
    const leidas = new Set<string>();
    const prepare = db.prepare.bind(db);
    db.prepare = ((sql: string) => {
      const m = /^SELECT \* FROM "([^"]+)"$/.exec(sql);
      if (m) leidas.add(m[1]);
      return prepare(sql);
    }) as typeof db.prepare;
    const e = edicionVieja();
    db.prepare("INSERT INTO fijado (id, marca_id, persona_id, trabajo_id, n, frase, ruta, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 1, 'f', ?, 'generado', ?, ?)").run(
      nuevoId(), ids.marca_id, ids.persona_id, nuevoId(), `ediciones/${e}/a.png`, T, T,
    );
    expect(huerfanas()).toEqual([]);
    const todas = (prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
    const fuera = new Set([...SALTADAS, "actividad", "error_app", "sesion", "migracion"]);
    expect([...leidas].sort()).toEqual(todas.filter((t) => !fuera.has(t)).sort());
  });
});
