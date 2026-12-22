// Objeto 3D de Blender en el gancho, pedido desde el chat (docs/superpowers/specs/2026-12-14-gancho-3d-design.md).
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { aplicarCambios, type ContextoCambios, type EstadoEdicion } from "@/lib/edicion-cambios";
import { validarSpecEdicion } from "@/lib/spec-edicion";
import { prepararObjetoGancho, ARCHIVO_GANCHO_3D } from "@/lib/gancho-3d";
import { coloresDeMarca } from "@/lib/blender";

const DE_SERIE = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../motores/reelkit/estilos/maestria/spec.json"), "utf8"));
function base(hook?: Record<string, unknown>): EstadoEdicion {
  const spec = JSON.parse(JSON.stringify(DE_SERIE));
  spec.cta.keyword = "GRATIS";
  if (hook) spec.hook = hook;
  return { spec, cortes: [], recorte: { inicio_s: 0, fin_s: 20 }, velocidad: 1.08 };
}
const CTX: ContextoCambios = {
  segments: { speed: 1, segments: [[0, 20]] },
  palabras: [{ i: 0, t: 0.5, fin: 0.9, w: "Hola" }],
  recorte_original: { inicio_s: 0, fin_s: 20 },
  duracion_bruto_s: 60,
  duracion_reel_s: 20,
};
const poner = (valor: unknown, b = base()) => aplicarCambios(b, [{ op: "poner", clave: "hook.objeto", valor }], CTX);

describe("chat: poner hook.objeto", () => {
  it("pone el objeto; sin gancho, crea uno solo con él (el motor pone lo demás por defecto)", () => {
    const r = poner("monedas");
    expect(r.ok && r.resultado.spec.hook).toEqual({ objeto: "monedas" });
    const c = poner("trofeo", base({ words: 3, dur: 2 }));
    expect(c.ok && c.resultado.spec.hook).toEqual({ words: 3, dur: 2, objeto: "trofeo" });
  });
  it("otro objeto olvida el vídeo hecho; el mismo lo conserva", () => {
    const hecho = { words: 3, objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: "/datos/x.webm" };
    const otro = poner("cohete", base(hecho));
    expect(otro.ok && otro.resultado.spec.hook).toEqual({ words: 3, objeto: "cohete" });
    const igual = poner("monedas", base(hecho));
    expect(igual.ok && igual.resultado.spec.hook).toEqual(hecho);
  });
  it("null lo quita (con su vídeo) y deja el gancho", () => {
    const r = poner(null, base({ words: 3, objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: "/x" }));
    expect(r.ok && r.resultado.spec.hook).toEqual({ words: 3 });
  });
  it("un objeto que no está en la lista no vale (y dice cuáles hay)", () => {
    const r = poner("dragón");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errores[0].motivo).toMatch(/carpeta.*monedas.*regalo/);
  });
});

describe("validarSpecEdicion con el objeto del gancho", () => {
  const spec = (hook: Record<string, unknown>) => ({ ...base().spec, hook });
  it("vale con objeto, archivo y origen", () => {
    expect(validarSpecEdicion(spec({ words: 3, objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: "/datos/x.webm" }), { estiloTieneEscenas: false }).errores).toEqual([]);
  });
  it("no vale otro objeto, otro archivo o un archivo sin objeto", () => {
    for (const h of [{ objeto: "dragón" }, { objeto: "monedas", archivo: "assets/3d/../x.webm" }, { archivo: ARCHIVO_GANCHO_3D, origen: "/x" }]) {
      expect(validarSpecEdicion(spec(h), { estiloTieneEscenas: false }).ok).toBe(false);
    }
  });
});

