// GET /api/clips (contrato, regla 42): todos los clips no borrados de la marca en una sola petición, con filtros
// ?bruto_id= y ?estado= (sin_versiones | con_versiones | publicado) y el más nuevo primero. Solo lectura.
import { describe, it, expect, beforeEach } from "vitest";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as clips from "@/app/api/clips/route";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";

beforeEach(async () => {
  ({ db } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});

function brutoNuevo(marca = ids.marca_id): string {
  const id = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(id, marca, ids.persona_id, T, T);
  return id;
}
function clipNuevo(bruto: string, inicio: number, creado: string, o: { marca?: string; borrado?: boolean; puntuacion?: number } = {}): string {
  const id = nuevoId();
  db.prepare(
    "INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, puntuacion, ruta, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, ?, ?, 'clips/x.mp4', ?, ?, ?)",
  ).run(id, o.marca ?? ids.marca_id, ids.persona_id, bruto, inicio, inicio + 10, o.puntuacion ?? null, creado, creado, o.borrado ? creado : null);
  return id;
}
function versionNueva(clip: string, eliminada = false): string {
  const id = nuevoId();
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, 'base', 'v.mp4', 1, ?, ?, ?)").run(
    id, ids.marca_id, ids.persona_id, clip, T, T, eliminada ? T : null,
  );
  return id;
}
function publicar(version: string, estado: "pendiente" | "publicada" | "fallida"): void {
  const cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', ?, 'Z1', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, cuenta, T, T);
  db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'normal', ?, ?, ?)").run(
    nuevoId(), ids.marca_id, ids.persona_id, version, cuenta, estado, T, T,
  );
}
const leer = (q = "", conSesion = true) => clips.GET(peticion("GET", `/api/clips${q}`, conSesion ? { cookie } : {}));
const idsDe = async (r: Response) => ((await r.json()) as { clips: { id: string }[] }).clips.map((c) => c.id);

