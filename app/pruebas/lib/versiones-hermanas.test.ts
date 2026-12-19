// Diseño 2026-12-18 §1 y §3.1: `opcionesDeVersiones` manda al motor las versiones ya hechas del mismo clip original con
// OTROS estilos (`hermanas`, de la última tanda «versiones» hecha de cada edición, leídas de trabajo.resultado_json, sin
// migración) y el acento y la letra de la marca (`marca`), si tiene branding. Nada de otra marca se cuela.
import { describe, it, expect } from "vitest";
import { prepararApp } from "../ayuda";
import { opcionesDeVersiones } from "@/lib/versiones-opciones";
import { guardarBranding } from "@/lib/branding";
import type { ClipPublico } from "@/lib/brutos";

const T = "2026-12-10T10:00:00.000Z";
const hex = (c: string) => c.repeat(16);
const COLORES = { accent: "#FFD400", good: "#16A34A", bad: "#E5322D", ink: "#111111" };

function base() {
  const { db } = prepararApp();
  db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
  for (const m of ["M", "M2"]) db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, ?, ?, ?)").run(m, m, T, T);
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', 'M', 'P', 'archivo', ?, ?)").run(T, T);
  const clip = (id: string, marca = "M"): ClipPublico => {
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, 'P', 'B', 0, 30, ?, ?)").run(id, marca, T, T);
    return { id, bruto_id: "B", inicio_s: 0, fin_s: 30, puntuacion: null, ruta: null, creado_en: T };
  };
  const estilo = (id: string, marca = "M") =>
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, 'P', ?, 'e', 'reelkit', 'validado', ?, ?)").run(id, marca, id, T, T);
  let numero = 0;
  const edicion = (clip_id: string, estilo_id: string, o: { marca?: string; estado?: string; origen?: string } = {}) =>
    db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, numero, estilo_id, carpeta, origen, clip_id, estado, creado_en, actualizado_en) VALUES (?, ?, 'P', 'C0', ?, ?, 'ediciones/x', ?, ?, ?, ?, ?)")
      .run(`E-${clip_id}`, o.marca ?? "M", ++numero, estilo_id, o.origen ?? "estilo", clip_id, o.estado ?? "hecha", T, T);
  let n = 0;
  /** Una tanda «versiones» de un clip con 5 versiones; `c` es la letra de sus huellas y `r` la primera receta. */
  const tanda = (clip_id: string, c: string, r: number, o: { marca?: string; estado?: string; creado_en?: string; versiones?: unknown[] } = {}) => {
    const versiones = o.versiones ?? [0, 1, 2, 3, 4].map((i) => ({
      numero: i + 1, formato: "base", huella_dhash: [hex(c), hex(c)], huella_amplia: Array(8).fill(hex(c)), gancho: `G${c}${i}`,
      cambios: { receta: `r${String(r + i).padStart(2, "0")}`, orden_tramos: [i, 0, 2], tono: 1 },
    }));
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, resultado_json, creado_en, actualizado_en) VALUES (?, ?, 'P', 'versiones', 1, ?, ?, ?, ?, ?)")
      .run(`T${++n}`, o.marca ?? "M", o.estado ?? "hecho", JSON.stringify({ dominio: { clip_id } }), JSON.stringify({ datos: { versiones } }), o.creado_en ?? T, T);
  };
  return { db, clip, estilo, edicion, tanda };
}

