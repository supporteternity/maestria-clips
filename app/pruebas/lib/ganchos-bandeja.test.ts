// Decisión 3.6: la publicación sube al central con el gancho quemado de su versión (publicacion.gancho, gancho_origen y
// gancho_tipo, central 20261223000100). Sin gancho (versiones de antes, carruseles) las claves no van: la fila es la de
// siempre.
import { describe, it, expect, afterEach } from "vitest";
import { prepararApp } from "../ayuda";
import { filaPublicacion, alEtiquetarGancho } from "@/lib/central/bandeja";
import { activarModoCentral, desactivarModoCentral } from "../doble-central";

const T = "2026-12-10T10:00:00.000Z";

function base() {
  const { db } = prepararApp();
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
  db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'Maestria', ?, ?)").run(T, T);
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', 'M', 'P', 'archivo', ?, ?)").run(T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C', 'M', 'P', 'B', 0, 30, ?, ?)").run(T, T);
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('CS', 'M', 'P', 'instagram', 'yo', ?, ?)").run(T, T);
  const version = (id: string, gancho: string | null, origen: string | null, tipo: string | null) =>
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, huella_dhash, gancho_pantalla, gancho_origen, gancho_tipo, creado_en, actualizado_en) VALUES (?, 'M', 'P', 'C', 'base', 'h', ?, ?, ?, ?, ?)").run(id, gancho, origen, tipo, T, T);
  const publicacion = (id: string, v: string, estado = "publicada", publicada_en: string | null = T) =>
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, 'M', 'P', ?, 'CS', 'trial', ?, ?, ?, ?)").run(id, v, estado, publicada_en, T, T);
  return { db, version, publicacion };
}

describe("filaPublicacion con el gancho quemado", () => {
  it("lleva gancho, gancho_origen y gancho_tipo de la versión", () => {
    const { db, version, publicacion } = base();
    version("V1", "Esto cambia cómo grabas", "ia", "pregunta");
    publicacion("P1", "V1");
    expect(filaPublicacion(db, "P1")).toMatchObject({ id: "P1", gancho: "Esto cambia cómo grabas", gancho_origen: "ia", gancho_tipo: "pregunta" });
  });

  it("sin gancho quemado no lleva esas claves (la fila de siempre)", () => {
    const { db, version, publicacion } = base();
    version("V2", null, null, "dato");
    publicacion("P2", "V2");
    const f = filaPublicacion(db, "P2")!;
    expect(f).not.toHaveProperty("gancho");
    expect(f).not.toHaveProperty("gancho_origen");
    expect(f).not.toHaveProperty("gancho_tipo");
  });
});

// La etiqueta llega después de publicar (trabajo «ganchos»): la publicación que ya subió vuelve a la bandeja con su
// gancho_tipo, que el central deja rellenar si iba vacío (publicacion_proteger, 20261223000100).
describe("alEtiquetarGancho", () => {
  afterEach(() => desactivarModoCentral());
  const enBandeja = (db: ReturnType<typeof base>["db"]) =>
    (db.prepare("SELECT fila FROM bandeja_central WHERE tabla = 'publicacion' ORDER BY id").all() as { fila: string }[]).map((f) => JSON.parse(f.fila) as Record<string, unknown>);

  it("en modo central vuelve a subir las publicaciones ya subidas de la versión, con su gancho_tipo", () => {
    const { db, version, publicacion } = base();
    activarModoCentral();
    version("V1", "Nadie te cuenta este truco", "ia", "promesa");
    publicacion("P1", "V1");
    publicacion("P2", "V1", "pendiente", "2026-12-11T10:00:00.000Z");
    publicacion("P3", "V1", "pendiente", null);
    publicacion("P4", "V1", "fallida");
    alEtiquetarGancho(db, "V1");
    const filas = enBandeja(db);
    expect(filas.map((f) => f.id).sort()).toEqual(["P1", "P2"]);
    for (const f of filas) expect(f).toMatchObject({ gancho: "Nadie te cuenta este truco", gancho_tipo: "promesa" });
  });

  it("sin gancho quemado o en modo local, no encola nada", () => {
    const { db, version, publicacion } = base();
    version("V1", "Nadie te cuenta este truco", "ia", "promesa");
    publicacion("P1", "V1");
    alEtiquetarGancho(db, "V1");
    expect(enBandeja(db)).toHaveLength(0);
    activarModoCentral();
    version("V2", null, null, "dato");
    publicacion("P2", "V2");
    alEtiquetarGancho(db, "V2");
    expect(enBandeja(db)).toHaveLength(0);
  });
});
