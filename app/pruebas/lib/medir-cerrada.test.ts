// B5 · medir con la app cerrada: el plist se genera en una carpeta temporal y launchctl es falso. Nunca se carga nada.
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { abrirBase } from "@/lib/base";
import { aplicarMigraciones } from "@/lib/migraciones";
import { ETIQUETA, generarPlist, instalarMedicion, quitarMedicion, estadoMedicion, medirUnaVez, buscarRaiz, type Entorno } from "@/lib/medir-cerrada";
import { CARPETA_MIGRACIONES } from "../ayuda";

let home: string;
let llamadas: string[][];
let codigos: Record<string, number>;

function entorno(plataforma: NodeJS.Platform = "darwin"): Entorno {
  return {
    home,
    plataforma,
    uid: 501,
    ejecutar: (programa, args) => {
      llamadas.push([programa, ...args]);
      return { codigo: codigos[args[0]] ?? 0, salida: "" };
    },
  };
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-medir-"));
  llamadas = [];
  codigos = {};
});

const opciones = { raiz: "/Volúmenes/A & B/Maestria", datos: "/datos/<mios>", node: "/opt/node/bin/node", log: "/l/medir.log" };

describe("generarPlist", () => {
  it("lleva etiqueta, script, entorno, cada hora sin arrancar al cargar y rutas escapadas para XML", () => {
    const p = generarPlist({ ...opciones, puerto: "4400" });
    expect(p).toContain(`<key>Label</key><string>${ETIQUETA}</string>`);
    expect(p).toContain("<string>/bin/zsh</string><string>/Volúmenes/A &amp; B/Maestria/mac/medir.sh</string>");
    expect(p).toContain("<key>MCLIPS_DATOS</key><string>/datos/&lt;mios&gt;</string>");
    expect(p).toContain("<key>MCLIPS_NODE</key><string>/opt/node/bin/node</string>");
    expect(p).toContain("<key>MCLIPS_PUERTO</key><string>4400</string>");
    expect(p).toContain("<key>PATH</key><string>/opt/node/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>");
    expect(p).toContain("<key>StartInterval</key><integer>3600</integer>");
    expect(p).toContain("<key>RunAtLoad</key><false/>");
    expect(p).toContain("<key>ProcessType</key><string>Background</string>");
    expect(p).toContain("<key>StandardOutPath</key><string>/l/medir.log</string>");
    expect(p).toContain("<key>StandardErrorPath</key><string>/l/medir.log</string>");
    expect(generarPlist(opciones)).not.toContain("MCLIPS_PUERTO");
  });

  it.runIf(process.platform === "darwin" && fs.existsSync("/usr/bin/plutil"))("plutil -lint lo da por bueno", () => {
    const f = path.join(home, "p.plist");
    fs.writeFileSync(f, generarPlist({ ...opciones, puerto: "4400" }));
    const r = spawnSync("/usr/bin/plutil", ["-lint", f], { encoding: "utf8" });
    expect(r.stdout + r.stderr).toMatch(/OK/);
    expect(r.status).toBe(0);
  });
});

describe("instalar y quitar (launchctl falso)", () => {
  const plist = () => path.join(home, "Library", "LaunchAgents", `${ETIQUETA}.plist`);
  const log = () => path.join(home, "Library", "Logs", "MaestriaClips", "medir.log");

  it("instalar escribe el plist 0644, crea la carpeta del log, hace bootout y bootstrap con los argumentos exactos", () => {
    const e = instalarMedicion({ raiz: "/r", datos: "/d", node: "/n/node" }, entorno());
    expect(fs.statSync(plist()).mode & 0o777).toBe(0o644);
    expect(fs.readFileSync(plist(), "utf8")).toContain(`<key>StandardOutPath</key><string>${log()}</string>`);
    expect(fs.existsSync(path.dirname(log()))).toBe(true);
    expect(llamadas).toEqual([
      ["launchctl", "bootout", `gui/501/${ETIQUETA}`],
      ["launchctl", "bootstrap", "gui/501", plist()],
      ["launchctl", "print", `gui/501/${ETIQUETA}`],
    ]);
    expect(e).toEqual({ disponible: true, activo: true, plist: plist(), log: log() });
  });

  it("si bootout falla (no estaba cargado) sigue; si bootstrap falla, lanza", () => {
    codigos = { bootout: 3 };
    expect(instalarMedicion({ raiz: "/r", datos: "/d", node: "/n/node" }, entorno()).activo).toBe(true);
    codigos = { bootstrap: 5 };
    expect(() => instalarMedicion({ raiz: "/r", datos: "/d", node: "/n/node" }, entorno())).toThrow(/bootstrap salió con 5/);
  });

  it("quitar hace bootout y borra el plist; el estado pasa a inactivo", () => {
    instalarMedicion({ raiz: "/r", datos: "/d", node: "/n/node" }, entorno());
    llamadas = [];
    codigos = { bootout: 3 };
    expect(quitarMedicion(entorno()).activo).toBe(false);
    expect(fs.existsSync(plist())).toBe(false);
    expect(llamadas).toEqual([["launchctl", "bootout", `gui/501/${ETIQUETA}`]]);
  });

  it("estado: sin plist no está activo aunque launchctl diga 0; fuera de macOS ni siquiera pregunta", () => {
    expect(estadoMedicion(entorno()).activo).toBe(false);
    expect(estadoMedicion(entorno("linux"))).toMatchObject({ disponible: false, activo: false });
    expect(llamadas).toEqual([]);
  });

  it("buscarRaiz encuentra la carpeta con mac/medir.sh subiendo desde app/", () => {
    fs.mkdirSync(path.join(home, "mac"));
    fs.writeFileSync(path.join(home, "mac", "medir.sh"), "");
    fs.mkdirSync(path.join(home, "app", "src"), { recursive: true });
    expect(buscarRaiz(path.join(home, "app"))).toBe(home);
    expect(buscarRaiz("/")).toBeNull();
  });
});

