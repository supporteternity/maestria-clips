import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import fs from "node:fs";
import path from "node:path";
import { iniciarLectorHorario, leerUnaPasada, olvidarLector, type LectorHorario } from "@/lib/lector-horario";

const HORA = 3_600_000;
let db: Database.Database;
let datos: string;
let lector: LectorHorario | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  ({ db, datos } = prepararApp());
  olvidarLector();
});
afterEach(() => {
  lector?.parar();
  lector = null;
  olvidarLector();
  vi.useRealTimers();
});

const conCuenta = () => crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
const resultado = { lecturas: 0, sin_datos: [] as string[], actualizadas: 0, retiradas: [] as string[], a_cero: [] as string[] };

describe("lector horario de métricas (con la app abierta)", () => {
  it("al arrancar lee una sola vez (recupera lo atrasado) y luego una vez por hora", async () => {
    conCuenta();
    const leer = vi.fn(async () => resultado);
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(0);
    expect(leer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HORA - 1);
    expect(leer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(leer).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2 * HORA);
    expect(leer).toHaveBeenCalledTimes(4);
  });

  it("pasa a la lectura la marca y la persona de la cuenta", async () => {
    const c = conCuenta();
    const leer = vi.fn(async () => resultado);
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(0);
    expect(leer).toHaveBeenCalledWith(db, { marca_id: c.marca.id, persona_id: c.persona.id }, { cadencia: true });
  });

  it("si Zernio falla, lo anota en Logs → Errores y no reintenta en bucle: sigue a la hora siguiente", async () => {
    conCuenta();
    const leer = vi.fn(async () => {
      throw new Error("Zernio no responde");
    });
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(0);
    expect(leer).toHaveBeenCalledTimes(1);
    const errores = db.prepare("SELECT sitio, texto, veces FROM error_app").all() as { sitio: string; texto: string; veces: number }[];
    expect(errores).toHaveLength(1);
    expect(errores[0]).toMatchObject({ sitio: "metricas.lector_horario", veces: 1 });
    expect(errores[0].texto).toContain("Zernio no responde");
    await vi.advanceTimersByTimeAsync(HORA - 1);
    expect(leer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(leer).toHaveBeenCalledTimes(2);
  });

  it("regla 37: cada lectura correcta queda en Logs → Actividad como sistema (metricas.leer_horaria); la fallida no", async () => {
    const c = conCuenta();
    let falla = false;
    const leer = vi.fn(async () => {
      if (falla) throw new Error("Zernio no responde");
      return { lecturas: 2, sin_datos: ["P1"], actualizadas: 1, retiradas: ["P9"], a_cero: [] };
    });
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(0);
    const filas = () => db.prepare("SELECT marca_id, persona_id, quien, tipo, resultado FROM actividad WHERE tipo = 'metricas.leer_horaria'").all() as Record<string, string>[];
    expect(filas()).toHaveLength(1);
    expect(filas()[0]).toMatchObject({ marca_id: c.marca.id, persona_id: c.persona.id, quien: "sistema", tipo: "metricas.leer_horaria" });
    expect(filas()[0].resultado).toMatch(/^ok/);
    expect(filas()[0].resultado).toContain("2");
    expect(filas()[0].resultado).toContain("1 borradas en Instagram"); // R3-11: el Reel borrado queda a la vista
    falla = true;
    await vi.advanceTimersByTimeAsync(HORA);
    expect(filas()).toHaveLength(1);
  });

  it("R3-11 mejora 2: el resumen de Actividad cuenta las lecturas a 0 que no se guardaron (a_cero); sin ellas no las nombra", async () => {
    conCuenta();
    let aCero: string[] = ["P7", "P8"];
    const leer = vi.fn(async () => ({ lecturas: 1, sin_datos: [], actualizadas: 1, retiradas: [], a_cero: aCero }));
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(0);
    const resultados = () => (db.prepare("SELECT resultado FROM actividad WHERE tipo = 'metricas.leer_horaria' ORDER BY rowid").all() as { resultado: string }[]).map((f) => f.resultado);
    expect(resultados()[0]).toContain("2 a 0 sin guardar");
    aCero = [];
    await vi.advanceTimersByTimeAsync(HORA);
    expect(resultados()[1]).not.toContain("a 0");
  });

  it("dos arranques no crean dos temporizadores", async () => {
    conCuenta();
    const leer = vi.fn(async () => resultado);
    lector = iniciarLectorHorario({ db: () => db, leer });
    const segundo = iniciarLectorHorario({ db: () => db, leer });
    expect(segundo).toBe(lector);
    await vi.advanceTimersByTimeAsync(HORA);
    expect(leer).toHaveBeenCalledTimes(2); // arranque + 1 hora, no 4
  });

  it("sin cuenta creada no lee nada ni falla", async () => {
    const leer = vi.fn(async () => resultado);
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(2 * HORA);
    expect(leer).not.toHaveBeenCalled();
    expect(db.prepare("SELECT COUNT(*) n FROM error_app").get()).toEqual({ n: 0 });
  });

  it("no empieza otra lectura mientras la anterior sigue en curso", async () => {
    conCuenta();
    let sueltaLectura: () => void = () => {};
    const leer = vi.fn(() => new Promise<typeof resultado>((r) => (sueltaLectura = () => r(resultado))));
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(2 * HORA + 5);
    expect(leer).toHaveBeenCalledTimes(1);
    sueltaLectura();
    await vi.advanceTimersByTimeAsync(HORA);
    expect(leer).toHaveBeenCalledTimes(2);
  });
  it("D3-4: lee todas las marcas, cada una con su persona (en central, la de la sesión con ese cliente activo); si una falla, sigue con la otra", async () => {
    const c = conCuenta();
    const T = "2026-12-17T00:00:00.000Z";
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('PB', 'b@ejemplo.com', 'x', 'x', ?, ?)").run(T, T);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('ZZMARCA2', 'Cliente B', ?, ?)").run(T, T);
    db.prepare(
      "INSERT INTO sesion_central (token_local_hash, persona_id, email, access_cifrado, refresh_cifrado, caduca_en, creado_en, actualizado_en, cliente_activo) VALUES ('h', 'PB', 'b@ejemplo.com', 'x', 'x', ?, ?, ?, 'ZZMARCA2')",
    ).run(T, T, T);
    const leer = vi.fn(async (_db: Database.Database, ids: { marca_id: string }) => {
      if (ids.marca_id === c.marca.id) throw new Error("Zernio no responde");
      return resultado;
    });
    const resolver = vi.fn(async () => ({ halladas: [], fallidas: [] }));
    lector = iniciarLectorHorario({ db: () => db, leer, resolver });
    await vi.advanceTimersByTimeAsync(0);
    expect(leer).toHaveBeenCalledWith(db, { marca_id: c.marca.id, persona_id: c.persona.id }, { cadencia: true });
    expect(leer).toHaveBeenCalledWith(db, { marca_id: "ZZMARCA2", persona_id: "PB" }, { cadencia: true });
    expect(resolver).toHaveBeenCalledWith(db, { marca_id: "ZZMARCA2", persona_id: "PB" });
    expect(db.prepare("SELECT marca_id FROM actividad WHERE tipo = 'metricas.leer_horaria'").all()).toEqual([{ marca_id: "ZZMARCA2" }]);
    expect(db.prepare("SELECT marca_id FROM error_app WHERE sitio = 'metricas.lector_horario'").all()).toEqual([{ marca_id: c.marca.id }]);
  });
});

