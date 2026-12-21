// Fase 7 · R8: al acabar la validación de un estilo copiado se encola el motor `parecido` (con el reel si sigue, si no con
// sus fotogramas) y su nota queda en analisis.json → parecido; GET /api/estilos/:id/parecido la da con la misma protección
// que /video y /original. Motores falsos: ni ffmpeg ni python.
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";

const motor = vi.hoisted(() => ({ pedidos: [] as { motor: string; entradas: Record<string, string>; opciones?: Record<string, unknown> }[], parecido: null as unknown }));
vi.mock("@/lib/motores", async (original) => {
  const m = await original<typeof import("@/lib/motores")>();
  return {
    ...m,
    ejecutarMotor: async (p: { motor: string; trabajo_id: string; entradas: Record<string, string>; opciones?: Record<string, unknown> }) => {
      motor.pedidos.push({ motor: p.motor, entradas: p.entradas, opciones: p.opciones });
      const carpeta = path.join(process.env.MCLIPS_DATOS!, "trabajos", p.trabajo_id);
      fs.mkdirSync(path.join(carpeta, "salida"), { recursive: true });
      if (p.motor === "reelkit") {
        const video = path.join(carpeta, "salida", "reel.mp4");
        fs.writeFileSync(video, "render");
        return { estado: "ok", archivos: [{ ruta: "salida/reel.mp4", ruta_absoluta: video, tipo: "video" }], datos: {}, avisos: [], tiempos_s: {}, carpeta };
      }
      if (p.motor === "parecido") return { estado: "ok", archivos: [], datos: { parecido: motor.parecido }, avisos: [], tiempos_s: {}, carpeta };
      throw new Error(`motor no previsto: ${p.motor}`);
    },
  };
});

const sesion = await import("@/app/api/sesion/route");
const rutaParecido = await import("@/app/api/estilos/[id]/parecido/route");
const validar = await import("@/app/api/estilos/[id]/validar/route");
const { colaDeLaApp } = await import("@/lib/trabajos");
const { nuevoId } = await import("@/lib/ulid");

const PARECIDO = {
  nota: 72,
  por_aspecto: { ritmo: 90, subtitulos: 40, color: 30, sonidos: null, zooms: 85 },
  afinable: ["subtitulos"],
  cuenta_color: false,
  notas: ["Con tu marca el color es el tuyo: no cuenta para la nota."],
  medidas: { referencia: { subtitulos: { y: 0.75 } }, render: { subtitulos: { y: 0.25 } } },
  desde: "fotogramas",
};
const T = "2026-12-01T00:00:00Z";
let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  motor.pedidos = [];
  motor.parecido = PARECIDO;
});

function estilo({ copiado = true, reel = false, eliminado = false } = {}): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  const dir = path.join(datos, rel);
  fs.mkdirSync(path.join(dir, "referencia", "fotogramas"), { recursive: true });
  fs.writeFileSync(path.join(dir, "muestra.mp4"), "x");
  fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify({ scenes: [], cta: { keyword: "PALABRA", label: "Comenta:" }, modo: "marca" }));
  fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras: [] }));
  if (copiado) {
    fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, url: "https://www.instagram.com/reel/ABC/", duracion_s: 12.5, copiado: [] }));
    fs.writeFileSync(path.join(dir, "referencia", "fotogramas", "f_00_0.00s.jpg"), "jpg");
    fs.writeFileSync(path.join(dir, "referencia", "fotogramas", "f_01_0.50s.jpg"), "jpg");
  }
  if (reel) fs.writeFileSync(path.join(dir, "referencia", "reel.mp4"), "reel");
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'borrador', ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, `E${id.slice(-5)}`, rel, T, T, eliminado ? T : null,
  );
  return id;
}

const analisis = (id: string) => JSON.parse(fs.readFileSync(path.join(datos, "estilos", id, "analisis.json"), "utf8"));
const leer = (id: string, conSesion = true) => rutaParecido.GET(peticion("GET", `/api/estilos/${id}/parecido`, conSesion ? { cookie } : {}), params({ id }));