describe("opcionesDeVersiones · hermanas", () => {
  it("las versiones de la última tanda hecha de cada edición del mismo clip original con otro estilo", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    clip("C0");
    const c1 = clip("C1"), c2 = clip("C2");
    clip("C3");
    ["S1", "S2", "S3"].forEach((e) => estilo(e));
    edicion("C1", "S1");
    edicion("C2", "S2");
    edicion("C3", "S3", { estado: "fallida" }); // no está hecha: no cuenta
    tanda("C2", "a", 1, { creado_en: "2026-12-09T00:00:00.000Z" }); // vieja: no cuenta
    tanda("C2", "b", 6);
    tanda("C2", "c", 11, { estado: "fallido", creado_en: "2026-12-11T00:00:00.000Z" }); // fallida: no cuenta
    tanda("C1", "d", 16); // la propia: no cuenta
    tanda("C3", "e", 21);

    const h = opcionesDeVersiones(db, "M", c1, "Tres claves").hermanas as Record<string, unknown>[];
    expect(h).toHaveLength(5);
    expect(h[0]).toEqual({ huella_dhash: [hex("b"), hex("b")], huella_amplia: Array(8).fill(hex("b")), receta: "r06", orden: [0, 0, 2], gancho: "Gb0", numero: 1 });
    expect(h.map((x) => x.receta)).toEqual(["r06", "r07", "r08", "r09", "r10"]);
    // desde la otra edición se ve la primera
    expect((opcionesDeVersiones(db, "M", c2, null).hermanas as { receta: string }[]).map((x) => x.receta)).toEqual(["r16", "r17", "r18", "r19", "r20"]);
  });

  it("D3: las demás ediciones del mismo clip original son hermanas sea cual sea su estilo (el mismo y NULL incluidos)", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    const c0 = clip("C0"), c1 = clip("C1");
    clip("C1b");
    clip("C1c");
    ["S1", "S2"].forEach((e) => estilo(e));
    clip("C2");
    edicion("C1", "S1");
    edicion("C1b", "S1", { origen: "chat" }); // la edición 2 nace del chat sobre la 1: mismo estilo
    db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, numero, estilo_id, carpeta, origen, clip_id, estado, creado_en, actualizado_en) VALUES ('E-C1c', 'M', 'P', 'C0', 99, NULL, 'ediciones/x', 'chat', 'C1c', 'hecha', ?, ?)").run(T, T);
    edicion("C2", "S2");
    tanda("C1b", "a", 1);
    tanda("C1c", "c", 11);
    tanda("C2", "b", 6);
    expect((opcionesDeVersiones(db, "M", c1, null).hermanas as unknown[])).toHaveLength(15);
    expect((opcionesDeVersiones(db, "M", c0, null).hermanas as unknown[])).toHaveLength(15);
  });

  it("V1: una versión de antes del catálogo (sin receta) la deduce de la velocidad y el recorte (r01–r05)", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    clip("C0");
    const c1 = clip("C1");
    clip("C2");
    ["S1", "S2"].forEach((e) => estilo(e));
    edicion("C1", "S1");
    edicion("C2", "S2");
    const v = (velocidad: number, recorte_final_s: number) =>
      ({ formato: "base", huella_dhash: [hex("a"), hex("a")], cambios: { velocidad, recorte_final_s, encuadre: [0.7, "abajo"] } });
    tanda("C2", "a", 1, { versiones: [v(1, 0), v(1.04, 0.4), v(1.08, 0.8), v(0.96, 1.2), v(1.12, 1.6), v(1.02, 0.6)] });
    expect((opcionesDeVersiones(db, "M", c1, null).hermanas as { receta: string | null }[]).map((x) => x.receta))
      .toEqual(["r01", "r02", "r03", "r04", "r05", null]);
  });

  it("sin hermanas no hay clave; las versiones mal formadas se saltan y la huella amplia que falta va como null", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    clip("C0");
    const c1 = clip("C1");
    clip("C2");
    ["S1", "S2"].forEach((e) => estilo(e));
    edicion("C1", "S1");
    expect(opcionesDeVersiones(db, "M", c1, null)).not.toHaveProperty("hermanas");
    edicion("C2", "S2");
    tanda("C2", "a", 1, { versiones: [
      { formato: "base", huella_dhash: [hex("a"), hex("a")], gancho: null, cambios: { orden_tramos: [0, 1, 2] } }, // de antes de la tanda 3
      { formato: "base", huella_dhash: "no", cambios: {} },
      { formato: "base", huella_dhash: [hex("a"), hex("a")], huella_amplia: [hex("a")], cambios: {} },
      7,
    ] });
    expect(opcionesDeVersiones(db, "M", c1, null).hermanas).toEqual([
      { huella_dhash: [hex("a"), hex("a")], huella_amplia: null, receta: null, orden: [0, 1, 2], gancho: null, numero: null },
      { huella_dhash: [hex("a"), hex("a")], huella_amplia: null, receta: null, orden: null, gancho: null, numero: null },
    ]);
  });

  it("nada de otra marca se cuela", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    clip("C0");
    const c1 = clip("C1");
    clip("CX", "M2");
    estilo("S1");
    estilo("S9", "M2");
    edicion("C1", "S1");
    edicion("CX", "S9", { marca: "M2" });
    tanda("CX", "a", 1, { marca: "M2" });
    expect(opcionesDeVersiones(db, "M", c1, null)).not.toHaveProperty("hermanas");
  });

  it("una edición borrada del mismo clip original no cuenta, ni la de otra marca con el mismo origen", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    clip("C0");
    const c1 = clip("C1");
    clip("C2");
    clip("CX", "M2");
    estilo("S1");
    estilo("S9", "M2");
    edicion("C1", "S1");
    edicion("C2", "S1");
    db.prepare("UPDATE edicion SET eliminado_en = ? WHERE clip_id = 'C2'").run(T);
    edicion("CX", "S9", { marca: "M2" }); // mismo clip_origen_id (C0), otra marca
    tanda("C2", "a", 1);
    tanda("CX", "b", 6, { marca: "M2" });
    expect(opcionesDeVersiones(db, "M", c1, null)).not.toHaveProperty("hermanas");
  });

  it("como mucho 40, las de las tandas más recientes", () => {
    const { db, clip, estilo, edicion, tanda } = base();
    clip("C0");
    const c1 = clip("C1");
    estilo("S1");
    edicion("C1", "S1");
    for (let i = 0; i < 9; i++) {
      clip(`D${i}`);
      estilo(`SD${i}`);
      edicion(`D${i}`, `SD${i}`);
      tanda(`D${i}`, "0123456789"[i], 1, { creado_en: `2026-12-1${i}T00:00:00.000Z` });
    }
    const h = opcionesDeVersiones(db, "M", c1, null).hermanas as { huella_dhash: string[] }[];
    expect(h).toHaveLength(40);
    expect(h.some((x) => x.huella_dhash[0] === hex("0"))).toBe(false); // la más vieja se queda fuera
  });
});

describe("opcionesDeVersiones · marca", () => {
  it("con branding, el acento y la letra; sin letra, solo el acento", () => {
    const { db, clip } = base();
    const c = clip("C0");
    guardarBranding("M", { ...COLORES, letra: "Poppins" });
    expect(opcionesDeVersiones(db, "M", c, null).marca).toEqual({ accent: "#FFD400", letra: "Poppins" });
    guardarBranding("M", COLORES);
    expect(opcionesDeVersiones(db, "M", c, null).marca).toEqual({ accent: "#FFD400" });
  });

  it("sin branding no hay marca, y el de otra marca no se cuela", () => {
    const { db, clip } = base();
    const c = clip("C0");
    expect(opcionesDeVersiones(db, "M", c, null)).not.toHaveProperty("marca");
    guardarBranding("M2", COLORES);
    expect(opcionesDeVersiones(db, "M", c, null)).not.toHaveProperty("marca");
  });
});
