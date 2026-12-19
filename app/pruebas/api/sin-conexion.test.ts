// B8 · regla 22 (FR-045): sin red para un servicio externo → 503 sin_conexion, con el aviso de reintentar, y a Logs.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as competencia from "@/app/api/competencia/route";
import * as previa from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as buscar from "@/app/api/competencia/[id]/buscar/route";
import * as paginas from "@/app/api/clips/[id]/paginas/route";
import * as guiones from "@/app/api/guiones/route";
import * as descripciones from "@/app/api/clips/[id]/descripciones/route";
import { guardarClave } from "@/lib/conexiones";
import { olvidarTokens } from "@/lib/confirmacion";
import { fijarEjecutorIA } from "@/lib/ia";
import { fijarNavegadorPaginas } from "@/lib/paginas";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { conIntegracion } from "@/lib/integraciones";
import { ErrorApiLocal } from "@/lib/api";
import { crearTransporte, ErrorIntegracion } from "@/integraciones/comun/http";
import type Database from "better-sqlite3";

let db: Database.Database;
const ids = { marca_id: "M", persona_id: "P" };

beforeEach(() => {
  ({ db } = prepararApp());
  db.pragma("foreign_keys = OFF");
});

const transporteSinRed = () =>
  crearTransporte({
    servicio: "zernio",
    nombre: "Zernio",
    base: "https://zernio.invalid",
    autenticar: (c) => ({ Authorization: `Bearer ${c}` }),
    clave: () => "clave-de-prueba",
    grabadas: {},
    simular: false,
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
    traducirError: () => ({ codigo: "x", mensaje: "x" }),
  });

describe("regla 22 · sin conexión", () => {
  it("el transporte dice que no hay conexión y que se puede reintentar", async () => {
    const e = await transporteSinRed()({ metodo: "GET", ruta: "/v1/posts" }).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorIntegracion);
    expect(e.codigo).toBe("sin_conexion");
    expect(e.message).toBe("Sin conexión a internet: no se pudo conectar con Zernio. Revisa la conexión y pulsa Reintentar.");
  });

  it("la API responde 503 sin_conexion y lo anota en Logs; los demás fallos del servicio siguen en 502", async () => {
    const e = await conIntegracion(db, ids, "metricas.leer", () => transporteSinRed()({ metodo: "GET", ruta: "/v1/posts" })).catch((x) => x);
    expect(e).toBeInstanceOf(ErrorApiLocal);
    expect(e.codigo).toBe("sin_conexion");
    expect(e.estado).toBe(503);
    expect((db.prepare("SELECT sitio FROM error_app").all() as { sitio: string }[]).map((f) => f.sitio)).toEqual(["metricas.leer"]);
    const otro = await conIntegracion(db, ids, "metricas.leer", async () => {
      throw new ErrorIntegracion("zernio", "sin_respuesta", "Zernio no ha respondido a tiempo.");
    }).catch((x) => x);
    expect(otro.estado).toBe(502);
  });
});

