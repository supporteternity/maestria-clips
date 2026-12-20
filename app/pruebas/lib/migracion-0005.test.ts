// Regla 43 de api-local.md: la migración 0005 sobre una base que ya tiene datos.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirBase } from "@/lib/base";
import { aplicarMigraciones } from "@/lib/migraciones";
import { crearCuenta } from "@/lib/sesion";
import { CARPETA_MIGRACIONES } from "../ayuda";

const T = "2026-12-01T00:00:00Z";

/** Base con las migraciones anteriores a 0005 y datos dentro (ubicaciones, archivos de marca, una cuenta y un trabajo). */
function baseAntesDe0005() {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-0005-"));
  for (const f of fs.readdirSync(CARPETA_MIGRACIONES).filter((f) => /^\d{4}_.+\.sql$/.test(f) && f < "0005")) {
    fs.copyFileSync(path.join(CARPETA_MIGRACIONES, f), path.join(carpeta, f));
  }
  const db = abrirBase(":memory:");
  aplicarMigraciones(db, carpeta);
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  const m = c.marca.id;
  const p = c.persona.id;
  db.prepare("INSERT INTO ubicacion (id, ciudad, pais, latitud, longitud, creado_en, actualizado_en) VALUES ('U1', 'Valencia', 'España', 39.47, -0.38, ?, ?)").run(T, T);
  db.prepare("INSERT INTO ubicacion (id, ciudad, pais, latitud, longitud, creado_en, actualizado_en) VALUES ('U2', 'Mazatlán', 'México', 23.2, -106.4, ?, ?)").run(T, T);
  db.prepare("UPDATE marca SET ubicacion_defecto_id = 'U1' WHERE id = ?").run(m);
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, ubicacion_id, creado_en, actualizado_en) VALUES ('C1', ?, ?, 'instagram', 'ana', 'U2', ?, ?)").run(m, p, T, T);
  const archivo = db.prepare("INSERT INTO archivo_marca (id, marca_id, persona_id, tipo, ruta, texto_extraido, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  archivo.run("A1", m, p, "cliente_ideal", "marca/A1.md", "Coaches de 30 a 45", T, T, null);
  archivo.run("A2", m, p, "oferta", "marca/A2.pdf", null, T, T, null);
  archivo.run("A3", m, p, "competencia", "marca/A3.txt", "Rival A", T, T, "2026-12-02T00:00:00Z");
  db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, estado, entrada_json, creado_en, actualizado_en) VALUES ('J1', ?, ?, 'transcribir', 'hecho', '{}', ?, ?)").run(m, p, T, T);
  return { db, marca_id: m, persona_id: p };
}

const indices = (db: ReturnType<typeof abrirBase>, tabla: string) =>
  (db.pragma(`index_list(${tabla})`) as { name: string }[]).map((i) => ({
    nombre: i.name,
    columnas: (db.pragma(`index_info(${i.name})`) as { seqno: number; name: string }[]).sort((a, b) => a.seqno - b.seqno).map((c) => c.name),
  }));

