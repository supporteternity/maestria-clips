// Ensayo real R3-11 (12-dic), hallazgos 4 y 6 del informe 32 §10:
// 4. El motivo con el que Zernio rechaza una publicación llegaba en inglés a Publicar y a Errores.
// 6. Varias ediciones del mismo tramo salían todas como «Clip 1 · 0:11–0:54 · editado».
import { describe, it, expect } from "vitest";
import { traducirErrorZernio } from "@/lib/errores-zernio";
import { textoErrorRegistrado } from "@/lib/errores-ui";
import { numerosDeEdicion, etiquetaClip } from "@/lib/pantallas-b";
import { etiquetaClip as etiquetaClipPublicar } from "@/lib/publicar-ui";
import { listarPublicaciones } from "@/lib/publicaciones";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";

const REAL = "instagram: Trial Reels require an Instagram account with 200+ followers. Publish as a regular Reel instead.";

describe("hallazgo 4: motivos de Zernio en el idioma de la interfaz", () => {
  it("traduce el rechazo de Trial Reel por seguidores (texto real del ensayo), también dentro de otro mensaje", () => {
    const t = traducirErrorZernio(REAL)!;
    expect(t.es).toMatch(/200 seguidores/);
    expect(t.es).toMatch(/Reel normal/);
    expect(t.en).toMatch(/200 or more followers/);
    expect(traducirErrorZernio(`Zernio no pudo publicar P1: ${REAL}`)?.es).toBe(t.es);
  });
  it("lo que no conoce no lo toca", () => {
    expect(traducirErrorZernio("instagram: Something new happened")).toBeNull();
    expect(traducirErrorZernio("")).toBeNull();
  });
  it("Errores lo enseña traducido en los dos idiomas", () => {
    expect(textoErrorRegistrado({ texto: REAL, codigo: null }, "es")).toMatch(/200 seguidores/);
    expect(textoErrorRegistrado({ texto: REAL, codigo: null }, "en")).toMatch(/200 or more followers/);
  });
  it("Publicaciones recientes lo trae en español (error) y en inglés (error_en)", () => {
    const { db } = prepararApp();
    const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
    const T = "2026-12-12T20:27:20Z";
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES ('C1', ?, ?, 'instagram', 'x', 'Z1', ?, ?)").run(c.marca.id, c.persona.id, T, T);
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B1', ?, ?, 'archivo', ?, ?)").run(c.marca.id, c.persona.id, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('K1', ?, ?, 'B1', 0, 30, ?, ?)").run(c.marca.id, c.persona.id, T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, limpio, creado_en, actualizado_en) VALUES ('V1', ?, ?, 'K1', 'base', 1, ?, ?)").run(c.marca.id, c.persona.id, T, T);
    db.prepare("INSERT INTO error_app (id, marca_id, persona_id, sitio, texto, veces, primero_en, ultimo_en, creado_en, actualizado_en) VALUES ('E1', ?, ?, 'publicar.zernio', ?, 1, ?, ?, ?, ?)").run(c.marca.id, c.persona.id, REAL, T, T, T, T);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, error_id, creado_en, actualizado_en) VALUES ('P1', ?, ?, 'V1', 'C1', 'trial', 'fallida', 'E1', ?, ?)").run(c.marca.id, c.persona.id, T, T);
    const [p] = listarPublicaciones(db, c.marca.id);
    expect(p.error).toMatch(/200 seguidores/);
    expect(p.error_en).toMatch(/200 or more followers/);
    // Reintentar fallaría igual (la cuenta no tiene 200 seguidores): no se ofrece.
    expect(p.reintentable).toBe(false);
  });
  it("un rechazo que no se arregla reintentando se marca como definitivo; uno desconocido, no", () => {
    expect(traducirErrorZernio(REAL)?.definitivo).toBe(true);
    expect(traducirErrorZernio("instagram: Something new happened")).toBeNull();
  });
});

describe("hallazgo 6 y EV-2: ediciones numeradas con su número de edición", () => {
  const clips = [
    { id: "01A", bruto_id: "B", inicio_s: 10.85, fin_s: 53.99, puntuacion: 80, edicion_numero: null },
    { id: "01C", bruto_id: "B", inicio_s: 10.85, fin_s: 53.99, puntuacion: null, edicion_numero: 2 },
    { id: "01B", bruto_id: "B", inicio_s: 10.85, fin_s: 53.99, puntuacion: null, edicion_numero: 1 },
    { id: "01D", bruto_id: "B", inicio_s: 60, fin_s: 90, puntuacion: null, edicion_numero: 3 },
    { id: "01E", bruto_id: "B", inicio_s: 10.85, fin_s: 53.99, puntuacion: null, edicion_numero: null }, // recorte, no es edición
  ];
  it("usa el número de la edición (el «ed. N» del estudio) y no cuenta el recorte sin puntuación", () => {
    const n = numerosDeEdicion(clips);
    expect(n.get("01B")).toBe(1);
    expect(n.get("01C")).toBe(2);
    expect(n.get("01D")).toBe(3);
    expect(n.has("01E")).toBe(false);
    expect(n.has("01A")).toBe(false); // el original no es una edición
  });
  it("las etiquetas de Versiones y de Publicar ya no se repiten", () => {
    const n = numerosDeEdicion(clips);
    const v = clips.map((c) => etiquetaClip(c, 0, "Clip", "editado", n.get(c.id)));
    expect(new Set(v.slice(0, 3)).size).toBe(3);
    expect(v[2]).toBe("Clip 1 · 0:11–0:54 · editado 1");
    const p = clips.map((c) => etiquetaClipPublicar(c, 0, "editado", n.get(c.id)));
    expect(new Set(p.slice(0, 3)).size).toBe(3);
    expect(p[1]).toBe("Clip 1 · 0:11–0:54 · editado 2");
    // El recorte (sin puntuación, pero sin edición) no lleva «editado» en ninguna de las dos.
    expect(etiquetaClipPublicar(clips[4], 1, "editado", n.get("01E"))).toBe("Clip 2 · 0:11–0:54");
    expect(etiquetaClip(clips[4], 1, "Clip", "editado", n.get("01E"))).toBe("Clip 2 · 0:11–0:54");
  });
  it("Versiones y Publicar pasan el número a la etiqueta", async () => {
    const fs = await import("node:fs");
    for (const f of ["BVersiones.tsx", "CPublicar.tsx"]) {
      expect(fs.readFileSync(`src/componentes/${f}`, "utf8")).toMatch(/numerosDeEdicion\(/);
    }
    // El estado «editado» de la tarjeta de Versiones también sale de la edición, no de la puntuación vacía.
    expect(fs.readFileSync("src/componentes/BVersiones.tsx", "utf8")).not.toMatch(/estadoDeLista\(clipLista, clipLista\?\.puntuacion === null\)/);
  });
});