describe("medirUnaVez", () => {
  const real = { MCLIPS_SIMULAR: "0" };
  let datos: string;
  beforeEach(() => {
    datos = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-medir-datos-"));
    process.env.MCLIPS_DATOS = datos;
  });

  it("con datos de prueba (carpeta temporal sin MCLIPS_SIMULAR) no hace nada", async () => {
    const leer = vi.fn();
    expect(await medirUnaVez({ leer, entorno: { MCLIPS_DATOS: datos }, log: () => {} })).toBe(0);
    expect(leer).not.toHaveBeenCalled();
  });

  it("sin base no mide ni crea una vacía", async () => {
    const leer = vi.fn();
    expect(await medirUnaVez({ leer, entorno: real, migraciones: CARPETA_MIGRACIONES, log: () => {} })).toBe(0);
    expect(leer).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(datos, "maestria.db"))).toBe(false);
  });

  it("con migraciones pendientes no mide y lo dice", async () => {
    abrirBase(path.join(datos, "maestria.db")).close();
    const leer = vi.fn();
    const lineas: string[] = [];
    expect(await medirUnaVez({ leer, entorno: real, migraciones: CARPETA_MIGRACIONES, log: (l) => lineas.push(l) })).toBe(0);
    expect(leer).not.toHaveBeenCalled();
    expect(lineas.join("\n")).toMatch(/Abre la app una vez/);
  });

  it("con la base al día hace una pasada con el candado de la carpeta de datos; si falla, sale con 1", async () => {
    const db = abrirBase(path.join(datos, "maestria.db"));
    aplicarMigraciones(db, CARPETA_MIGRACIONES);
    db.close();
    const leer = vi.fn(async (o: { db: () => unknown; donde: string; candado?: string }) => {
      expect(o.db()).toBeTruthy();
    });
    expect(await medirUnaVez({ leer, entorno: real, migraciones: CARPETA_MIGRACIONES, log: () => {} })).toBe(0);
    expect(leer).toHaveBeenCalledWith(expect.objectContaining({ donde: "app cerrada", candado: path.join(datos, "metricas.candado") }));
    const lineas: string[] = [];
    expect(await medirUnaVez({ leer: async () => { throw new Error("sin red"); }, entorno: real, migraciones: CARPETA_MIGRACIONES, log: (l) => lineas.push(l) })).toBe(1);
    expect(lineas.join("\n")).toMatch(/sin red/);
  });
});

describe("scripts/medir-una-vez.mjs (jiti carga el TS de la app)", () => {
  const SCRIPT = path.resolve(__dirname, "../../scripts/medir-una-vez.mjs");
  const lanzar = (env: Record<string, string>) => {
    const { MCLIPS_SIMULAR: _s, MCLIPS_DATOS: _d, ...resto } = process.env;
    return spawnSync(process.execPath, [SCRIPT], { encoding: "utf8", cwd: "/", env: { ...resto, ...env } });
  };

  it("con datos de prueba sale con 0 sin medir", () => {
    const r = lanzar({ MCLIPS_DATOS: fs.mkdtempSync(path.join(os.tmpdir(), "mclips-medir-js-")) });
    expect(r.stdout).toMatch(/Datos de prueba/);
    expect(r.status).toBe(0);
  });

  it("encuentra las migraciones del repo aunque launchd lo lance desde / y no mide si faltan", () => {
    const datos = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-medir-js-"));
    abrirBase(path.join(datos, "maestria.db")).close();
    const r = lanzar({ MCLIPS_DATOS: datos, MCLIPS_SIMULAR: "0" });
    expect(r.stdout).toMatch(/Abre la app una vez/);
    expect(r.status).toBe(0);
  });
});
