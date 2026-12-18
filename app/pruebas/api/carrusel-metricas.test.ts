// C7: una publicación de carrusel (carrusel_id, version_id null) no rompe Métricas, Ganadores, las dudosas ni la lista
// de publicaciones. Todo con Zernio simulado (grabadas).
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as publicaciones from "@/app/api/publicaciones/route";
import * as ganadoresRuta from "@/app/api/ganadores/route";
import { calcularGanadores, leerMetricasAhora, marcarGanadorManual, listarMetricas } from "@/lib/metricas";
import { resolverDudosas } from "@/lib/publicaciones";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

const hace = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString().replace(/\.\d+Z$/, "Z");

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'x', 'Z1', 'a', 'a')").run(cuenta, ids.marca_id, ids.persona_id);
});

function carrusel(): string {
  const id = nuevoId();
  const t = hace(100);
  db.prepare("INSERT INTO carrusel (id, marca_id, persona_id, origen, nombre, fase, slides, creado_en, actualizado_en) VALUES (?, ?, ?, 'guion', ?, 'cerrado', 3, ?, ?)").run(id, ids.marca_id, ids.persona_id, `c_${id.toLowerCase()}`, t, t);
  return id;
}

function pubCarrusel(o: { zernio?: string | null; estado?: string; publicada_hace_h?: number; vistas?: number; texto?: string | null; actualizado_hace_h?: number }): string {
  const p = nuevoId();
  const t = hace(o.actualizado_hace_h ?? 100);
  db.prepare(
    "INSERT INTO publicacion (id, marca_id, persona_id, carrusel_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, texto, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'normal', ?, ?, ?, ?, ?, ?)",
  ).run(p, ids.marca_id, ids.persona_id, carrusel(), cuenta, o.estado ?? "publicada", o.zernio === undefined ? `Z${p}` : o.zernio, o.publicada_hace_h === undefined ? null : hace(o.publicada_hace_h), o.texto === undefined ? "Texto" : o.texto, t, t);
  if (o.vistas !== undefined) {
    const l = hace(1);
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, p, l, o.vistas, l, l);
  }
  return p;
}

describe("C7 · un carrusel publicado en Métricas, Ganadores y la lista", () => {
  it("GET /api/publicaciones lo lista con carrusel_id y version_id null", async () => {
    const p = pubCarrusel({ publicada_hace_h: 5 });
    const l = (await (await publicaciones.GET(peticion("GET", "/api/publicaciones", { cookie }))).json()).publicaciones;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id: p, version_id: null, carrusel_id: expect.any(String), estado: "publicada" });
  });

  it("la lectura de métricas lo lee como a un Reel (por su id de Zernio)", async () => {
    const p = pubCarrusel({ publicada_hace_h: 5, zernio: "65f1c0a9e2b5af0012ab34cd" });
    const r = await leerMetricasAhora(db, ids, { simular: true });
    expect(r).toMatchObject({ lecturas: 1, sin_datos: [] });
    expect(listarMetricas(db, ids.marca_id, p)[0]).toMatchObject({ publicacion_id: p, vistas: 14800 });
  });

  it("Ganadores: cuenta para el reparto pero no es ganador (no tiene huella de vídeo) y no se puede marcar a mano", async () => {
    const pubs = [1000, 2000, 3000, 4000].map((vistas) => pubCarrusel({ publicada_hace_h: 72, vistas }));
    const top = pubCarrusel({ publicada_hace_h: 72, vistas: 99_000 });
    const g = calcularGanadores(db, ids.marca_id);
    expect(g.aviso).toBeNull();
    expect(Object.keys(g.p80)).toHaveLength(1);
    expect(g.ganadores).toEqual([]);
    const r = await ganadoresRuta.GET(peticion("GET", "/api/ganadores", { cookie }));
    expect(r.status).toBe(200);
    expect(() => marcarGanadorManual(db, ids, top)).toThrowError(expect.objectContaining({ codigo: "sin_huella" }));
    void pubs;
  });

  it("una dudosa de carrusel (pendiente sin id) se resuelve como las de vídeo: pasadas 24 h sin aparecer, fallida", async () => {
    const p = pubCarrusel({ estado: "pendiente", zernio: null, texto: "Texto que no está en Zernio", actualizado_hace_h: 30 });
    const r = await resolverDudosas(db, ids, { simular: true });
    expect(r.fallidas).toEqual([p]);
  });
});
