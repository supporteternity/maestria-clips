import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as sistema from "@/app/api/sistema/route";
import * as disco from "@/app/api/sistema/disco/route";
import * as actualizar from "@/app/api/sistema/actualizar/route";
import * as estilos from "@/app/api/estilos/route";
import * as validar from "@/app/api/estilos/[id]/validar/route";
import * as brutos from "@/app/api/brutos/route";
import { fijarEspacioLibre, AVISO_POCO_DISCO_BYTES, tamanoCarpeta } from "@/lib/sistema";
import { ESTILOS_DE_SERIE } from "@/lib/estilos";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let clip: string;
const GB = 1024 ** 3;

beforeAll(() => {
  clip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mclips-sis-")), "v.mp4");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "mandelbrot=size=160x90:rate=10", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", clip]);
});
beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
});
afterEach(() => fijarEspacioLibre(null));

describe("sistema", () => {
  it("da la versión, la carpeta de datos y exige sesión", async () => {
    const j = await (await sistema.GET(peticion("GET", "/api/sistema", { cookie }))).json();
    expect(j.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(j.carpeta_datos).toBe(datos);
    expect((await sistema.GET(peticion("GET", "/api/sistema"))).status).toBe(401);
  });

  it("disco: cuánto ocupa cada carpeta (sin seguir enlaces) y aviso solo si queda poco", async () => {
    fs.mkdirSync(path.join(datos, "brutos", "a"), { recursive: true });
    fs.writeFileSync(path.join(datos, "brutos", "a", "x.bin"), Buffer.alloc(3000));
    fs.mkdirSync(path.join(datos, "trabajos"), { recursive: true });
    fs.writeFileSync(path.join(datos, "trabajos", "y.bin"), Buffer.alloc(500));
    fs.symlinkSync("/etc", path.join(datos, "trabajos", "enlace")); // no se sigue: no cuenta /etc
    fijarEspacioLibre(() => 50 * GB);
    const j = await (await disco.GET(peticion("GET", "/api/sistema/disco", { cookie }))).json();
    expect(j.carpetas).toEqual([{ nombre: "brutos", bytes: 3000 }, { nombre: "trabajos", bytes: expect.any(Number) }]);
    expect(j.carpetas[1].bytes).toBeLessThan(2000);
    expect(j.libre_bytes).toBe(50 * GB);
    expect(j.aviso).toBeNull();
    fijarEspacioLibre(() => AVISO_POCO_DISCO_BYTES - 1);
    expect((await (await disco.GET(peticion("GET", "/api/sistema/disco", { cookie }))).json()).aviso).toMatch(/poco espacio/);
    expect(tamanoCarpeta(path.join(datos, "no-existe"))).toBe(0);
  });

  it("actualizar dice con claridad que todavía no está disponible; validar un estilo sin carpeta pide lo que falta", async () => {
    const a = await actualizar.POST(peticion("POST", "/api/sistema/actualizar", { cookie }));
    expect(a.status).toBe(501);
    // Historia 8: se actualiza con doble clic en «Actualizar Maestria Clips.command», no con mac/actualizar.sh.
    const mensaje = (await a.json()).error.mensaje;
    expect(mensaje).toMatch(/Actualizar Maestria Clips\.command/);
    expect(mensaje).not.toMatch(/actualizar\.sh/);
    // Regla 48 y fase 5 del plan v2: la lista solo trae los estilos que vienen con la app (el de serie y los 5 medidos).
    expect((await (await estilos.GET(peticion("GET", "/api/estilos", { cookie }))).json()).estilos.map((e: { nombre: string }) => e.nombre).sort()).toEqual(ESTILOS_DE_SERIE.map((e) => e.nombre).sort());
    expect((await validar.POST(peticion("POST", "/api/estilos/NO/validar", { cookie }), params({ id: "NO" }))).status).toBe(404);
    const t = "2026-12-01T00:00:00Z";
    const p = (db.prepare("SELECT id FROM persona").get() as { id: string }).id;
    const m = (db.prepare("SELECT id FROM marca").get() as { id: string }).id;
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, creado_en, actualizado_en) VALUES ('E1', ?, ?, 'Mío', 'estilos/mio', 'reelkit', ?, ?)").run(m, p, t, t);
    const v = await validar.POST(peticion("POST", "/api/estilos/E1/validar", { cookie }), params({ id: "E1" }));
    expect(v.status).toBe(409);
    expect((await v.json()).error.codigo).toBe("estilo_incompleto");
  });
});

describe("FR-046: archivos grandes o que no caben", () => {
  const subir = (cuerpo: object) => brutos.POST(peticion("POST", "/api/brutos", { cookie, cuerpo }));
  it("si no cabe en el disco, no copia nada", async () => {
    fijarEspacioLibre(() => 1000);
    const r = await subir({ archivo: clip });
    expect(r.status).toBe(507);
    expect((await r.json()).error.codigo).toBe("sin_espacio");
    expect(fs.existsSync(path.join(datos, "brutos"))).toBe(false);
  });

  it("de más de 5 GB pide confirmar antes de empezar (la rama con aceptar_grande no se ejecuta: copiaría 5 GB)", async () => {
    fijarEspacioLibre(() => 100 * GB);
    const enorme = path.join(path.dirname(clip), "enorme.mp4");
    fs.copyFileSync(clip, enorme);
    fs.truncateSync(enorme, 5 * GB + 1); // archivo disperso: no ocupa disco de verdad
    const sin = await subir({ archivo: enorme });
    expect(sin.status).toBe(409);
    const { error } = await sin.json();
    expect(error.codigo).toBe("archivo_grande");
    // H36: en lenguaje de persona, sin jerga de la API, y también en inglés.
    expect(error.mensaje).not.toMatch(/aceptar_grande/);
    expect(error.mensaje).toMatch(/enorme\.mp4.*5 GB.*aceptando el tamaño/);
    expect(error.mensaje_en).toMatch(/enorme\.mp4.*5 GB.*accepting the size/);
    expect(error.mensaje_en).not.toMatch(/aceptar_grande|[áéíóúñ«»]/);
    expect(fs.existsSync(path.join(datos, "brutos"))).toBe(false);
    fs.rmSync(enorme);
  });
});
