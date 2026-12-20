// H38 (segunda auditoría, P3): en Inicio cada trabajo se nombra por lo que hace (páginas, validar un estilo, transcribir
// la muestra de un estilo), y un fallido deja de enseñarse si después el mismo trabajo (mismo tipo y objeto) salió bien.
import { describe, expect, it } from "vitest";
import { resumenInicio, rotuloTrabajo, type DatosInicio } from "@/componentes/Inicio";

const AHORA = new Date("2026-12-10T18:00:00Z");
const vacio: DatosInicio = { brutos: [], clips: [], publicaciones: [], metricas: [], trabajos: [], competencia: [], conexiones: [] };
const ids = (trabajos: DatosInicio["trabajos"]) => resumenInicio({ ...vacio, trabajos }, AHORA).trabajos.map((t) => t.id);

describe("Inicio · nombre de cada trabajo (H38)", () => {
  it("páginas, validar un estilo y transcribir la muestra de un estilo tienen su propio nombre", () => {
    expect(rotuloTrabajo({ tipo: "paginas" })).toBe("pag.trabajo");
    expect(rotuloTrabajo({ tipo: "reelkit", dominio: { validar_estilo_id: "S1" } })).toBe("a5.act.estilo_validar");
    expect(rotuloTrabajo({ tipo: "transcribir", dominio: { estilo_id: "S1" } })).toBe("a5.act.estilo_transcribir");
  });
  it("los demás siguen como estaban", () => {
    expect(rotuloTrabajo({ tipo: "reelkit", dominio: { clip_id: "C1", estilo_id: "S1" } })).toBe("f6.trabajo_reelkit");
    expect(rotuloTrabajo({ tipo: "transcribir", dominio: { bruto_id: "B1" } })).toBe("f6.trabajo_transcribir");
    expect(rotuloTrabajo({ tipo: "transcribir" })).toBe("f6.trabajo_transcribir");
    expect(rotuloTrabajo({ tipo: "huella" })).toBe("f6.trabajo_otro");
  });
});

describe("Inicio · un fallido que luego salió bien ya no se enseña (H38)", () => {
  const fallo = { id: "F1", tipo: "transcribir", estado: "fallido", progreso: 0.3, actualizado_en: "2026-12-10T12:00:00Z", dominio: { bruto_id: "B1" }, resultado: { error: "x" } };
  const hecho = (id: string, cuando: string, dominio?: Record<string, string>, tipo = "transcribir") => ({ id, tipo, estado: "hecho", progreso: 1, actualizado_en: cuando, dominio });

  it("mismo tipo y objeto, hecho después: se quita", () => {
    expect(ids([hecho("H1", "2026-12-10T13:00:00Z", { bruto_id: "B1" }), fallo])).toEqual([]);
  });
  it("otro objeto, otro tipo, hecho antes del fallo o sin dominio: se queda", () => {
    expect(ids([hecho("H1", "2026-12-10T13:00:00Z", { bruto_id: "B2" }), fallo])).toEqual(["F1"]);
    expect(ids([hecho("H1", "2026-12-10T13:00:00Z", { bruto_id: "B1" }, "recortar"), fallo])).toEqual(["F1"]);
    expect(ids([fallo, hecho("H0", "2026-12-10T11:00:00Z", { bruto_id: "B1" })])).toEqual(["F1"]);
    expect(ids([hecho("H1", "2026-12-10T13:00:00Z"), { ...fallo, dominio: undefined }])).toEqual(["F1"]);
  });
  it("si un reintento sigue en curso, el fallido se queda hasta que acabe bien", () => {
    expect(ids([{ id: "R1", tipo: "transcribir", estado: "en_curso", progreso: 0.5, actualizado_en: "2026-12-10T13:00:00Z", dominio: { bruto_id: "B1" } }, fallo])).toEqual(["R1", "F1"]);
  });
});
