import { describe, it, expect, beforeEach } from "vitest";
import type Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { baseDePrueba, CARPETA_MIGRACIONES } from "../ayuda";
import { abrirBase, fijarBase, obtenerBase } from "@/lib/base";
import { aplicarMigraciones } from "@/lib/migraciones";
import { crearCuenta } from "@/lib/sesion";
import { Cola, recuperarTrasCierre, reiniciarCola } from "@/lib/cola";
import { listarErrores } from "@/lib/registro";
import { ErrorMotorApp } from "@/lib/motores";

let db: Database.Database;
let ids: { marca_id: string; persona_id: string };

beforeEach(() => {
  db = baseDePrueba();
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
});

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("cola de trabajos", () => {
  it("las tareas pesadas van de una en una", async () => {
    const cola = new Cola(db);
    let activas = 0;
    let maximo = 0;
    cola.registrar("transcribir", { pesado: true }, async () => {
      activas++;
      maximo = Math.max(maximo, activas);
      await espera(15);
      activas--;
      return { ok: true };
    });
    for (let i = 0; i < 3; i++) cola.encolar({ ...ids, tipo: "transcribir", entrada: { i } });
    await cola.esperarVacia();
    expect(maximo).toBe(1);
    const estados = db.prepare("SELECT estado, pesado FROM trabajo").all() as { estado: string; pesado: number }[];
    expect(estados).toHaveLength(3);
    expect(estados.every((e) => e.estado === "hecho" && e.pesado === 1)).toBe(true);
  });

  it("las ligeras no esperan a la pesada", async () => {
    const cola = new Cola(db);
    const orden: string[] = [];
    cola.registrar("render", { pesado: true }, async () => {
      await espera(30);
      orden.push("render");
    });
    cola.registrar("leer_metricas", { pesado: false }, async () => {
      orden.push("metricas");
    });
    cola.encolar({ ...ids, tipo: "render", entrada: {} });
    cola.encolar({ ...ids, tipo: "leer_metricas", entrada: {} });
    await cola.esperarVacia();
    expect(orden).toEqual(["metricas", "render"]);
  });

  it("guarda progreso y resultado, y avisa a quien escucha", async () => {
    const cola = new Cola(db);
    cola.registrar("t", { pesado: true }, async (_entrada, ctx) => {
      ctx.avisar(0.5, "mitad");
      return { listo: 1 };
    });
    const t = cola.encolar({ ...ids, tipo: "t", entrada: {} });
    const eventos: { progreso: number; paso: string }[] = [];
    cola.escuchar(t.id, (e) => eventos.push(e));
    await cola.esperarVacia();
    expect(eventos.map((e) => e.paso)).toContain("mitad");
    const fila = db.prepare("SELECT estado, progreso, resultado_json FROM trabajo WHERE id=?").get(t.id) as {
      estado: string;
      progreso: number;
      resultado_json: string;
    };
    expect(fila.estado).toBe("hecho");
    expect(fila.progreso).toBe(1);
    expect(JSON.parse(fila.resultado_json)).toEqual({ listo: 1 });
  });

  it("un trabajo que falla queda fallido y aparece en Errores", async () => {
    const cola = new Cola(db);
    cola.registrar("roto", { pesado: true }, async () => {
      throw new Error("El motor no respondió");
    });
    const t = cola.encolar({ ...ids, tipo: "roto", entrada: {} });
    await cola.esperarVacia();
    const fila = db.prepare("SELECT estado FROM trabajo WHERE id=?").get(t.id) as { estado: string };
    expect(fila.estado).toBe("fallido");
    const errores = listarErrores(db, ids.marca_id, {});
    expect(errores[0].sitio).toBe("trabajo.roto");
    expect(errores[0].texto).toContain("El motor no respondió");
  });

  it("regla 45: el trabajo fallido guarda también el código del error (para traducirlo en la interfaz)", async () => {
    const cola = new Cola(db);
    cola.registrar("motor", { pesado: true }, async () => {
      throw new ErrorMotorApp("video_ilegible", "No se pudo leer el vídeo.", "ffprobe salió con 1");
    });
    cola.registrar("plano", { pesado: false }, async () => {
      throw new Error("algo raro");
    });
    const t1 = cola.encolar({ ...ids, tipo: "motor", entrada: {} });
    const t2 = cola.encolar({ ...ids, tipo: "plano", entrada: {} });
    await cola.esperarVacia();
    const leer = (id: string) => JSON.parse((db.prepare("SELECT resultado_json FROM trabajo WHERE id=?").get(id) as { resultado_json: string }).resultado_json);
    expect(leer(t1.id)).toEqual({ error: "No se pudo leer el vídeo.", codigo: "video_ilegible" });
    expect(leer(t2.id)).toEqual({ error: "algo raro" }); // sin código, como antes
  });

  it("H33 (regla 51): un pesado igual (mismo tipo y misma entrada) en cola o en curso no se repite: se devuelve el mismo trabajo", async () => {
    const cola = new Cola(db);
    let veces = 0;
    let soltar!: () => void;
    const bloqueo = new Promise<void>((r) => (soltar = r));
    cola.registrar("versiones", { pesado: true }, async () => {
      veces++;
      await bloqueo;
    });
    cola.registrar("ligero", { pesado: false }, async () => {});
    const entrada = { entradas: { video: "/v.mp4" }, opciones: {}, dominio: { clip_id: "C1" } };
    const a = cola.encolar({ ...ids, tipo: "versiones", entrada });
    await espera(5); // ya en curso
    const b = cola.encolar({ ...ids, tipo: "versiones", entrada: JSON.parse(JSON.stringify(entrada)) });
    expect(b.id).toBe(a.id);
    // Otro clip, u otras opciones (otro título), sí son otro trabajo; y en cola también se reconoce el repetido.
    const otro = cola.encolar({ ...ids, tipo: "versiones", entrada: { ...entrada, dominio: { clip_id: "C2" } } });
    expect(otro.id).not.toBe(a.id);
    expect(cola.encolar({ ...ids, tipo: "versiones", entrada: { ...entrada, dominio: { clip_id: "C2" } } }).id).toBe(otro.id);
    expect(cola.encolar({ ...ids, tipo: "versiones", entrada: { ...entrada, opciones: { titulo_texto: "Otro" } } }).id).not.toBe(a.id);
    // Los ligeros no se tocan.
    const l1 = cola.encolar({ ...ids, tipo: "ligero", entrada: {} });
    const l2 = cola.encolar({ ...ids, tipo: "ligero", entrada: {} });
    expect(l2.id).not.toBe(l1.id);
    soltar();
    await cola.esperarVacia();
    expect(veces).toBe(3);
    // Terminado, el mismo pedido vuelve a encolarse como un trabajo nuevo.
    expect(cola.encolar({ ...ids, tipo: "versiones", entrada }).id).not.toBe(a.id);
    await cola.esperarVacia();
  });

  it("regla 51: el mismo pesado con las claves en otro orden (también anidadas) es el mismo trabajo", async () => {
    const cola = new Cola(db);
    let soltar!: () => void;
    const bloqueo = new Promise<void>((r) => (soltar = r));
    cola.registrar("versiones", { pesado: true }, async (entrada) => {
      await bloqueo;
      return entrada; // el manejador recibe los mismos datos
    });
    const a = cola.encolar({ ...ids, tipo: "versiones", entrada: { entradas: { video: "/v.mp4", spec: "/s.json" }, opciones: { titulo_texto: "Hola", lista: [{ b: 1, a: 2 }] }, dominio: { clip_id: "C1" } } });
    const b = cola.encolar({ ...ids, tipo: "versiones", entrada: { dominio: { clip_id: "C1" }, opciones: { lista: [{ a: 2, b: 1 }], titulo_texto: "Hola" }, entradas: { spec: "/s.json", video: "/v.mp4" } } });
    expect(b.id).toBe(a.id);
    // El orden de una lista sí importa: eso es otro trabajo.
    const c = cola.encolar({ ...ids, tipo: "versiones", entrada: { entradas: { video: "/v.mp4", spec: "/s.json" }, opciones: { titulo_texto: "Hola", lista: [{ a: 2, b: 1 }, { z: 0 }] }, dominio: { clip_id: "C1" } } });
    expect(c.id).not.toBe(a.id);
    soltar();
    await cola.esperarVacia();
    const r = JSON.parse((db.prepare("SELECT resultado_json FROM trabajo WHERE id = ?").get(a.id) as { resultado_json: string }).resultado_json);
    expect(r).toEqual({ entradas: { video: "/v.mp4", spec: "/s.json" }, opciones: { titulo_texto: "Hola", lista: [{ b: 1, a: 2 }] }, dominio: { clip_id: "C1" } });
  });

  it("no acepta un tipo sin manejador", () => {
    const cola = new Cola(db);
    expect(() => cola.encolar({ ...ids, tipo: "desconocido", entrada: {} })).toThrow();
  });

  it("al abrir, los trabajos en curso pasan a fallido por cierre inesperado", () => {
    const ahora = "2026-12-08T00:00:00Z";
    db.prepare(
      "INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES ('T1',?,?,'render',1,'en_curso','{}',?,?)",
    ).run(ids.marca_id, ids.persona_id, ahora, ahora);
    expect(recuperarTrasCierre(db)).toBe(1);
    const fila = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id='T1'").get() as {
      estado: string;
      resultado_json: string;
    };
    expect(fila.estado).toBe("fallido");
    expect(JSON.parse(fila.resultado_json).error).toBe("cierre inesperado");
    expect(JSON.parse(fila.resultado_json).codigo).toBe("cierre_inesperado");
  });

  it("derechos: un clon de Competencia cortado por el cierre no deja el reel ajeno en datos/", () => {
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-cierre-clon-"));
    const antes = process.env.MCLIPS_DATOS;
    process.env.MCLIPS_DATOS = carpeta;
    try {
      const ahora = "2026-12-08T00:00:00Z";
      const meter = db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?,?,?,'estilo_enlace',1,'en_curso',?,?,?)");
      const ESTILO = "01JZZZZZZZZZZZZZZZZZZZZZZZ";
      const PROPIO = "01JYYYYYYYYYYYYYYYYYYYYYYY";
      meter.run("TC", ids.marca_id, ids.persona_id, JSON.stringify({ estilo_id: ESTILO, url: "u", nombre: "n", video_competencia_id: "V1" }), ahora, ahora);
      meter.run("TP", ids.marca_id, ids.persona_id, JSON.stringify({ estilo_id: PROPIO, url: "u", nombre: "n" }), ahora, ahora);
      for (const [t, e] of [["TC", ESTILO], ["TP", PROPIO]]) {
        fs.mkdirSync(path.join(carpeta, "estilos", e, "referencia"), { recursive: true });
        fs.writeFileSync(path.join(carpeta, "estilos", e, "referencia", "reel.mp4"), "x");
        fs.mkdirSync(path.join(carpeta, "trabajos", t, "transcribir", "entrada"), { recursive: true });
        fs.writeFileSync(path.join(carpeta, "trabajos", t, "transcribir", "entrada", "video.mp4"), "x");
      }
      expect(recuperarTrasCierre(db)).toBe(2);
      // Sin fila de estilo, la carpeta entera del clon fuera; la del «Estilo desde un enlace» de siempre se queda.
      expect(fs.existsSync(path.join(carpeta, "estilos", ESTILO))).toBe(false);
      expect(fs.existsSync(path.join(carpeta, "trabajos", "TC", "transcribir"))).toBe(false);
      expect(fs.existsSync(path.join(carpeta, "estilos", PROPIO, "referencia", "reel.mp4"))).toBe(true);
    } finally {
      process.env.MCLIPS_DATOS = antes;
      fs.rmSync(carpeta, { recursive: true, force: true });
    }
  });

  it("H4 (FR-041): al abrir la app, lo que quedó en cola arranca sin esperar a que se encole otro", async () => {
    // Una base en disco con un trabajo «en_cola» de la sesión anterior (la app se cerró antes de que empezara).
    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-cola-"));
    const previa = abrirBase(path.join(carpeta, "maestria.db"));
    aplicarMigraciones(previa, CARPETA_MIGRACIONES);
    const c = crearCuenta(previa, "ana@ejemplo.com", "contrasena-larga");
    const ahora = "2026-12-08T00:00:00Z";
    previa
      .prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES ('T9',?,?,'paginas',0,'en_cola',?,?,?)")
      .run(c.marca.id, c.persona.id, JSON.stringify({ clip_id: "NO_EXISTE" }), ahora, ahora);
    previa.close();

    const antes = { datos: process.env.MCLIPS_DATOS, migraciones: process.env.MCLIPS_MIGRACIONES };
    process.env.MCLIPS_DATOS = carpeta;
    process.env.MCLIPS_MIGRACIONES = CARPETA_MIGRACIONES;
    fijarBase(null);
    reiniciarCola();
    try {
      const abierta = obtenerBase();
      const estado = () => (abierta.prepare("SELECT estado FROM trabajo WHERE id = 'T9'").get() as { estado: string }).estado;
      for (let i = 0; i < 100 && estado() === "en_cola"; i++) await espera(20);
      // El clip no existe: falla enseguida. Lo que importa es que arrancó (ya no está en cola).
      expect(estado()).not.toBe("en_cola");
    } finally {
      fijarBase(null);
      reiniciarCola();
      process.env.MCLIPS_DATOS = antes.datos;
      if (antes.migraciones === undefined) delete process.env.MCLIPS_MIGRACIONES;
      else process.env.MCLIPS_MIGRACIONES = antes.migraciones;
    }
  });

  it("P18 (regla 51, FR-041): un pesado que quedó a medias al cerrar no se vuelve a ejecutar ni bloquea; pedirlo otra vez crea uno nuevo", async () => {
    const entrada = { dominio: { clip_id: "C1" }, entradas: { video: "/v.mp4" }, opciones: {} }; // forma canónica (claves ordenadas)
    const ahora = "2026-12-08T00:00:00Z";
    db.prepare(
      "INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, progreso, entrada_json, creado_en, actualizado_en) VALUES ('A_MEDIAS',?,?,'versiones',1,'en_curso',0.4,?,?,?)",
    ).run(ids.marca_id, ids.persona_id, JSON.stringify(entrada), ahora, ahora);

    // Al abrir: pasa a fallido (cierre inesperado), no a la cola.
    expect(recuperarTrasCierre(db)).toBe(1);
    const cola = new Cola(db);
    const vistos: unknown[] = [];
    cola.registrar("versiones", { pesado: true }, async (e) => {
      vistos.push(e);
    });
    await espera(20);
    expect(vistos).toEqual([]); // la cola nueva no lo retoma
    expect((db.prepare("SELECT estado FROM trabajo WHERE id = 'A_MEDIAS'").get() as { estado: string }).estado).toBe("fallido");

    // El mismo pedido es otro trabajo (uno fallido no cuenta para la regla 51) y corre una sola vez; no espera al de antes.
    const nuevo = cola.encolar({ ...ids, tipo: "versiones", entrada });
    expect(nuevo.id).not.toBe("A_MEDIAS");
    await cola.esperarVacia();
    expect(vistos).toHaveLength(1);
    expect((db.prepare("SELECT estado FROM trabajo WHERE id = ?").get(nuevo.id) as { estado: string }).estado).toBe("hecho");
    expect((db.prepare("SELECT estado FROM trabajo WHERE id = 'A_MEDIAS'").get() as { estado: string }).estado).toBe("fallido");
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'versiones'").get() as { n: number }).n).toBe(2);
  });
});
