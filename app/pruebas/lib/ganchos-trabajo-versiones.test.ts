// Decisión 3.6: el trabajo «versiones» de la cola pide los ganchos a Claude antes del motor, se los pasa en
// opciones.ganchos y las versiones quedan con gancho_origen «ia». Si Claude falla, el motor recibe lo de siempre y el
// trabajo lleva el aviso. Motor y Claude falsos: ni ffmpeg ni llamadas de verdad.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { crearCuenta } from "@/lib/sesion";
import { fijarEjecutorIA } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";

const motor = vi.hoisted(() => ({ opciones: [] as unknown[] }));
vi.mock("@/lib/motores", async (original) => {
  const m = await original<typeof import("@/lib/motores")>();
  const FORMATOS = ["base", "vertical_completo", "franjas_titulo", "titulo_subrayado", "titulo_desaparece"];
  return {
    ...m,
    ejecutarMotor: async (p: { motor: string; trabajo_id: string; subcarpeta?: string; entradas: Record<string, string>; opciones?: Record<string, unknown> }) => {
      const carpeta = path.join(process.env.MCLIPS_DATOS!, "trabajos", p.trabajo_id, p.subcarpeta ?? p.motor);
      fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
      if (p.motor === "limpiar") {
        const destino = path.join(carpeta, "salida", path.basename(p.entradas.video));
        fs.copyFileSync(p.entradas.video, destino);
        return { estado: "ok", archivos: [{ ruta: `salida/${path.basename(destino)}`, ruta_absoluta: destino, tipo: "video" }], datos: {}, avisos: [], tiempos_s: {}, carpeta };
      }
      if (p.motor !== "versiones") throw new Error(`motor no previsto: ${p.motor}`);
      motor.opciones.push(p.opciones ?? {});
      const ganchos = (p.opciones?.ganchos as string[] | undefined) ?? ["P1", "P2", "P3", "P4", "P5"];
      const versiones = FORMATOS.map((formato, i) => {
        fs.writeFileSync(path.join(carpeta, "salida", `version_${i + 1}.mp4`), "vídeo");
        return { numero: i + 1, formato, archivo: `salida/version_${i + 1}.mp4`, huella_dhash: [`${i}abc`], gancho: ganchos[i], gancho_aspecto: "maestria" };
      });
      return { estado: "ok", archivos: [], datos: { duracion_s: 30, versiones }, avisos: [], tiempos_s: {}, carpeta };
    },
  };
});

const { colaDeLaApp } = await import("@/lib/trabajos");

let db: Database.Database;
let datos: string;
let ids: { marca_id: string; persona_id: string };
let respuesta: string;
const T = "2026-12-01T00:00:00.000Z";
const BUENOS = ["Esto cambia cómo grabas", "Nadie te cuenta este truco", "El error que te cuesta", "Prueba esto antes de grabar", "Así dupliqué mis ventas"];

beforeEach(() => {
  ({ db, datos } = prepararApp());
  const c = crearCuenta(db, "ana@ejemplo.com", "contrasena-larga");
  ids = { marca_id: c.marca.id, persona_id: c.persona.id };
  motor.opciones = [];
  respuesta = JSON.stringify({ ganchos: BUENOS });
  const falso: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    return { codigo: 0, salida: respuesta, stdout: respuesta };
  };
  fijarEjecutorIA(falso);
});
afterEach(() => fijarEjecutorIA(null));

function unClip(): { clip_id: string; video: string } {
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', ?, ?, 'archivo', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
  fs.mkdirSync(path.join(datos, "clips"), { recursive: true });
  const video = path.join(datos, "clips", "C.mp4");
  fs.writeFileSync(video, "vídeo");
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES ('C', ?, ?, 'B', 0, 30, 'clips/C.mp4', ?, ?)").run(ids.marca_id, ids.persona_id, T, T);
  return { clip_id: "C", video };
}

async function crearVersiones(): Promise<{ estado: string; resultado: { avisos?: string[] } }> {
  const { clip_id, video } = unClip();
  const cola = colaDeLaApp(db);
  const t = cola.encolar({ ...ids, tipo: "versiones", entrada: { entradas: { video }, opciones: { titulo_texto: "Hola" }, dominio: { clip_id, gancho_origen: "plantilla" } } });
  await cola.esperarVacia();
  const f = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(t.id) as { estado: string; resultado_json: string };
  return { estado: f.estado, resultado: JSON.parse(f.resultado_json) };
}

const guardadas = () => db.prepare("SELECT gancho_pantalla, gancho_origen FROM version WHERE clip_id = 'C' AND eliminado_en IS NULL ORDER BY gancho_pantalla").all() as { gancho_pantalla: string; gancho_origen: string }[];

describe("trabajo «versiones» con Ganchos que aprenden", () => {
  it("apagado: el motor recibe lo de siempre y el origen es el del dominio", async () => {
    const r = await crearVersiones();
    expect(r.estado).toBe("hecho");
    expect(motor.opciones).toEqual([{ titulo_texto: "Hola" }]);
    expect(new Set(guardadas().map((v) => v.gancho_origen))).toEqual(new Set(["plantilla"]));
  });

  it("encendido: el motor recibe los 5 ganchos de Claude y las versiones quedan con origen «ia»", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    const r = await crearVersiones();
    expect(r.estado).toBe("hecho");
    expect(motor.opciones).toEqual([{ titulo_texto: "Hola", ganchos: BUENOS }]);
    expect(guardadas().map((v) => v.gancho_pantalla).sort()).toEqual([...BUENOS].sort());
    expect(new Set(guardadas().map((v) => v.gancho_origen))).toEqual(new Set(["ia"]));
  });

  it("encendido y Claude no vale: plantillas, origen del dominio y el aviso en el trabajo", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    respuesta = '{"ganchos":[]}';
    const r = await crearVersiones();
    expect(r.estado).toBe("hecho");
    expect(motor.opciones).toEqual([{ titulo_texto: "Hola" }]);
    expect(new Set(guardadas().map((v) => v.gancho_origen))).toEqual(new Set(["plantilla"]));
    expect(r.resultado.avisos?.join(" ")).toMatch(/plantillas/);
  });
});
