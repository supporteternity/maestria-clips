// Mejoras 19-dic (Logs → Errores): CSV para descargar y reporte para el administrador, sin claves ni rutas de usuario.
import { describe, it, expect } from "vitest";
import { csvErrores, sanearReporte, textoReporte } from "@/lib/reporte-errores";
import type { Actividad, ErrorRegistrado } from "@/contratos/tipos";

const error = (o: Partial<ErrorRegistrado>): ErrorRegistrado => ({
  id: "E1", marca_id: "M", sitio: "motor.render", texto: "falló", codigo: null, veces: 2,
  primero_en: "2026-12-18T10:00:00Z", ultimo_en: "2026-12-19T10:00:00Z", arreglado_en: null, arreglado_por: null,
  creado_en: "2026-12-18T10:00:00Z", actualizado_en: "2026-12-19T10:00:00Z", eliminado_en: null, ...o,
});
const act = (o: Partial<Actividad>): Actividad => ({
  id: "A1", marca_id: "M", quien: "persona", tipo: "clip.crear", donde: "clips/1", resultado: "ok", nota: null,
  creado_en: "2026-12-19T09:00:00Z", actualizado_en: "2026-12-19T09:00:00Z", eliminado_en: null, ...o,
});

describe("sanearReporte", () => {
  it("quita rutas de usuario, claves sk-, Bearer y correos", () => {
    const s = sanearReporte(
      "en /Users/marta/Maestria/app y /home/ana/x y C:\\Users\\Pepe\\app; clave sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUV · Authorization: Bearer abcdefghijklmnopqrstu · escribe a ana@ejemplo.com",
    );
    expect(s).not.toMatch(/marta|\/home\/ana|Pepe|sk-ant|abcdefghijklmnopqrstu|ana@ejemplo/);
    expect(s).toContain("/Users/[usuario]/Maestria/app");
    expect(s).toContain("/home/[usuario]/x");
    expect(s).toContain("Bearer [oculto]");
  });
});

describe("csvErrores", () => {
  it("BOM UTF-8, cabecera y comillas, comas y saltos escapados", () => {
    const csv = csvErrores([error({ texto: 'dijo "no", luego\nnada' }), error({ id: "E2", arreglado_en: "2026-12-19T11:00:00Z", veces: 1, sitio: "zernio" })]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lineas = csv.slice(1).split("\r\n");
    expect(lineas[0]).toBe("fecha,origen,mensaje,veces,estado");
    expect(lineas[1]).toBe('2026-12-19T10:00:00Z,motor.render,"dijo ""no"", luego\nnada",2,pendiente');
    expect(lineas[2]).toBe("2026-12-19T10:00:00Z,zernio,falló,1,arreglado");
  });
  it("sanea el mensaje y desactiva fórmulas de hoja de cálculo", () => {
    const csv = csvErrores([error({ texto: "=HYPERLINK(1) en /Users/ana/x" })]);
    expect(csv).toContain("'=HYPERLINK(1) en /Users/[usuario]/x");
  });
});

describe("textoReporte", () => {
  it("versión, sistema, fecha, como mucho 50 pendientes y 20 logs, todo saneado", () => {
    const errores = Array.from({ length: 60 }, (_, i) => error({ id: `E${i}`, texto: `fallo ${i} en /Users/ana/x` }));
    errores.push(error({ id: "OK", texto: "ya arreglado", arreglado_en: "x" }));
    const actividad = Array.from({ length: 30 }, (_, i) => act({ id: `A${i}`, tipo: `tipo.${i}`, resultado: "Bear" + "er abcdefghijklmnopqrstuvwx" }));
    const s = textoReporte({ version: "1.2.3", sistema: "darwin arm64", fecha: "2026-12-19T12:00:00Z", errores, actividad });
    expect(s).toContain("1.2.3");
    expect(s).toContain("darwin arm64");
    expect(s).toContain("2026-12-19T12:00:00Z");
    expect(s).toContain("fallo 49 ");
    expect(s).not.toContain("fallo 50 ");
    expect(s).not.toContain("ya arreglado");
    expect(s).toContain("tipo.19");
    expect(s).not.toContain("tipo.20");
    expect(s).not.toMatch(/\/Users\/ana|abcdefghijklmnopqrstuvwx/);
  });
});