// P19 (FR-045) por las rutas de verdad, sin simulación y sin red (fetch y Claude falsos que fallan como sin conexión).
describe("P19 · FR-045: sin conexión en la competencia y en las páginas oficiales", () => {
  let cookie: string;
  let marca: { marca_id: string; persona_id: string };
  let simularAntes: string | undefined;
  const fetchAntes = globalThis.fetch;

  beforeEach(async () => {
    simularAntes = process.env.MCLIPS_SIMULAR;
    olvidarTokens();
    db.pragma("foreign_keys = ON");
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    marca = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  });
  afterEach(() => {
    globalThis.fetch = fetchAntes;
    fijarEjecutorIA(null);
    fijarNavegadorPaginas(null);
    if (simularAntes === undefined) delete process.env.MCLIPS_SIMULAR;
    else process.env.MCLIPS_SIMULAR = simularAntes;
  });

  it("competencia: buscar sin red acaba el trabajo con sin_conexion y «Reintentar» (no 500), queda en Logs y no guarda vídeos", async () => {
    const cuenta = (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "rival" } }))).json()).cuenta.id as string;
    guardarClave(db, marca, "scrapecreators", "sc_clave_de_prueba_1234");
    const { token_confirmacion } = await (await previa.POST(peticion("POST", `/api/competencia/${cuenta}/buscar/vista-previa`, { cookie }), params({ id: cuenta }))).json();
    process.env.MCLIPS_SIMULAR = "0";
    let llamadas = 0;
    globalThis.fetch = (async () => {
      llamadas++;
      throw new TypeError("fetch failed");
    }) as typeof fetch;

    // T5: la búsqueda va en la cola (202) y el fallo de la página 1 es el error del trabajo, con su código.
    const r = await buscar.POST(peticion("POST", `/api/competencia/${cuenta}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion } }), params({ id: cuenta }));
    expect(r.status, await r.clone().text()).toBe(202);
    const { trabajo_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
    expect(llamadas).toBeGreaterThan(0);
    expect(t.estado).toBe("fallido");
    const resultado = JSON.parse(t.resultado_json) as { error: string; codigo: string };
    expect(resultado.codigo).toBe("sin_conexion");
    expect(resultado.error).toBe("Sin conexión a internet: no se pudo conectar con ScrapeCreators. Revisa la conexión y pulsa Reintentar.");
    expect((db.prepare("SELECT COUNT(*) n FROM error_app").get() as { n: number }).n).toBeGreaterThan(0);
    expect((db.prepare("SELECT COUNT(*) n FROM video_competencia").get() as { n: number }).n).toBe(0);
  });


  /** Clip transcrito y un Claude que, como `claude -p` sin red, sale con código 1 y «Connection error». */
  async function paginasSinRed() {
    const { datos } = { datos: process.env.MCLIPS_DATOS! };
    const T = "2026-12-01T00:00:00Z";
    const bruto = nuevoId(), clip = nuevoId();
    const tr = `brutos/${bruto}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: [{ texto: "Notion", inicio: 10.2, fin: 10.6 }] }));
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, marca.marca_id, marca.persona_id, tr, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, 'clips/x.mp4', ?, ?)").run(clip, marca.marca_id, marca.persona_id, bruto, T, T);
    delete process.env.MCLIPS_SIMULAR;
    const ejecutor: Ejecutor = async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      return { codigo: 1, salida: "API Error: Connection error.", stdout: "", stderr: "API Error: Connection error. (getaddrinfo ENOTFOUND api.anthropic.com)" };
    };
    fijarEjecutorIA(ejecutor);
    fijarNavegadorPaginas({ navegador: "/nav", ejecutor: async () => ({ codigo: 1, salida: "net::ERR_INTERNET_DISCONNECTED" }), resolver: async () => ["93.184.216.34"] });
    const r = await paginas.POST(peticion("POST", `/api/clips/${clip}/paginas`, { cookie }), params({ id: clip }));
    expect(r.status, await r.clone().text()).toBe(202);
    const { trabajo_id } = await r.json();
    await colaDeLaApp(db).esperarVacia();
    const t = db.prepare("SELECT estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { estado: string; resultado_json: string };
    return { estado: t.estado, resultado: JSON.parse(t.resultado_json) as { error: string; codigo?: string } };
  }

  it("páginas: sin red, el trabajo falla con un código conocido y un mensaje para reintentar (no error_interno)", async () => {
    const t = await paginasSinRed();
    expect(t.estado).toBe("fallido");
    expect(t.resultado.codigo).toBeTruthy();
    expect(t.resultado.codigo).not.toBe("error_interno");
    expect(t.resultado.error).toMatch(/Reintentar/);
  });

  it("páginas: sin red, el trabajo falla con sin_conexion (no respuesta_invalida)", async () => {
    const t = await paginasSinRed();
    expect(t.resultado.codigo).toBe("sin_conexion");
    expect(t.resultado.error).toBe("Sin conexión a internet: no se pudo conectar con Claude. Revisa la conexión y pulsa Reintentar.");
  });
});

