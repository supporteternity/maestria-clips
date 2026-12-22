// EV-1 (revisión 21-dic): si el clip es la salida de una edición, ya lleva el gancho de reelkit quemado. La app se lo dice
// al motor de versiones (`gancho_hasta_s`) para que no pinte su título encima; a un clip normal no se lo dice.
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { prepararApp } from "../ayuda";
import { opcionesDeVersiones } from "@/lib/versiones-opciones";
import type { ClipPublico } from "@/lib/brutos";

const T = "2026-12-10T10:00:00.000Z";

function base() {
  const { db, datos } = prepararApp();
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
  db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'M', ?, ?)").run(T, T);
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', 'M', 'P', 'archivo', ?, ?)").run(T, T);
  const clip = (id: string): ClipPublico => {
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, 'M', 'P', 'B', 0, 30, ?, ?)").run(id, T, T);
    return { id, bruto_id: "B", inicio_s: 0, fin_s: 30, puntuacion: null, ruta: null, creado_en: T };
  };
  let numero = 0;
  const edicion = (clip_id: string, eliminado_en: string | null = null) =>
    db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, numero, carpeta, origen, clip_id, estado, creado_en, actualizado_en, eliminado_en) VALUES (?, 'M', 'P', 'C0', ?, 'ediciones/x', 'estilo', ?, 'hecha', ?, ?, ?)")
      .run(`E-${clip_id}`, ++numero, clip_id, T, T, eliminado_en);
  /** El trabajo reelkit que creó el clip, con su proyecto (spec, transcripción y segmentos) en la carpeta de datos. */
  const reel = (clip_id: string, spec: unknown) => {
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, 'M', 'P', 'reelkit', 1, 'hecho', '{}', ?, ?, ?)")
      .run(`R-${clip_id}`, JSON.stringify({ datos: { clip_id } }), T, T);
    const carpeta = path.join(datos, "trabajos", `R-${clip_id}`, "salida", "proyecto");
    fs.mkdirSync(carpeta, { recursive: true });
    fs.writeFileSync(path.join(carpeta, "spec.json"), JSON.stringify(spec));
    fs.writeFileSync(path.join(carpeta, "segments.json"), JSON.stringify({ speed: 1, segments: [[0, 30]] }));
    const words = Array.from({ length: 20 }, (_, i) => ({ text: `p${i}.`, start: 0.4 + i, end: 0.4 + i + 0.5 }));
    fs.writeFileSync(path.join(carpeta, "transcript.json"), JSON.stringify({ words }));
  };
  return { db, clip, edicion, reel };
}

describe("opcionesDeVersiones · gancho quemado (EV-1)", () => {
  it("un clip normal no lleva gancho_hasta_s", () => {
    const { db, clip } = base();
    expect(opcionesDeVersiones(db, "M", clip("C0"), "Título")).not.toHaveProperty("gancho_hasta_s");
  });

  it("un clip editado lleva hasta dónde va su gancho: la primera palabra más spec.hook.dur", () => {
    const { db, clip, edicion, reel } = base();
    clip("C0");
    const c = clip("C1");
    edicion("C1");
    reel("C1", { hook: { dur: 2.5 } });
    expect(opcionesDeVersiones(db, "M", c, "Título").gancho_hasta_s).toBe(2.9);
  });

  it("un clip editado lleva también dónde empieza su cierre quemado (cierre_desde_s, del spec.cta)", () => {
    const { db, clip, edicion, reel } = base();
    clip("C0");
    const c = clip("C1"), n = clip("C2");
    edicion("C1");
    reel("C1", { hook: { dur: 2 }, cta: { t: 18.5, box_at: 18.8, type_at: 19, dm_at: 19.5 } });
    reel("C2", { hook: { dur: 2 }, cta: { t: 18.5 } }); // sin fila en edicion: no es un clip editado
    expect(opcionesDeVersiones(db, "M", c, null).cierre_desde_s).toBe(18.5);
    expect(opcionesDeVersiones(db, "M", n, null)).not.toHaveProperty("cierre_desde_s");
  });

  it("sin spec.cta, no lleva cierre_desde_s", () => {
    const { db, clip, edicion, reel } = base();
    clip("C0");
    const c = clip("C1");
    edicion("C1");
    reel("C1", { hook: { dur: 2 } });
    expect(opcionesDeVersiones(db, "M", c, null)).not.toHaveProperty("cierre_desde_s");
  });

  // Réplica idéntica P1 (22-dic): el rótulo fijo es el gancho quemado de la edición; el título no se pinta encima mientras
  // dura (con «final» o «cierre», hasta el tope del motor de versiones, 30 s).
  it("con spec.rotulo, hasta donde dura el rótulo", () => {
    const { db, clip, edicion, reel } = base();
    clip("C0");
    const [a, b, c] = [clip("C1"), clip("C2"), clip("C3")];
    for (const id of ["C1", "C2", "C3"]) edicion(id);
    reel("C1", { hook: { dur: 2 }, rotulo: { hasta: 12.5 } });
    reel("C2", { rotulo: { hasta: "final" } });
    reel("C3", { formato: "texto_musica" });
    expect(opcionesDeVersiones(db, "M", a, null).gancho_hasta_s).toBe(12.5);
    expect(opcionesDeVersiones(db, "M", b, null).gancho_hasta_s).toBe(30);
    expect(opcionesDeVersiones(db, "M", c, null).gancho_hasta_s).toBe(30);
  });

  it("sin spec.hook que leer, 3 s; con la edición borrada, nada", () => {
    const { db, clip, edicion } = base();
    clip("C0");
    const c = clip("C1"), d = clip("C2");
    edicion("C1");
    edicion("C2", T);
    expect(opcionesDeVersiones(db, "M", c, null).gancho_hasta_s).toBe(3);
    expect(opcionesDeVersiones(db, "M", d, null)).not.toHaveProperty("gancho_hasta_s");
  });
});

describe("opcionesDeVersiones · sin cierre (revisión adversarial A4)", () => {
  it("con cta.activo false no lleva cierre_desde_s aunque el spec traiga cta.t", () => {
    const { db, clip, edicion, reel } = base();
    clip("C0");
    const c = clip("C1");
    edicion("C1");
    reel("C1", { hook: { dur: 2 }, cta: { t: 18.5, activo: false } });
    expect(opcionesDeVersiones(db, "M", c, null)).not.toHaveProperty("cierre_desde_s");
  });
});
