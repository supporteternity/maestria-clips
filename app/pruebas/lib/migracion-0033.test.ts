// Auditoría 17-dic, P4-3: la migración 0033 añade los estados `en_zernio` y `dudoso` a `fijado` (se reconstruye la tabla
// con las mismas filas). Un «generado» que ya tenía id de Zernio era un pendiente allí: pasa a `en_zernio`.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirBase } from "@/lib/base";
import { aplicarMigraciones } from "@/lib/migraciones";
import { crearCuenta } from "@/lib/sesion";
import { CARPETA_MIGRACIONES } from "../ayuda";

describe("migración 0033 · estados en Zernio de los fijados", () => {
  it("conserva las filas, pasa los «generado» con id de Zernio a en_zernio y admite dudoso", () => {
    const antes = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-0033-"));
    for (const f of fs.readdirSync(CARPETA_MIGRACIONES).filter((f) => /^\d{4}_.+\.sql$/.test(f) && f < "0033")) fs.copyFileSync(path.join(CARPETA_MIGRACIONES, f), path.join(antes, f));
    const db = abrirBase(":memory:");
    aplicarMigraciones(db, antes);
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const T = "2026-12-01T00:00:00Z";
    const poner = db.prepare("INSERT INTO fijado (id, marca_id, persona_id, trabajo_id, n, frase, ruta, estado, zernio_post_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'T', ?, 'f', 'r', ?, ?, ?, ?)");
    poner.run("F1", c.marca.id, c.persona.id, 1, "generado", null, T, T);
    poner.run("F2", c.marca.id, c.persona.id, 2, "generado", "ZP", T, T);
    poner.run("F3", c.marca.id, c.persona.id, 3, "publicada", "ZQ", T, T);
    expect(aplicarMigraciones(db, CARPETA_MIGRACIONES)[0]).toBe("0033_fijado_estados.sql");
    expect(db.prepare("SELECT id, estado, zernio_post_id FROM fijado ORDER BY id").all()).toEqual([
      { id: "F1", estado: "generado", zernio_post_id: null },
      { id: "F2", estado: "en_zernio", zernio_post_id: "ZP" },
      { id: "F3", estado: "publicada", zernio_post_id: "ZQ" },
    ]);
    db.prepare("UPDATE fijado SET estado = 'dudoso' WHERE id = 'F1'").run();
    expect(() => db.prepare("UPDATE fijado SET estado = 'otro' WHERE id = 'F1'").run()).toThrow(/CHECK/);
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});