describe("B5: leerUnaPasada (la app y la medición con la app cerrada)", () => {
  const actividad = () => db.prepare("SELECT donde, resultado FROM actividad WHERE tipo = 'metricas.leer_horaria'").all() as { donde: string; resultado: string }[];

  it("lee con cadencia, apunta dónde se hizo y cuántas tocaban, y suelta el candado", async () => {
    conCuenta();
    const candado = path.join(datos, "metricas.candado");
    const leer = vi.fn(async () => ({ ...resultado, lecturas: 2, tocaban: 2, vivas: 7 }));
    await leerUnaPasada({ db: () => db, donde: "app cerrada", candado, leer, resolver: async () => ({ halladas: [], fallidas: [] }) });
    expect(leer).toHaveBeenCalledWith(db, expect.anything(), { cadencia: true });
    expect(actividad()).toEqual([{ donde: "app cerrada", resultado: expect.stringContaining(", 2 de 7 tocaban") }]);
    expect(fs.existsSync(candado)).toBe(false);
  });

  it("con el candado tomado por otro proceso vivo, se salta la pasada en silencio", async () => {
    conCuenta();
    const candado = path.join(datos, "metricas.candado");
    fs.writeFileSync(candado, JSON.stringify({ pid: process.pid, desde: new Date().toISOString() }));
    const leer = vi.fn(async () => resultado);
    await leerUnaPasada({ db: () => db, donde: "app cerrada", candado, leer });
    expect(leer).not.toHaveBeenCalled();
    expect(fs.existsSync(candado)).toBe(true);
  });

  it("el lector de la app toma el candado de <datos>/metricas.candado: si lo tiene otro, no lee", async () => {
    conCuenta();
    fs.writeFileSync(path.join(datos, "metricas.candado"), JSON.stringify({ pid: process.pid, desde: new Date().toISOString() }));
    const leer = vi.fn(async () => resultado);
    lector = iniciarLectorHorario({ db: () => db, leer });
    await vi.advanceTimersByTimeAsync(0);
    expect(leer).not.toHaveBeenCalled();
    expect(actividad()).toEqual([]);
  });
});
