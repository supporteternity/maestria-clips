// E3 · GET /api/conexiones/estado: lo que necesita la tarjeta «Conexiones de tu equipo» de Ajustes, en una llamada.
// Solo lectura: las conexiones guardadas (sin claves), los programas del equipo (--version) y, en modo central, si el
// perfil tiene carpeta de Drive. Nunca lanza `claude -p`, Codex ni nada que gaste, y nunca escribe en Zernio.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { DobleCentral, MATEO, ANA, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { fijarFabricaCentral } from "@/lib/central/cliente";
import { fijarEjecutorRequisitos } from "@/lib/requisitos";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import * as sesion from "@/app/api/sesion/route";
import * as conexion from "@/app/api/conexiones/[servicio]/route";
import * as estado from "@/app/api/conexiones/estado/route";

const SECRETO = "zr_prueba_ABCDEFGH12345678wxyz";
let llamadas: string[] = [];

/** Todo instalado salvo lo que se pida; anota qué se ejecuta. */
function ejecutor(faltan: string[] = []): Ejecutor {
  return async (programa, args) => {
    const nombre = path.basename(programa);
    llamadas.push([nombre, ...args].join(" "));
    if (faltan.includes(nombre)) return { codigo: null, salida: "", fallo: "no_instalado" };
    if (nombre === "ffmpeg" || nombre === "ffprobe") return { codigo: 0, salida: `${nombre} version 7.1.1` };
    if (nombre.startsWith("python")) return args[0] === "--version" ? { codigo: 0, salida: "Python 3.12.4" } : { codigo: 0, salida: "faltan:" };
    if (nombre === "claude") return { codigo: 0, salida: "2.1.0 (Claude Code)" };
    return { codigo: 0, salida: "1.0" };
  };
}

const pedir = (cookie?: string) => estado.GET(peticion("GET", "/api/conexiones/estado", { cookie }));

beforeEach(() => {
  llamadas = [];
});
afterEach(() => {
  fijarEjecutorRequisitos(null);
  fijarFabricaCentral(null);
  desactivarModoCentral();
});

describe("GET /api/conexiones/estado · modo local", () => {
  let cookie: string;
  beforeEach(async () => {
    prepararApp();
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } }));
    cookie = cookieDe(r);
  });

  it("sin sesión → 401", async () => {
    expect((await pedir()).status).toBe(401);
  });

  it("todo instalado: conexiones, los 4 programas de la tarjeta y Drive «sin central»", async () => {
    fijarEjecutorRequisitos(ejecutor());
    const r = await pedir(cookie);
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.drive).toBe("no_aplica");
    expect(d.conexiones.map((c: { servicio: string }) => c.servicio)).toContain("zernio");
    expect(d.requisitos.map((x: { id: string }) => x.id)).toEqual(["ffmpeg", "ffprobe", "python", "claude"]);
    expect(d.filas.map((f: { id: string; semaforo: string }) => [f.id, f.semaforo])).toEqual([
      ["claude", "aviso"],
      ["codex", "aviso"],
      ["zernio", "aviso"],
      ["sistema", "ok"],
    ]);
  });

  it("nunca lanza nada con coste: solo --version y el script de paquetes de Python", async () => {
    fijarEjecutorRequisitos(ejecutor());
    await pedir(cookie);
    expect(llamadas.some((l) => l.startsWith("claude -p") || l.startsWith("codex"))).toBe(false);
    expect(llamadas.filter((l) => l.startsWith("claude"))).toEqual(["claude --version"]);
  });

  it("con la clave de Zernio guardada dice «clave guardada» y nunca la devuelve", async () => {
    fijarEjecutorRequisitos(ejecutor());
    await conexion.PUT(peticion("PUT", "/api/conexiones/zernio", { cookie, cuerpo: { secreto: SECRETO } }), params({ servicio: "zernio" }));
    const texto = await (await pedir(cookie)).text();
    expect(texto).not.toContain(SECRETO);
    expect(texto).not.toContain("secreto_cifrado");
    expect(JSON.parse(texto).filas.find((f: { id: string }) => f.id === "zernio")).toMatchObject({ semaforo: "ok", motivo: "clave_guardada" });
  });

  it("si falta ffmpeg o Python, la fila «sistema» va en rojo y dice cuáles", async () => {
    fijarEjecutorRequisitos(ejecutor(["ffmpeg", "python3"]));
    const d = await (await pedir(cookie)).json();
    expect(d.filas.find((f: { id: string }) => f.id === "sistema")).toMatchObject({ semaforo: "mal", faltan: ["ffmpeg", "python"] });
  });
});

describe("GET /api/conexiones/estado · modo central (Drive del perfil)", () => {
  let doble: DobleCentral;
  let cookie: string;
  beforeEach(async () => {
    prepararApp();
    activarModoCentral();
    doble = new DobleCentral();
    fijarFabricaCentral((t) => doble.clienteCon(t) as unknown as SupabaseClient);
    doble.usuario(MATEO);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(MATEO.id, ID_HUGO, "clipper");
    fijarEjecutorRequisitos(ejecutor());
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: MATEO.email, contrasena: MATEO.contrasena } }));
    cookie = cookieDe(r);
  });

  it("sin carpeta en el perfil → «sin_carpeta» (aviso)", async () => {
    const d = await (await pedir(cookie)).json();
    expect(d.drive).toBe("sin_carpeta");
    expect(d.filas.find((f: { id: string }) => f.id === "drive")).toMatchObject({ semaforo: "aviso" });
  });

  it("con carpeta → «con_carpeta» (ok) y el enlace no sale en la respuesta", async () => {
    const enlace = "https://drive.google.com/drive/folders/carpeta-de-mateo";
    doble.tabla("persona").get(MATEO.id)!.carpeta_drive = enlace;
    const texto = await (await pedir(cookie)).text();
    expect(JSON.parse(texto).drive).toBe("con_carpeta");
    expect(texto).not.toContain("carpeta-de-mateo");
  });

  it("si el central no contesta → «sin_red», sin romper el resto", async () => {
    doble.caido = true;
    const r = await pedir(cookie);
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.drive).toBe("sin_red");
    expect(d.filas.find((f: { id: string }) => f.id === "sistema")).toMatchObject({ semaforo: "ok" });
  });

  it("quien no envía a revisión (p. ej. director): sin fila de Drive y sin preguntar al central por la carpeta", async () => {
    doble.usuario(ANA);
    doble.membresia(ANA.id, ID_HUGO, "director");
    const r = await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: ANA.email, contrasena: ANA.contrasena } }));
    const d = await (await pedir(cookieDe(r))).json();
    expect(d.drive).toBe("no_aplica");
    expect(d.filas.map((f: { id: string }) => f.id)).toEqual(["claude", "codex", "zernio", "sistema"]);
  });
});