// FR-045 / regla 22: `claude -p` sin red → 503 sin_conexion en todo lo que pasa por pedirJsonAClaude (guiones, descripciones…).
describe("FR-045: Claude sin red responde 503 sin_conexion", () => {
  let cookie: string;
  let marca: { marca_id: string; persona_id: string };
  let simularAntes: string | undefined;
  const T = "2026-12-01T00:00:00Z";

  beforeEach(async () => {
    simularAntes = process.env.MCLIPS_SIMULAR;
    db.pragma("foreign_keys = ON");
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    marca = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  });
  afterEach(() => {
    fijarEjecutorIA(null);
    if (simularAntes === undefined) delete process.env.MCLIPS_SIMULAR;
    else process.env.MCLIPS_SIMULAR = simularAntes;
  });

  /** Claude falso conectado que, al pedirle algo, sale como lo hace claude CLI 2.1.x sin red (o con lo que se le dé). */
  function claudeQueFalla(salida: { codigo: number; stdout?: string; stderr?: string }) {
    const ejecutor: Ejecutor = async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      return { codigo: salida.codigo, salida: [salida.stdout, salida.stderr].filter(Boolean).join("\n"), stdout: salida.stdout ?? "", stderr: salida.stderr ?? "" };
    };
    fijarEjecutorIA(ejecutor);
  }

  async function pedirGuion() {
    const e = nuevoId();
    db.prepare("INSERT INTO estructura (id, marca_id, persona_id, nombre, pasos_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'E', '[]', ?, ?)").run(e, marca.marca_id, marca.persona_id, T, T);
    return guiones.POST(peticion("POST", "/api/guiones", { cookie, cuerpo: { estructura_id: e, tema: "Ventas" } }));
  }

  async function pedirDescripciones() {
    const bruto = nuevoId(), clip = nuevoId(), v = nuevoId();
    const datos = process.env.MCLIPS_DATOS!;
    const tr = `brutos/${bruto}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
    fs.writeFileSync(path.join(datos, tr), JSON.stringify({ idioma: "es", palabras: [] }));
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, marca.marca_id, marca.persona_id, tr, T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, ruta, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 16, 'c.mp4', ?, ?)").run(clip, marca.marca_id, marca.persona_id, bruto, T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 'v.mp4', 1, ?, ?)").run(v, marca.marca_id, marca.persona_id, clip, T, T);
    return descripciones.POST(peticion("POST", `/api/clips/${clip}/descripciones`, { cookie, cuerpo: {} }), params({ id: clip }));
  }

  const SIN_RED = [
    { codigo: 1, stderr: "API Error: Connection error." },
    { codigo: 1, stderr: "API Error: Connection error. (getaddrinfo ENOTFOUND api.anthropic.com)" },
    { codigo: 1, stderr: "Unable to connect to API (ECONNREFUSED)" },
    { codigo: 1, stderr: "Unable to connect to API. Check your internet connection" },
    { codigo: 1, stdout: "This appears to be a network issue. Check your internet connection and try again." },
    { codigo: 1, stderr: "connect ETIMEDOUT 160.79.104.10:443" },
    { codigo: 1, stderr: "getaddrinfo EAI_AGAIN api.anthropic.com" },
  ];

  it("guion: cada aviso de red de claude CLI da 503 sin_conexion con «Reintentar», mensaje_en y error en Logs", async () => {
    for (const salida of SIN_RED) {
      claudeQueFalla(salida);
      const r = await pedirGuion();
      expect(r.status, JSON.stringify(salida)).toBe(503);
      const { error } = await r.json();
      expect(error).toEqual({
        codigo: "sin_conexion",
        mensaje: "Sin conexión a internet: no se pudo conectar con Claude. Revisa la conexión y pulsa Reintentar.",
        mensaje_en: "No internet connection: could not connect to Claude. Check your connection and press Try again.",
      });
    }
    expect((db.prepare("SELECT COUNT(*) n FROM error_app WHERE texto LIKE 'sin_conexion:%'").get() as { n: number }).n).toBe(SIN_RED.length);
    expect((db.prepare("SELECT COUNT(*) n FROM guion").get() as { n: number }).n).toBe(0);
  });

  it("descripciones: sin red también 503 sin_conexion y no guarda nada", async () => {
    claudeQueFalla(SIN_RED[0]);
    const r = await pedirDescripciones();
    expect(r.status).toBe(503);
    expect((await r.json()).error.codigo).toBe("sin_conexion");
    expect((db.prepare("SELECT COUNT(*) n FROM version WHERE descripcion IS NOT NULL").get() as { n: number }).n).toBe(0);
  });

  it("lo demás sigue igual: un fallo cualquiera es 502 respuesta_invalida; cuota y sesión, sus códigos", async () => {
    claudeQueFalla({ codigo: 1, stderr: "Error: algo se rompió" });
    let r = await pedirGuion();
    expect(r.status).toBe(502);
    expect((await r.json()).error.codigo).toBe("respuesta_invalida");
    claudeQueFalla({ codigo: 0, stdout: "Aquí tienes el guion sobre la red social que pediste (sin JSON)." });
    r = await pedirGuion();
    expect(r.status).toBe(502);
    claudeQueFalla({ codigo: 1, stderr: "Claude usage limit reached. Your limit will reset at 5pm." });
    expect((await (await pedirGuion()).json()).error.codigo).toBe("respuesta_invalida");
    claudeQueFalla({ codigo: 1, stderr: "Invalid API key · Please run /login" });
    expect((await (await pedirGuion()).json()).error.codigo).toBe("claude_no_conectado");
  });
});
