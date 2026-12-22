import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirBase } from "@/lib/base";
import { aplicarMigraciones, migracionesPendientes } from "@/lib/migraciones";
import { crearCuenta } from "@/lib/sesion";
import { CARPETA_MIGRACIONES } from "../ayuda";

describe("ejecutor de migraciones", () => {
  it("migracionesPendientes (B5): lista lo que falta sin aplicar nada", () => {
    const db = abrirBase(":memory:");
    const todas = fs.readdirSync(CARPETA_MIGRACIONES).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    expect(migracionesPendientes(db, CARPETA_MIGRACIONES)).toEqual(todas);
    expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name='migracion'").get()).toBeUndefined();
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(migracionesPendientes(db, CARPETA_MIGRACIONES)).toEqual([]);
  });

  it("aplica 0001 y la anota en la tabla migracion", () => {
    const db = abrirBase(":memory:");
    const aplicadas = aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(aplicadas).toContain("0001_inicial.sql");
    const filas = db.prepare("SELECT id, nombre FROM migracion").all() as { id: string; nombre: string }[];
    expect(filas.map((f) => f.nombre)).toContain("0001_inicial.sql");
    expect(filas[0].id).toHaveLength(26);
  });

  it("no repite una migración ya aplicada", () => {
    const db = abrirBase(":memory:");
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(aplicarMigraciones(db, CARPETA_MIGRACIONES)).toEqual([]);
    const n = db.prepare("SELECT COUNT(*) n FROM migracion").get() as { n: number };
    expect(n.n).toBe(fs.readdirSync(CARPETA_MIGRACIONES).filter((f) => /^\d{4}_.+\.sql$/.test(f)).length);
  });

  it("activa las claves foráneas en cada conexión", () => {
    const db = abrirBase(":memory:");
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    const ahora = "2026-12-08T00:00:00Z";
    expect(() =>
      db
        .prepare(
          "INSERT INTO actividad (id, marca_id, persona_id, quien, tipo, creado_en, actualizado_en) VALUES ('x','no-existe','no-existe','persona','t',?,?)",
        )
        .run(ahora, ahora),
    ).toThrow(/FOREIGN KEY/);
  });

  it("aplica en orden y deshace una migración que falla sin anotarla", () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-mig-"));
    fs.copyFileSync(path.join(CARPETA_MIGRACIONES, "0001_inicial.sql"), path.join(carpeta, "0001_inicial.sql"));
    fs.writeFileSync(path.join(carpeta, "0002_rota.sql"), "CREATE TABLE nueva (id TEXT);\nESTO NO ES SQL;");
    fs.writeFileSync(path.join(carpeta, "notas.txt"), "no es una migración");
    const db = abrirBase(":memory:");
    expect(() => aplicarMigraciones(db, carpeta)).toThrow(/0002_rota\.sql/);
    const nombres = (db.prepare("SELECT nombre FROM migracion").all() as { nombre: string }[]).map((f) => f.nombre);
    expect(nombres).toEqual(["0001_inicial.sql"]);
    const tabla = db.prepare("SELECT name FROM sqlite_master WHERE name='nueva'").get();
    expect(tabla).toBeUndefined();
  });

  describe("marca «-- mclips: sin-claves-foraneas»", () => {
    const T = "2026-12-01T00:00:00Z";
    function carpetaCon(...migraciones: [string, string][]) {
      const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-mig-"));
      fs.copyFileSync(path.join(CARPETA_MIGRACIONES, "0001_inicial.sql"), path.join(carpeta, "0001_inicial.sql"));
      for (const [nombre, sql] of migraciones) fs.writeFileSync(path.join(carpeta, nombre), sql);
      return carpeta;
    }
    // Una cuenta con un bruto que apunta a su marca: así las claves foráneas tienen algo que proteger.
    function cuentaConBruto(db: ReturnType<typeof abrirBase>) {
      const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
      db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', ?, ?, 'archivo', ?, ?)").run(c.marca.id, c.persona.id, T, T);
      return c;
    }
    // Reconstruye `persona` (referenciada por casi todo) con su DDL completo: con las claves foráneas activas el DROP fallaría.
    const RECONSTRUIR = (marca: string) => `${marca}
CREATE TABLE persona_nueva (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, hash_contrasena TEXT NOT NULL, hash_recuperacion TEXT NOT NULL,
  idioma_interfaz TEXT NOT NULL DEFAULT 'es' CHECK (idioma_interfaz IN ('es','en')), creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL, eliminado_en TEXT
);
INSERT INTO persona_nueva SELECT * FROM persona;
DROP TABLE persona;
ALTER TABLE persona_nueva RENAME TO persona;
`;

    it("la marca permite reconstruir una tabla referenciada y deja las claves foráneas activas y comprobadas", () => {
      const db = abrirBase(":memory:");
      aplicarMigraciones(db, carpetaCon());
      const c = cuentaConBruto(db);
      const carpeta = carpetaCon(["0002_reconstruir.sql", RECONSTRUIR("-- mclips: sin-claves-foraneas")]);
      expect(aplicarMigraciones(db, carpeta)).toEqual(["0002_reconstruir.sql"]);
      expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(db.prepare("SELECT id FROM persona").get()).toEqual({ id: c.persona.id });
      expect(db.pragma("foreign_key_check")).toEqual([]);
    });

    it("si tras la migración quedan claves foráneas rotas, se deshace entera y no se anota", () => {
      const db = abrirBase(":memory:");
      aplicarMigraciones(db, carpetaCon());
      cuentaConBruto(db);
      const rota = "-- mclips: sin-claves-foraneas\nDELETE FROM persona;\n";
      expect(() => aplicarMigraciones(db, carpetaCon(["0002_rota.sql", rota]))).toThrow(/0002_rota\.sql.*clave/i);
      expect((db.prepare("SELECT COUNT(*) n FROM persona").get() as { n: number }).n).toBe(1);
      expect(db.prepare("SELECT nombre FROM migracion WHERE nombre = '0002_rota.sql'").get()).toBeUndefined();
      expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
    });

    it("sin la marca todo sigue igual: el mismo DROP falla por las claves foráneas", () => {
      const db = abrirBase(":memory:");
      aplicarMigraciones(db, carpetaCon());
      cuentaConBruto(db);
      expect(() => aplicarMigraciones(db, carpetaCon(["0002_reconstruir.sql", RECONSTRUIR("")]))).toThrow(/0002_reconstruir\.sql/);
    });
  });

  describe("0003 · formato «base» en version", () => {
    const T = "2026-12-01T00:00:00Z";
    let M = "", P = "";
    // Cuenta real (crearCuenta) y, encima, un bruto, un clip, una versión y una cuenta social con ids fijos.
    function sembrar(db: ReturnType<typeof abrirBase>) {
      const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
      M = c.marca.id;
      P = c.persona.id;
      db.exec(`INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B','${M}','${P}','archivo','${T}','${T}');
        INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C','${M}','${P}','B',0,10,'${T}','${T}');
        INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, limpio, creado_en, actualizado_en) VALUES ('V1','${M}','${P}','C','vertical_completo','["a","b"]',1,'${T}','${T}');
        INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES ('CS','${M}','${P}','instagram','u','zr','${T}','${T}');`);
    }

    it("tras migrar se puede guardar una versión con formato «base» y el CHECK sigue rechazando otros valores", () => {
      const db = abrirBase(":memory:");
      aplicarMigraciones(db, CARPETA_MIGRACIONES);
      sembrar(db);
      const ins = (id: string, formato: string) =>
        db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, 'C', ?, 1, ?, ?)").run(id, M, P, formato, T, T);
      expect(() => ins("V2", "base")).not.toThrow();
      expect(() => ins("V3", "inventado")).toThrow(/CHECK/);
    });

    it("conserva las versiones y publicaciones que ya había, con sus claves foráneas, y el índice de huellas", () => {
      const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-mig-"));
      for (const f of fs.readdirSync(CARPETA_MIGRACIONES).filter((f) => /^000[12]_/.test(f))) fs.copyFileSync(path.join(CARPETA_MIGRACIONES, f), path.join(carpeta, f));
      const db = abrirBase(":memory:");
      aplicarMigraciones(db, carpeta); // base de antes de 0003
      sembrar(db);
      db.exec(`INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, creado_en, actualizado_en) VALUES ('PU','${M}','${P}','V1','CS','trial','${T}','${T}');`);
      fs.copyFileSync(path.join(CARPETA_MIGRACIONES, fs.readdirSync(CARPETA_MIGRACIONES).find((f) => f.startsWith("0003_"))!), path.join(carpeta, "0003_formato_base.sql"));
      expect(aplicarMigraciones(db, carpeta)).toEqual(["0003_formato_base.sql"]);
      expect(db.prepare("SELECT formato, huella_dhash FROM version WHERE id = 'V1'").get()).toEqual({ formato: "vertical_completo", huella_dhash: '["a","b"]' });
      expect(db.prepare("SELECT version_id FROM publicacion WHERE id = 'PU'").get()).toEqual({ version_id: "V1" });
      expect(db.pragma("foreign_key_check")).toEqual([]);
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_version_huella'").get()).toBeTruthy();
    });
  });
});
