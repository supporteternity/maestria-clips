// Revisión adversarial (22-dic, A3): un clip editado sin cierre (cta.activo false) no tiene palabra del cierre, aunque su
// spec traiga una en cta.keyword (descripciones y carrusel del jugo no la piden comentar).
import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { palabraDelCierre } from "@/lib/descripciones";

function conSpec(cta: Record<string, unknown>) {
  const ruta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "palabra-")), "spec.json");
  fs.writeFileSync(ruta, JSON.stringify({ cta }));
  const db = new Database(":memory:");
  db.exec("CREATE TABLE trabajo (id TEXT, tipo TEXT, estado TEXT, marca_id TEXT, entrada_json TEXT, resultado_json TEXT, actualizado_en TEXT)");
  db.prepare("INSERT INTO trabajo VALUES ('T1', 'reelkit', 'hecho', 'M', ?, ?, '2026-12-22')").run(
    JSON.stringify({ entradas: { spec: ruta } }), JSON.stringify({ datos: { clip_id: "K1" } }));
  return db;
}

describe("palabraDelCierre sin cierre", () => {
  it("con cierre da la palabra; con cta.activo false, null", () => {
    expect(palabraDelCierre(conSpec({ keyword: "GRATIS" }), "M", "K1")).toBe("GRATIS");
    expect(palabraDelCierre(conSpec({ keyword: "GRATIS", activo: false }), "M", "K1")).toBeNull();
  });
});