async function validarYEsperar(id: string) {
  const r = await validar.POST(peticion("POST", `/api/estilos/${id}/validar`, { cookie }), params({ id }));
  expect(r.status).toBe(202);
  // La cola despacha el parecido al terminar la validación: se espera a que no quede nada.
  for (let i = 0; i < 5; i++) await colaDeLaApp(db).esperarVacia();
}

describe("parecido tras validar un estilo copiado", () => {
  it("sin el reel: el motor recibe la prueba, los fotogramas con su segundo, la duración y el modo; la nota queda en analisis.json", async () => {
    const id = estilo();
    await validarYEsperar(id);
    const p = motor.pedidos.find((x) => x.motor === "parecido")!;
    expect(p, "se encoló el parecido").toBeTruthy();
    expect(p.entradas.render).toBe(path.join(datos, "estilos", id, "prueba.mp4"));
    expect(p.entradas.referencia).toBeUndefined();
    expect(p.entradas.fotograma_01).toBe(path.join(datos, "estilos", id, "referencia", "fotogramas", "f_01_0.50s.jpg"));
    expect(p.opciones).toEqual({ modo: "marca", duracion_s: 12.5, fotogramas: { fotograma_00: 0, fotograma_01: 0.5 } });
    const a = analisis(id);
    expect(a.url).toBe("https://www.instagram.com/reel/ABC/"); // lo demás de analisis.json sigue
    expect(a.parecido).toMatchObject({ nota: 72, afinable: ["subtitulos"], cuenta_color: false, por_aspecto: { sonidos: null } });
    expect(typeof a.parecido.calculado_en).toBe("string");

    const r = await leer(id);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ disponible: true, calculando: false, parecido: { nota: 72, desde: "fotogramas" } });
  });

  it("con el reel guardado se compara con él", async () => {
    const id = estilo({ reel: true });
    await validarYEsperar(id);
    const p = motor.pedidos.find((x) => x.motor === "parecido")!;
    expect(p.entradas.referencia).toBe(path.join(datos, "estilos", id, "referencia", "reel.mp4"));
    expect(p.opciones?.fotogramas).toBeUndefined();
  });

  it("un estilo que no viene de un enlace no lleva parecido: la validación sigue igual", async () => {
    const id = estilo({ copiado: false });
    await validarYEsperar(id);
    expect(motor.pedidos.map((x) => x.motor)).toEqual(["reelkit"]);
    expect((db.prepare("SELECT estado FROM estilo WHERE id = ?").get(id) as { estado: string }).estado).toBe("validado");
    expect(await (await leer(id)).json()).toEqual({ disponible: false, calculando: false, parecido: null });
  });

  it("si el motor devuelve algo que no es una nota, el parecido falla y analisis.json no cambia; el estilo queda validado", async () => {
    motor.parecido = { nota: 300 };
    const id = estilo();
    await validarYEsperar(id);
    expect(analisis(id).parecido).toBeUndefined();
    const t = db.prepare("SELECT estado FROM trabajo WHERE tipo = 'parecido'").get() as { estado: string };
    expect(t.estado).toBe("fallido");
    expect((db.prepare("SELECT estado FROM estilo WHERE id = ?").get(id) as { estado: string }).estado).toBe("validado");
  });

  it("mientras la prueba está en cola: calculando y sin nota (la vieja se olvida al volver a probar)", async () => {
    const id = estilo();
    await validarYEsperar(id);
    expect(analisis(id).parecido).toBeTruthy();
    // Un trabajo de validación en cola (sin despachar) para este estilo.
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'reelkit', 1, 'en_cola', ?, ?, ?)").run(
      nuevoId(), ids.marca_id, ids.persona_id, JSON.stringify({ dominio: { validar_estilo_id: id } }), T, T,
    );
    const { olvidarParecido } = await import("@/lib/parecido");
    olvidarParecido(path.join(datos, "estilos", id));
    expect(await (await leer(id)).json()).toEqual({ disponible: true, calculando: true, parecido: null });
  });

  it("401 sin sesión; 404 si no existe o está borrado", async () => {
    expect((await leer(estilo(), false)).status).toBe(401);
    expect((await leer(nuevoId())).status).toBe(404);
    const r = await leer(estilo({ eliminado: true }));
    expect(r.status).toBe(404);
    expect((await r.json()).error.codigo).toBe("no_encontrado");
  });
});