describe("prepararObjetoGancho (antes del render)", () => {
  let datos: string;
  const antes = { ...process.env };
  beforeEach(() => {
    datos = fs.mkdtempSync(path.join(os.tmpdir(), "gancho3d-"));
    process.env.MCLIPS_DATOS = datos;
    delete process.env.MCLIPS_SIMULAR;
    const blender = path.join(datos, "blender");
    fs.writeFileSync(blender, "");
    process.env.MCLIPS_BLENDER = blender;
  });
  afterEach(() => {
    process.env = { ...antes };
    fs.rmSync(datos, { recursive: true, force: true });
  });
  const escribir = (hook: unknown) => {
    const dir = path.join(datos, "trabajos", "t1");
    fs.mkdirSync(dir, { recursive: true });
    const ruta = path.join(dir, "spec.json");
    fs.writeFileSync(ruta, JSON.stringify({ brand: { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D" }, hook }));
    return ruta;
  };
  const IDS = { trabajo_id: "t1", marca_id: "m1" };

  it("sin objeto no hace nada", async () => {
    expect(await prepararObjetoGancho(escribir({ words: 3 }), IDS)).toEqual({ aviso: null, entradas: {} });
  });
  it("con el objeto en la caché de Blender: lo copia junto al spec, lo apunta en el spec y lo pasa al motor", async () => {
    fs.mkdirSync(path.join(datos, "3d"), { recursive: true });
    fs.writeFileSync(path.join(datos, "3d", "monedas_1f7af5_16a34a_e5322d.webm"), "webm");
    const ruta = escribir({ words: 3, objeto: "monedas" });
    const r = await prepararObjetoGancho(ruta, IDS);
    const destino = path.join(datos, "trabajos", "t1", "3d", "obj3d_99.webm");
    expect(r).toEqual({ aviso: null, entradas: { obj3d_99: destino } });
    expect(fs.readFileSync(destino, "utf8")).toBe("webm");
    expect(JSON.parse(fs.readFileSync(ruta, "utf8")).hook).toEqual({ words: 3, objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: destino });
  });
  it("una hija con el vídeo ya hecho lo reutiliza sin Blender", async () => {
    fs.rmSync(process.env.MCLIPS_BLENDER!);
    const viejo = path.join(datos, "trabajos", "t0", "3d", "obj3d_99.webm");
    fs.mkdirSync(path.dirname(viejo), { recursive: true });
    fs.writeFileSync(viejo, "webm");
    const r = await prepararObjetoGancho(escribir({ objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: viejo }), IDS);
    expect(r).toEqual({ aviso: null, entradas: { obj3d_99: viejo } });
  });
  it("sin Blender: el gancho sale sin objeto y avisa (el trabajo sigue)", async () => {
    fs.rmSync(process.env.MCLIPS_BLENDER!);
    const ruta = escribir({ words: 3, objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: "/fuera/de/datos.webm" });
    const r = await prepararObjetoGancho(ruta, IDS);
    expect(r.entradas).toEqual({});
    expect(r.aviso).toMatch(/Blender/);
    expect(JSON.parse(fs.readFileSync(ruta, "utf8")).hook).toEqual({ words: 3, objeto: "monedas" });
  });
});

describe("revisión: quitar el objeto", () => {
  it("si el gancho solo estaba por el objeto, quitarlo quita el gancho; si tenía más, se queda", () => {
    const solo = poner(null, base({ objeto: "monedas", archivo: ARCHIVO_GANCHO_3D, origen: "/x" }));
    expect(solo.ok && solo.resultado.spec.hook).toBeUndefined();
  });
});

describe("revisión: prepararObjetoGancho nunca hace fallar el trabajo", () => {
  it("si no puede guardar el spec, avisa y sigue", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gancho3d-ro-"));
    const ruta = path.join(dir, "spec.json");
    fs.writeFileSync(ruta, JSON.stringify({ hook: { objeto: "monedas" } }));
    fs.chmodSync(ruta, 0o444);
    process.env.MCLIPS_SIMULAR = "1";
    try {
      const r = await prepararObjetoGancho(ruta, { trabajo_id: "t", marca_id: "m" });
      expect(r.entradas).toEqual({});
      expect(r.aviso).toMatch(/objeto 3D/);
    } finally {
      delete process.env.MCLIPS_SIMULAR;
      fs.chmodSync(ruta, 0o644);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("coloresDeMarca (objetos 3D del gancho y de los gráficos)", () => {
  it("brand.accent null (el reel no tiene acento) es blanco, como en el motor; sin color válido, los de serie (revisión A4)", () => {
    expect(coloresDeMarca({ brand: { accent: null, good: "#22C55E", bad: "#EF4444" } })).toEqual({ accent: "#FFFFFF", good: "#22C55E", bad: "#EF4444" });
    expect(coloresDeMarca({ brand: { accent: "#7C3AED" } })).toEqual({ accent: "#7C3AED", good: "#16A34A", bad: "#E5322D" });
    expect(coloresDeMarca({})).toEqual({ accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D" });
  });
});