describe("GET /api/clips", () => {
  it("lista los clips de la marca con la misma forma que GET /api/brutos/:id/clips, un estado y si es salida de una edición", async () => {
    const b = brutoNuevo();
    const c = clipNuevo(b, 5, "2026-12-01T00:00:01Z", { puntuacion: 0.8 });
    const r = await leer();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      clips: [{ id: c, bruto_id: b, inicio_s: 5, fin_s: 15, puntuacion: 0.8, ruta: "clips/x.mp4", creado_en: "2026-12-01T00:00:01Z", estado: "sin_versiones", editado: false, edicion_numero: null, gancho: null }],
    });
  });

  it("EV-2: el clip que sale de una edición trae su número (el «ed. N» del estudio); el recorte sin puntuación, null", async () => {
    const b = brutoNuevo();
    const origen = clipNuevo(b, 0, T, { puntuacion: 0.8 });
    const recorte = clipNuevo(b, 0, T);
    const salida = clipNuevo(b, 0, T);
    db.prepare("INSERT INTO edicion (id, marca_id, persona_id, clip_origen_id, numero, carpeta, origen, clip_id, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 3, 'ediciones/x', 'chat', ?, 'hecha', ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, origen, salida, T, T);
    const lista = ((await (await leer()).json()) as { clips: { id: string; edicion_numero: number | null }[] }).clips;
    expect(Object.fromEntries(lista.map((c) => [c.id, c.edicion_numero]))).toEqual({ [origen]: null, [recorte]: null, [salida]: 3 });
  });

  it("front fácil P: cada clip trae el gancho de su versión más nueva con gancho (sin borradas); sin gancho, null", async () => {
    const b = brutoNuevo();
    const con = clipNuevo(b, 0, T), sin = clipNuevo(b, 20, T);
    const gancho = (v: string, texto: string, creado: string) => db.prepare("UPDATE version SET gancho = ?, creado_en = ? WHERE id = ?").run(texto, creado, v);
    gancho(versionNueva(con), "Nadie te cuenta esto", "2026-12-01T00:00:01Z");
    gancho(versionNueva(con), "Así facturé 10K", "2026-12-01T00:00:02Z");
    gancho(versionNueva(con, true), "Borrada", "2026-12-01T00:00:03Z");
    versionNueva(sin);
    const lista = ((await (await leer()).json()) as { clips: { id: string; gancho: string | null }[] }).clips;
    expect(Object.fromEntries(lista.map((c) => [c.id, c.gancho]))).toEqual({ [con]: "Así facturé 10K", [sin]: null });
  });

  it("el más nuevo primero; los del mismo recorte, por su inicio", async () => {
    const viejo = brutoNuevo(), nuevo = brutoNuevo();
    const v2 = clipNuevo(viejo, 20, "2026-12-01T00:00:01Z");
    const v1 = clipNuevo(viejo, 0, "2026-12-01T00:00:01Z");
    const n1 = clipNuevo(nuevo, 3, "2026-12-02T00:00:00Z");
    const n2 = clipNuevo(nuevo, 30, "2026-12-02T00:00:00Z");
    expect(await idsDe(await leer())).toEqual([n1, n2, v1, v2]);
  });

  it("deja fuera los borrados y los de otra marca", async () => {
    const otra = "M-OTRA";
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
    const b = brutoNuevo();
    const mio = clipNuevo(b, 0, T);
    clipNuevo(b, 10, T, { borrado: true });
    clipNuevo(brutoNuevo(otra), 0, T, { marca: otra });
    expect(await idsDe(await leer())).toEqual([mio]);
  });

  it("filtra por bruto_id", async () => {
    const a = brutoNuevo(), b = brutoNuevo();
    clipNuevo(a, 0, T);
    const deB = clipNuevo(b, 0, T);
    expect(await idsDe(await leer(`?bruto_id=${b}`))).toEqual([deB]);
    expect(await idsDe(await leer("?bruto_id=NO-EXISTE"))).toEqual([]);
  });

  it("filtra por estado: sin_versiones, con_versiones y publicado", async () => {
    const b = brutoNuevo();
    const sin = clipNuevo(b, 0, T);
    const soloBorrada = clipNuevo(b, 10, T);
    versionNueva(soloBorrada, true);
    const con = clipNuevo(b, 20, T);
    publicar(versionNueva(con), "fallida");
    const pub = clipNuevo(b, 30, T);
    versionNueva(pub);
    publicar(versionNueva(pub), "publicada");
    expect(await idsDe(await leer("?estado=sin_versiones"))).toEqual([sin, soloBorrada]);
    expect(await idsDe(await leer("?estado=con_versiones"))).toEqual([con]);
    expect(await idsDe(await leer("?estado=publicado"))).toEqual([pub]);
    const todos = ((await (await leer()).json()) as { clips: { id: string; estado: string }[] }).clips.map((c) => c.estado);
    expect(todos).toEqual(["sin_versiones", "sin_versiones", "con_versiones", "publicado"]);
    expect(await idsDe(await leer(`?bruto_id=${b}&estado=publicado`))).toEqual([pub]);
  });

  it("400 datos_invalidos con un estado que no existe", async () => {
    const r = await leer("?estado=raro");
    expect(r.status).toBe(400);
    expect((await r.json()).error.codigo).toBe("datos_invalidos");
  });

  it("401 sin sesión", async () => {
    expect((await leer("", false)).status).toBe(401);
  });

  it("solo lectura: no cambia nada ni registra actividad", async () => {
    clipNuevo(brutoNuevo(), 0, T);
    const antes = JSON.stringify([db.prepare("SELECT * FROM clip").all(), db.prepare("SELECT COUNT(*) AS n FROM actividad").get()]);
    await leer();
    expect(JSON.stringify([db.prepare("SELECT * FROM clip").all(), db.prepare("SELECT COUNT(*) AS n FROM actividad").get()])).toBe(antes);
  });
});
