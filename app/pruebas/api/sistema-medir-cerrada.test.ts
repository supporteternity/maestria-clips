// B5 · GET/POST/DELETE /api/sistema/medir-cerrada. home temporal y launchctl falso: nunca se carga nada en este Mac.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as ruta from "@/app/api/sistema/medir-cerrada/route";
import { ETIQUETA, fijarEntornoMedicion } from "@/lib/medir-cerrada";

let cookie: string;
let home: string;
let llamadas: string[][];
let datos: string;
const simularAntes = process.env.MCLIPS_SIMULAR;

function entorno(plataforma: NodeJS.Platform = "darwin") {
  fijarEntornoMedicion({
    home,
    plataforma,
    uid: 501,
    ejecutar: (programa, args) => {
      llamadas.push([programa, ...args]);
      return { codigo: 0, salida: "" };
    },
  });
}

beforeEach(async () => {
  ({ datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  home = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-medir-api-"));
  llamadas = [];
  entorno();
});
afterEach(() => {
  fijarEntornoMedicion(null);
  process.env.MCLIPS_SIMULAR = simularAntes;
});

const plist = () => path.join(home, "Library", "LaunchAgents", `${ETIQUETA}.plist`);

describe("/api/sistema/medir-cerrada", () => {
  it("exige sesión", async () => {
    expect((await ruta.GET(peticion("GET", "/api/sistema/medir-cerrada"))).status).toBe(401);
    expect((await ruta.POST(peticion("POST", "/api/sistema/medir-cerrada"))).status).toBe(401);
  });

  it("POST instala con la carpeta de datos actual y DELETE lo quita; GET lo refleja", async () => {
    process.env.MCLIPS_SIMULAR = "0"; // la app real: con simulación o datos de prueba se niega (abajo)
    const antes = await (await ruta.GET(peticion("GET", "/api/sistema/medir-cerrada", { cookie }))).json();
    expect(antes).toMatchObject({ disponible: true, activo: false, plist: plist() });
    const r = await ruta.POST(peticion("POST", "/api/sistema/medir-cerrada", { cookie }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ disponible: true, activo: true });
    const xml = fs.readFileSync(plist(), "utf8");
    expect(xml).toContain(`<key>MCLIPS_DATOS</key><string>${datos}</string>`);
    expect(xml).toContain(`<key>MCLIPS_NODE</key><string>${process.execPath}</string>`);
    expect(xml).toContain(path.join(path.resolve(process.cwd(), ".."), "mac", "medir.sh"));
    expect(llamadas).toContainEqual(["launchctl", "bootstrap", "gui/501", plist()]);
    const d = await ruta.DELETE(peticion("DELETE", "/api/sistema/medir-cerrada", { cookie }));
    expect(await d.json()).toMatchObject({ activo: false });
    expect(fs.existsSync(plist())).toBe(false);
  });

  it("en simulación o con datos de prueba, 409 sin tocar ~/Library", async () => {
    const r = await ruta.POST(peticion("POST", "/api/sistema/medir-cerrada", { cookie }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("no_en_pruebas");
    delete process.env.MCLIPS_SIMULAR; // datos en carpeta temporal y sin MCLIPS_SIMULAR = datos de prueba
    expect((await ruta.POST(peticion("POST", "/api/sistema/medir-cerrada", { cookie }))).status).toBe(409);
    expect(fs.existsSync(path.join(home, "Library"))).toBe(false);
    expect(llamadas).toEqual([]);
  });

  it("fuera de macOS: GET dice que no está disponible y POST da 501", async () => {
    entorno("win32");
    process.env.MCLIPS_SIMULAR = "0";
    expect(await (await ruta.GET(peticion("GET", "/api/sistema/medir-cerrada", { cookie }))).json()).toMatchObject({ disponible: false, activo: false });
    const r = await ruta.POST(peticion("POST", "/api/sistema/medir-cerrada", { cookie }));
    expect(r.status).toBe(501);
    expect((await r.json()).error.codigo).toBe("no_disponible");
    expect(llamadas).toEqual([]);
  });
});
