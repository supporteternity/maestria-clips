// Front fácil · Fase 4a: tras soltar un vídeo (o pegar un enlace) en Editar, se transcribe y se recorta solo
// (prepararBruto en lib/edicion-ui.ts encadena las rutas de siempre).
import { describe, it, expect } from "vitest";
import { prepararBruto, type DepsPreparar } from "@/lib/edicion-ui";
import type { TrabajoVisto } from "@/lib/seguir-trabajo";

function deps(fallos: { pedir?: string; trabajo?: string } = {}) {
  const pedidos: [string, unknown][] = [];
  const fases: string[] = [];
  let n = 0;
  const d: DepsPreparar = {
    pedir: async (ruta, cuerpo) => {
      pedidos.push([ruta, cuerpo]);
      if (fallos.pedir && ruta.includes(fallos.pedir)) return { error: { codigo: "sin_espacio", mensaje: "No cabe" }, estado: 507 };
      return { datos: { trabajo_id: `T${++n}` }, estado: 202 };
    },
    seguir: async (id): Promise<TrabajoVisto> => {
      if (id === "DESCARGA") return { id, tipo: "descargar", estado: "hecho", resultado: { datos: { bruto_id: "B9" } } };
      if (fallos.trabajo === id) return { id, tipo: "x", estado: "fallido", resultado: { error: "Whisper falló" } };
      return { id, tipo: "x", estado: "hecho", resultado: { datos: {} } };
    },
  };
  return { d, pedidos, fases, alFase: (f: string) => fases.push(f) };
}

describe("prepararBruto", () => {
  it("un archivo subido: transcribe y luego recorta, en ese orden", async () => {
    const { d, pedidos, fases, alFase } = deps();
    expect(await prepararBruto({ bruto_id: "B1" }, d, alFase)).toEqual({ ok: true, bruto_id: "B1" });
    expect(pedidos).toEqual([
      ["/api/transcripciones", { video: "B1" }],
      ["/api/brutos/B1/recortar", {}],
    ]);
    expect(fases).toEqual(["transcribiendo", "recortando"]);
  });

  it("un enlace: espera la descarga y sigue con el bruto que deja", async () => {
    const { d, pedidos, fases, alFase } = deps();
    expect(await prepararBruto({ trabajo_id: "DESCARGA" }, d, alFase)).toEqual({ ok: true, bruto_id: "B9" });
    expect(pedidos.map((p) => p[0])).toEqual(["/api/transcripciones", "/api/brutos/B9/recortar"]);
    expect(fases).toEqual(["bajando", "transcribiendo", "recortando"]);
  });

  it("si la transcripción falla, para ahí con el trabajo fallido (no recorta)", async () => {
    const { d, pedidos, alFase } = deps({ trabajo: "T1" });
    const r = await prepararBruto({ bruto_id: "B1" }, d, alFase);
    expect(r).toMatchObject({ ok: false, fallido: { estado: "fallido" } });
    expect(pedidos).toHaveLength(1);
  });

  it("si la API dice que no, para con su error", async () => {
    const { d, alFase } = deps({ pedir: "recortar" });
    expect(await prepararBruto({ bruto_id: "B1" }, d, alFase)).toMatchObject({ ok: false, error: { codigo: "sin_espacio" } });
  });

  it("los ids raros van escapados en la ruta", async () => {
    const { d, pedidos, alFase } = deps();
    await prepararBruto({ bruto_id: "a/b" }, d, alFase);
    expect(pedidos[1][0]).toBe("/api/brutos/a%2Fb/recortar");
  });
});
