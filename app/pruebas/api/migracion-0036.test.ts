// Competencia visual (diseño 2026-12-18 §2.1): la migración 0036 añade las columnas del reel (id externo, pie, fecha,
// likes, comentarios y de dónde sale su foto), cuándo se buscó la cuenta y de qué reel se clonó un estilo.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirBase } from "@/lib/base";
import { aplicarMigraciones } from "@/lib/migraciones";
import { crearCuenta } from "@/lib/sesion";
import { CARPETA_MIGRACIONES } from "../ayuda";

const T = "2026-12-01T00:00:00Z";

function baseAntesDe(numero: string) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), `mclips-${numero}-`));
  for (const f of fs.readdirSync(CARPETA_MIGRACIONES).filter((f) => /^\d{4}_.+\.sql$/.test(f) && f < numero)) {
    fs.copyFileSync(path.join(CARPETA_MIGRACIONES, f), path.join(carpeta, f));
  }
  const db = abrirBase(":memory:");
  aplicarMigraciones(db, carpeta);
  return db;
}

const columnas = (db: ReturnType<typeof abrirBase>, tabla: string) => (db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[]).map((c) => c.name);

describe("migración 0036 (competencia visual)", () => {
  it("añade las columnas, el CHECK de fotograma_origen y el índice parcial sin perder datos", () => {
    const db = baseAntesDe("0036");
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const m = c.marca.id;
    const p = c.persona.id;
    db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, media_vistas, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'instagram', 'rival', 100, ?, ?)").run(m, p, T, T);
    db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, vistas, veces_sobre_media, creado_en, actualizado_en) VALUES ('V1', ?, ?, 'K1', 'https://www.instagram.com/reel/a/', 300, 3, ?, ?)").run(m, p, T, T);
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES ('E1', ?, ?, 'Uno', 'estilos/E1', 'reelkit', 'validado', ?, ?)").run(m, p, T, T);

    const nuevas = aplicarMigraciones(db, CARPETA_MIGRACIONES);
    expect(nuevas).toContain("0036_competencia_visual.sql");

    expect(columnas(db, "video_competencia")).toEqual(expect.arrayContaining(["id_externo", "texto", "publicado_en", "likes", "comentarios", "fotograma_origen"]));
    expect(columnas(db, "cuenta_competencia")).toContain("ultima_busqueda_en");
    expect(columnas(db, "estilo")).toContain("video_competencia_id");

    // Los datos viejos siguen y las columnas nuevas nacen vacías.
    expect(db.prepare("SELECT vistas, veces_sobre_media, fotograma_origen, id_externo FROM video_competencia WHERE id = 'V1'").get()).toEqual({ vistas: 300, veces_sobre_media: 3, fotograma_origen: null, id_externo: null });
    expect(db.prepare("SELECT usuario, media_vistas, ultima_busqueda_en FROM cuenta_competencia WHERE id = 'K1'").get()).toEqual({ usuario: "rival", media_vistas: 100, ultima_busqueda_en: null });
    expect(db.prepare("SELECT nombre, video_competencia_id FROM estilo WHERE id = 'E1'").get()).toEqual({ nombre: "Uno", video_competencia_id: null });

    // fotograma_origen solo admite 'video', 'imagen' o NULL.
    db.prepare("UPDATE video_competencia SET fotograma_origen = 'video' WHERE id = 'V1'").run();
    db.prepare("UPDATE video_competencia SET fotograma_origen = 'imagen' WHERE id = 'V1'").run();
    db.prepare("UPDATE video_competencia SET fotograma_origen = NULL WHERE id = 'V1'").run();
    expect(() => db.prepare("UPDATE video_competencia SET fotograma_origen = 'otro' WHERE id = 'V1'").run()).toThrow();

    const indice = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'ix_estilo_video_competencia'").get() as { sql: string } | undefined;
    expect(indice?.sql).toMatch(/WHERE video_competencia_id IS NOT NULL/);
  });

  it("trae la cabecera «Para deshacerla»", () => {
    const sql = fs.readFileSync(path.join(CARPETA_MIGRACIONES, "0036_competencia_visual.sql"), "utf8");
    expect(sql).toMatch(/Para deshacerla/);
  });
});

describe("listados de Competencia con las columnas de 0036", () => {
  it("listarVideosCompetencia sigue por veces_sobre_media DESC y trae red, usuario, estilo_id y fotograma_url", async () => {
    const { listarVideosCompetencia, listarCompetencia } = await import("@/lib/competencia");
    const db = abrirBase(":memory:");
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const m = c.marca.id;
    const p = c.persona.id;
    db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, media_vistas, ultima_busqueda_en, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'tiktok', 'rival', 100, '2026-12-17T10:00:00Z', ?, ?)").run(m, p, T, T);
    const video = db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, vistas, veces_sobre_media, fotograma_origen, texto, creado_en, actualizado_en) VALUES (?, ?, ?, 'K1', ?, ?, ?, ?, ?, ?, ?)");
    video.run("V1", m, p, "https://www.tiktok.com/@rival/video/1", 100, 1, null, null, T, T);
    video.run("V2", m, p, "https://www.tiktok.com/@rival/video/2", 500, 5, "video", "Pie", T, T);
    video.run("V3", m, p, "https://www.tiktok.com/@rival/video/3", null, null, "imagen", null, T, T);
    video.run("V4", m, p, "https://www.tiktok.com/@rival/video/4", 300, 3, null, null, T, T);
    const estilo = db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, video_competencia_id, eliminado_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?, ?, ?)");
    estilo.run("E0", m, p, "Borrado", "estilos/E0", "V4", T, T, T);
    estilo.run("E1", m, p, "Clon", "estilos/E1", "V2", null, T, T);

    const videos = listarVideosCompetencia(db, m);
    expect(videos.map((v) => v.id)).toEqual(["V2", "V4", "V1", "V3"]);
    const v2 = videos[0];
    expect(v2).toMatchObject({ red: "tiktok", usuario: "rival", estilo_id: "E1", fotograma_origen: "video", fotograma_url: "/api/videos-competencia/V2/fotograma", texto: "Pie" });
    expect(videos[1]).toMatchObject({ estilo_id: null, fotograma_url: null });
    expect(videos[3].fotograma_url).toBe("/api/videos-competencia/V3/fotograma");
    expect(listarVideosCompetencia(db, m, "K1")).toHaveLength(4);

    expect(listarCompetencia(db, m)).toEqual([
      expect.objectContaining({ id: "K1", red: "tiktok", ultima_busqueda_en: "2026-12-17T10:00:00Z", virales: 2 }),
    ]);
  });
});

describe("contarLlamada con servicio (Claude desde Competencia)", () => {
  it("deja una fila con el servicio pedido y cuenta en llamadasClaudeHoy; sin servicio sigue siendo claude_ganchos", async () => {
    const { contarLlamada, llamadasClaudeHoy } = await import("@/lib/ganchos-aprenden");
    const db = abrirBase(":memory:");
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const ids = { marca_id: c.marca.id, persona_id: c.persona.id };
    contarLlamada(db, ids, "gancho reel V1", "claude_competencia");
    contarLlamada(db, ids, "ganchos clip C1");
    expect(db.prepare("SELECT servicio, creditos, referencia FROM credito_gasto ORDER BY servicio").all()).toEqual([
      { servicio: "claude_competencia", creditos: 1, referencia: "gancho reel V1" },
      { servicio: "claude_ganchos", creditos: 1, referencia: "ganchos clip C1" },
    ]);
    expect(llamadasClaudeHoy(db, ids.marca_id)).toBe(2);
  });
});