describe("migración 0005 (regla 43)", () => {
  it("existe y se aplica sobre una base con datos sin perder filas", () => {
    const { db } = baseAntesDe0005();
    const antes = db.prepare("SELECT * FROM archivo_marca ORDER BY id").all();
    const nuevas = aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(nuevas.some((n) => n.startsWith("0005_"))).toBe(true);
    // Sin `nombre`, que añade la 0007 (vacío en lo ya subido).
    const despues = (db.prepare("SELECT * FROM archivo_marca ORDER BY id").all() as Record<string, unknown>[]).map(({ nombre, ...resto }) => (expect(nombre).toBeNull(), resto));
    expect(despues).toEqual(antes);
    expect(db.prepare("SELECT id, ubicacion_id FROM cuenta_social").all()).toEqual([{ id: "C1", ubicacion_id: "U2" }]);
    expect(db.prepare("SELECT id, estado FROM trabajo").all()).toEqual([{ id: "J1", estado: "hecho" }]);
    expect(db.pragma("foreign_key_check")).toEqual([]);
    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("crea los índices de metrica, publicacion y trabajo (PRAGMA index_list)", () => {
    const { db } = baseAntesDe0005();
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(indices(db, "metrica").map((i) => i.columnas)).toContainEqual(["marca_id", "publicacion_id", "leida_en"]);
    expect(indices(db, "publicacion").map((i) => i.columnas)).toContainEqual(["cuenta_social_id", "estado"]);
    // trabajo(estado): lo sirve un índice que empieza por `estado` (idx_trabajo_estado de 0001 es (estado, pesado)).
    expect(indices(db, "trabajo").some((i) => i.columnas[0] === "estado")).toBe(true);
  });

  it("ubicacion.marca_id existe, admite vacío y queda rellena con la única marca", () => {
    const { db, marca_id } = baseAntesDe0005();
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    const col = (db.pragma("table_info(ubicacion)") as { name: string; notnull: number }[]).find((c) => c.name === "marca_id");
    expect(col).toBeDefined();
    expect(col!.notnull).toBe(0);
    expect(db.prepare("SELECT id, marca_id FROM ubicacion ORDER BY id").all()).toEqual([
      { id: "U1", marca_id },
      { id: "U2", marca_id },
    ]);
    db.prepare("INSERT INTO ubicacion (id, ciudad, pais, creado_en, actualizado_en) VALUES ('U3', 'X', 'Y', ?, ?)").run(T, T);
    expect(db.prepare("SELECT marca_id FROM ubicacion WHERE id = 'U3'").get()).toEqual({ marca_id: null });
  });

  it("archivo_marca.tipo admite 'tono' y sigue rechazando lo demás", () => {
    const { db, marca_id, persona_id } = baseAntesDe0005();
    const tono = db.prepare("INSERT INTO archivo_marca (id, marca_id, persona_id, tipo, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'marca/x.md', ?, ?)");
    expect(() => tono.run("A9", marca_id, persona_id, "tono", T, T)).toThrow(/CHECK/);
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    const tono2 = db.prepare("INSERT INTO archivo_marca (id, marca_id, persona_id, tipo, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'marca/x.md', ?, ?)");
    tono2.run("A9", marca_id, persona_id, "tono", T, T);
    expect(() => tono2.run("A10", marca_id, persona_id, "otro", T, T)).toThrow(/CHECK/);
    expect(() => tono2.run("A11", "no-existe", persona_id, "tono", T, T)).toThrow(/FOREIGN KEY/);
  });

  it("sobre una base vacía también vale (instalación nueva)", () => {
    const db = abrirBase(":memory:");
    expect(aplicarMigraciones(db, CARPETA_MIGRACIONES).some((n) => n.startsWith("0005_"))).toBe(true);
    expect(db.prepare("SELECT COUNT(*) n FROM ubicacion").get()).toEqual({ n: 0 });
  });

  it("P15: con publicaciones y métricas dentro, las conserva tal cual y las lecturas usan los índices nuevos", () => {
    const { db, marca_id, persona_id } = baseAntesDe0005();
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B1', ?, ?, 'archivo', ?, ?)").run(marca_id, persona_id, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'B1', 0, 30, ?, ?)").run(marca_id, persona_id, T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en) VALUES ('V1', ?, ?, 'K1', 'vertical_completo', 'v.mp4', 1, ?, ?)").run(marca_id, persona_id, T, T);
    const pub = db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, 'V1', 'C1', 'trial', ?, ?, ?)");
    pub.run("P1", marca_id, persona_id, "publicada", T, T);
    pub.run("P2", marca_id, persona_id, "fallida", T, T);
    const met = db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, 'P1', ?, ?, ?, ?)");
    met.run("M1", marca_id, persona_id, "2026-12-02T00:00:00Z", 100, T, T);
    met.run("M2", marca_id, persona_id, "2026-12-03T00:00:00Z", 250, T, T);
    const antes = { p: db.prepare("SELECT * FROM publicacion ORDER BY id").all(), m: db.prepare("SELECT * FROM metrica ORDER BY id").all() };

    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    // Sin `retirada_en` (0010), `texto` (0011), `al_feed_en`/`al_feed_por` (0026) ni `url` (0039), vacíos en lo que ya había.
    const despues = (db.prepare("SELECT * FROM publicacion ORDER BY id").all() as Record<string, unknown>[]).map(({ retirada_en, texto, al_feed_en, al_feed_por, url, ...resto }) => (expect(retirada_en).toBeNull(), expect(texto).toBeNull(), expect(al_feed_en).toBeNull(), expect(al_feed_por).toBeNull(), expect(url).toBeNull(), resto));
    expect(despues).toEqual(antes.p);
    expect(db.prepare("SELECT * FROM metrica ORDER BY id").all()).toEqual(antes.m);
    expect(db.pragma("foreign_key_check")).toEqual([]);
    const plan = (sql: string) => JSON.stringify(db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all());
    expect(plan("SELECT vistas FROM metrica WHERE marca_id = 'x' AND publicacion_id = 'P1' ORDER BY leida_en DESC")).toContain("idx_metrica_marca_publicacion");
    expect(plan("SELECT id FROM publicacion WHERE cuenta_social_id = 'C1' AND estado = 'publicada'")).toContain("idx_publicacion_cuenta_estado");
  });

  it("P15: ubicacion.marca_id se rellena con la primera marca NO borrada, aunque haya una borrada antes", () => {
    const { db, marca_id } = baseAntesDe0005();
    // Una marca borrada con un id que va antes (orden por id) que la de la cuenta.
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en, eliminado_en) VALUES ('00000000000000000000000000', 'Vieja', ?, ?, ?)").run(T, T, T);
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(db.prepare("SELECT DISTINCT marca_id FROM ubicacion").all()).toEqual([{ marca_id }]);
  });
});
