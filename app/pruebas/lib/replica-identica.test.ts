// Réplica idéntica (diseño 2026-12-22-replica-identica): rótulo fijo (P1), marco con franjas (P3) y formato «texto y
// música» (P5). Mismas listas y rangos que motores/reelkit/kit/engine/estilo.py (leer_replica_identica).
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { EJEMPLO_REPLICA, esErrorDeReplica, sanearReplica, validarReplica } from "@/lib/replica";
import { validarSpecCopiado } from "@/lib/spec-reelkit";
import { promptEnlace } from "@/lib/estilo-enlace";

const errores = (spec: Record<string, unknown>) => {
  const e: string[] = [];
  validarReplica(spec, e);
  return e;
};
const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));

const ROTULO_BUENO = { texto: "primera_frase", desde_s: 0.5, hasta: "cierre", y: 200, size: 72, lineas: 3, color: "#FFD400", fondo: "caja", sombra: "dura", upper: true, italic: true, salida_s: 0.4 };

describe("P1 rotulo", () => {
  it("acepta lo bueno, con hasta final, cierre o segundos", () => {
    expect(errores({ rotulo: ROTULO_BUENO })).toEqual([]);
    for (const hasta of ["final", "cierre", 0.5, 12, 60]) expect(errores({ rotulo: { hasta } })).toEqual([]);
    expect(errores({ rotulo: {} })).toEqual([]);
  });

  it("rechaza lo malo, clave a clave", () => {
    const e = errores({ rotulo: { texto: "Nadie te cuenta esto", hasta: "nunca", y: 5000, size: 10, lineas: 1.5, color: "red", fondo: "</style>", sombra: 1, upper: "sí", salida_s: 9, x: 3 } });
    for (const k of ["texto", "hasta", "y", "size", "lineas", "color", "fondo", "sombra", "upper", "salida_s", "x"]) expect(e.join("\n")).toContain(`«rotulo.${k}»`);
    expect(errores({ rotulo: "gancho" })).toEqual(["«rotulo» tiene que ser un objeto."]);
    expect(e.every(esErrorDeReplica)).toBe(true);
  });

  it("sanear quita solo lo que no vale", () => {
    const { spec, quitado } = sanearReplica({ rotulo: { texto: "gancho", y: 5000, fondo: "caja" } });
    expect(quitado).toEqual(["rotulo.y"]);
    expect(spec.rotulo).toEqual({ texto: "gancho", fondo: "caja" });
    expect(sanearReplica({ rotulo: 3 }).quitado).toEqual(["rotulo"]);
  });
});

describe("P3 marco", () => {
  it("solo franjas, alto 0,4–0,9 y color #RRGGBB", () => {
    expect(errores({ marco: { tipo: "franjas", alto: 0.5625, color: "#000000" } })).toEqual([]);
    expect(errores({ marco: { tipo: "franjas" } })).toEqual([]);
    expect(errores({ marco: { tipo: "circulo", alto: 0.95, color: "negro" } })).toHaveLength(3);
    expect(errores({ marco: { alto: 0.5 } })).toEqual(['«marco.tipo» hace falta ("franjas").']);
  });

  it("sanear: sin tipo franjas el marco se va entero", () => {
    expect(sanearReplica({ marco: { tipo: "franjas", alto: 2 } })).toEqual({ spec: { marco: { tipo: "franjas" } }, quitado: ["marco.alto"] });
    expect(sanearReplica({ marco: { tipo: "x", alto: 0.6 } })).toEqual({ spec: {}, quitado: ["marco"] });
  });
});

describe("P5 formato texto y música", () => {
  it("formato solo texto_musica y audio.voz silenciar o mantener", () => {
    expect(errores({ formato: "texto_musica", audio: { voz: "mantener" } })).toEqual([]);
    expect(errores({ formato: "video" })).toEqual(['«formato» tiene que ser "texto_musica" (o no ponerlo).']);
    expect(errores({ audio: { voz: "alta" } })).toEqual(['«audio.voz» tiene que ser "silenciar" o "mantener".']);
    expect(esErrorDeReplica('«formato» tiene que ser "texto_musica" (o no ponerlo).')).toBe(true);
  });

  it("sanear quita el formato y la voz que no valen", () => {
    expect(sanearReplica({ formato: "x", audio: { voz: 1, sfx_gain: 0.5 } })).toEqual({ spec: { audio: { sfx_gain: 0.5 } }, quitado: ["audio.voz", "formato"] });
  });

  it("el spec copiado admite las claves nuevas arriba", () => {
    const r = validarSpecCopiado({ ...DE_SERIE, rotulo: ROTULO_BUENO, marco: { tipo: "franjas" }, formato: "texto_musica", audio: { ...DE_SERIE.audio, voz: "silenciar" } });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
});

describe("el análisis sabe cuándo ponerlas", () => {
  it("el ejemplo del prompt lleva una de cada y el prompt dice cuándo", () => {
    expect(EJEMPLO_REPLICA).toMatchObject({ rotulo: { texto: "gancho" }, marco: { tipo: "franjas" }, formato: "texto_musica", audio: { voz: "silenciar" } });
    const p = promptEnlace({ url: "https://www.instagram.com/reel/X/", duracion: 12, cambios: [], silencios: [], palabras: [], fotogramas: [], carpetaFotogramas: "/r/fotogramas" });
    for (const k of ["rotulo", "marco", "formato", "audio.voz"]) expect(p).toContain(`- ${k}:`);
    expect(p).toMatch(/solo estas claves arriba:[^\n]*rotulo, marco, formato/);
    // Auditoría 22-dic (P2, P3): ritmo.acelera_final se pide más abajo, así que ritmo va en la lista; y presenter no es «solo auto».
    expect(p).toMatch(/solo estas claves arriba:[^\n]*broll, ritmo \(solo acelera_final\)/);
    expect(p).toMatch(/- presenter: auto \{ every, zoom \}[^\n]*presenter\.zooms[^\n]*inclinacion/);
  });
});
