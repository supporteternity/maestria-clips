// M2 · Regla 41 (informe 17, punto 7): inglés en errores y avisos.
// `error.mensaje_en` (y `error.campo` en datos_invalidos), `detalle_en` en los requisitos, `error_en` en las publicaciones
// fallidas, `avisos_en` del tope de créditos de la competencia y la interfaz que los usa con el idioma en inglés.
import { describe, it, expect, beforeEach } from "vitest";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as cuentas from "@/app/api/cuentas/route";
import * as previaPub from "@/app/api/publicaciones/vista-previa/route";
import * as publicacionesRuta from "@/app/api/publicaciones/route";
import * as competencia from "@/app/api/competencia/route";
import * as previaComp from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as buscar from "@/app/api/competencia/[id]/buscar/route";
import * as marcaRuta from "@/app/api/marca/route";
import { fallo, ErrorApiLocal } from "@/lib/api";
import { olvidarTokens } from "@/lib/confirmacion";
import { reiniciarLimites } from "@/lib/limite";
import { nuevoId } from "@/lib/ulid";
import { mesLocal } from "@/lib/fechas";
import { recuperarTrasCierre } from "@/lib/cola";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { guardarClave } from "@/lib/conexiones";
import { errorDeResultado } from "@/lib/pantallas-b";
import { registrarError } from "@/lib/registro";
import { errorEnDePublicacion } from "@/lib/publicaciones";
import { comprobarRequisitos, type Requisito } from "@/lib/requisitos";
import { traducirError, enIdioma, CODIGOS_TRADUCIDOS } from "@/lib/errores-ui";
import { TEXTOS } from "@/i18n/textos";
import type { Ejecutor, ResultadoEjecucion } from "@/integraciones/comun/ejecutor";
import fs from "node:fs";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

const SIN_ACENTOS = /[áéíóúñ¿¡«»]/i;
const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function crearVersion(huella = `h-${nuevoId()}`): string {
  const ahora = new Date().toISOString();
  const bruto = nuevoId();
  const clip = nuevoId();
  const v = nuevoId();
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?)").run(bruto, ids.marca_id, ids.persona_id, ahora, ahora);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 30, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, ahora, ahora);
  const ruta = `versiones/${v}.mp4`;
  fs.mkdirSync(path.join(datos, "versiones"), { recursive: true });
  fs.writeFileSync(path.join(datos, ruta), "video de prueba");
  db.prepare(
    "INSERT INTO version (id, marca_id, persona_id, clip_id, formato, descripcion, huella_dhash, ruta, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'vertical_completo', 'Gancho #uno', ?, ?, 1, ?, ?)",
  ).run(v, ids.marca_id, ids.persona_id, clip, huella, ruta, ahora, ahora);
  return v;
}

function publicacionPrevia(v: string, creado_en: string) {
  db.prepare(
    "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'trial', 'publicada', ?, ?)",
  ).run(nuevoId(), ids.marca_id, ids.persona_id, v, cuenta, creado_en, creado_en);
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  reiniciarLimites();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = {
    marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id,
    persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id,
  };
  const r = await cuentas.POST(peticion("POST", "/api/cuentas", { cookie, cuerpo: { red: "instagram", usuario: "prueba_maestria", zernio_cuenta_id: "66b2e19d8c3f5a7e9d0b1c2d" } }));
  cuenta = (await r.json()).cuenta.id;
});

const pedirPub = (cuerpo: object) => previaPub.POST(peticion("POST", "/api/publicaciones/vista-previa", { cookie, cuerpo }));

describe("error.mensaje_en y error.campo en la respuesta", () => {
  it("fallo() los añade solo si se dan; sin ellos la forma no cambia", async () => {
    expect(await fallo("x", "y", 400).json()).toEqual({ error: { codigo: "x", mensaje: "y" } });
    expect(await fallo("x", "y", 409, {}, { mensaje_en: "In English." }).json()).toEqual({ error: { codigo: "x", mensaje: "y", mensaje_en: "In English." } });
    const e = new ErrorApiLocal("datos_invalidos", "Falta.", 400, { mensaje_en: "Missing.", campo: "tipo" });
    expect(e.mensaje_en).toBe("Missing.");
    expect(e.campo).toBe("tipo");
  });

  it("datos_invalidos trae mensaje_en y campo cuando se sabe qué campo falla", async () => {
    const r = await pedirPub({ version_id: "V", cuenta_social_id: cuenta, tipo: "otro" });
    expect(r.status).toBe(400);
    const { error } = await r.json();
    expect(error.codigo).toBe("datos_invalidos");
    expect(error.campo).toBe("tipo");
    expect(error.mensaje_en).toMatch(/trial/);
    expect(error.mensaje_en).not.toMatch(SIN_ACENTOS);

    const f = await (await pedirPub({ version_id: "V", cuenta_social_id: cuenta, programada_para: "no es fecha" })).json();
    expect(f.error).toMatchObject({ codigo: "datos_invalidos", campo: "programada_para" });
    expect(f.error.mensaje_en).toBeTruthy();
  });

  it("todo datos_invalidos trae mensaje_en, aunque sea uno general (cuerpo que no es JSON)", async () => {
    const req = new Request("http://127.0.0.1:3000/api/publicaciones/vista-previa", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: "{no es json" });
    const { error } = await (await previaPub.POST(req)).json();
    expect(error.codigo).toBe("datos_invalidos");
    expect(error.mensaje_en).toBeTruthy();
    expect(error.mensaje_en).not.toMatch(SIN_ACENTOS);
  });

  it("PUT /api/marca con un campo que no vale: mensaje_en y campo", async () => {
    const r = await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { tope_creditos_mes: -3 } }));
    const { error } = await r.json();
    expect(error).toMatchObject({ codigo: "datos_invalidos", campo: "tope_creditos_mes" });
    expect(error.mensaje_en).toMatch(/credit/i);
  });
});

describe("409 de las reglas de Publicar con mensaje_en (fecha en hora de Mazatlán, en inglés)", () => {
  it("regla_4_dias", async () => {
    const v = crearVersion();
    publicacionPrevia(v, hace(60 * 24 * 3));
    const { error } = await (await pedirPub({ version_id: v, cuenta_social_id: cuenta, tipo: "trial" })).json();
    expect(error.codigo).toBe("regla_4_dias");
    expect(error.mensaje_en).toContain("@prueba_maestria");
    expect(error.mensaje_en).toContain("(Mazatlán time)");
    expect(error.mensaje_en).toMatch(/4 days/);
  });

  it("regla_10_al_dia", async () => {
    for (let i = 0; i < 10; i++) publicacionPrevia(crearVersion(), hace(60 + i * 60));
    const { error } = await (await pedirPub({ version_id: crearVersion(), cuenta_social_id: cuenta, tipo: "trial" })).json();
    expect(error.codigo).toBe("regla_10_al_dia");
    expect(error.mensaje_en).toMatch(/10 Trial Reels/);
    expect(error.mensaje_en).not.toMatch(SIN_ACENTOS);
  });

  it("regla_30_minutos", async () => {
    publicacionPrevia(crearVersion(), hace(10));
    const { error } = await (await pedirPub({ version_id: crearVersion(), cuenta_social_id: cuenta, tipo: "trial" })).json();
    expect(error.codigo).toBe("regla_30_minutos");
    expect(error.mensaje_en).toContain("(Mazatlán time)");
    expect(error.mensaje_en).toMatch(/30 minutes/);
  });
});

describe("competencia: tope_alcanzado y avisos del tope en inglés", () => {
  let comp: string;
  beforeEach(async () => {
    comp = (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "rival_uno" } }))).json()).cuenta.id;
  });
  const pedirPrevia = () => previaComp.POST(peticion("POST", `/api/competencia/${comp}/buscar/vista-previa`, { cookie }), params({ id: comp }));

  it("la vista previa trae avisos_en, en el mismo orden y con los mismos datos", async () => {
    db.prepare("UPDATE marca SET tope_creditos_mes = 1").run();
    const v = await (await pedirPrevia()).json();
    expect(v.avisos).toHaveLength(1);
    expect(v.avisos_en).toHaveLength(1);
    expect(v.avisos_en[0]).toMatch(/0 of 1 credits/);
    db.prepare("UPDATE marca SET tope_creditos_mes = 50").run(); // T5: se mira el máximo de la búsqueda (3 + 36 = 39)
    for (let i = 0; i < 3; i++) {
      const t = new Date();
      db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, creado_en, actualizado_en) VALUES (?, ?, ?, 'scrapecreators', 1, ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, mesLocal(t), t.toISOString(), t.toISOString());
    }
    const w = await (await pedirPrevia()).json();
    expect(w.avisos_en).toHaveLength(1);
    expect(w.avisos_en[0]).toMatch(/80 %|80%/);
    db.prepare("UPDATE marca SET tope_creditos_mes = NULL").run();
    expect((await (await pedirPrevia()).json()).avisos_en).toEqual([]);
  });

  it("tope_alcanzado trae mensaje_en", async () => {
    db.prepare("UPDATE marca SET tope_creditos_mes = 0").run();
    const { token_confirmacion } = await (await pedirPrevia()).json();
    const r = await buscar.POST(peticion("POST", `/api/competencia/${comp}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion } }), params({ id: comp }));
    expect(r.status).toBe(409);
    const { error } = await r.json();
    expect(error.codigo).toBe("tope_alcanzado");
    expect(error.mensaje_en).toMatch(/confirmar_tope/);
    expect(error.mensaje_en).not.toMatch(/[áéíóúñ¿¡]/i);
  });

  it("T5: sin_clave (síncrono, ya en la vista previa y antes de encolar) trae mensaje_en", async () => {
    process.env.MCLIPS_SIMULAR = "0";
    try {
      const v = await pedirPrevia();
      expect(v.status).toBe(400);
      expect((await v.json()).error.mensaje_en).not.toMatch(SIN_ACENTOS);
      const r = await buscar.POST(peticion("POST", `/api/competencia/${comp}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion: "x" } }), params({ id: comp }));
      expect(r.status).toBe(400);
      const { error } = await r.json();
      expect(error.codigo).toBe("sin_clave");
      expect(error.mensaje_en).not.toMatch(SIN_ACENTOS);
    } finally {
      process.env.MCLIPS_SIMULAR = "1";
    }
  });

  it("T5: el error del trabajo de buscar lleva su código y se lee en inglés", async () => {
    guardarClave(db, ids, "scrapecreators", "sc_clave_de_prueba_1234");
    const { token_confirmacion } = await (await pedirPrevia()).json();
    process.env.MCLIPS_SIMULAR = "0";
    const fetchAntes = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    try {
      const r = await buscar.POST(peticion("POST", `/api/competencia/${comp}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion } }), params({ id: comp }));
      expect(r.status).toBe(202);
      const { trabajo_id } = await r.json();
      await colaDeLaApp(db).esperarVacia();
      const t = leerTrabajo(db, ids.marca_id, trabajo_id)!;
      expect(t.estado).toBe("fallido");
      expect((t.resultado as { codigo: string }).codigo).toBe("sin_conexion");
      const en = errorDeResultado(t.resultado, "en")!;
      expect(en).toMatch(/Try again/);
      expect(en).not.toMatch(SIN_ACENTOS);
    } finally {
      globalThis.fetch = fetchAntes;
      process.env.MCLIPS_SIMULAR = "1";
    }
  });

  it("T5: sin créditos (402) en el trabajo de buscar se lee en inglés con su mensaje_en", async () => {
    guardarClave(db, ids, "scrapecreators", "sc_clave_de_prueba_1234");
    const { token_confirmacion } = await (await pedirPrevia()).json();
    process.env.MCLIPS_SIMULAR = "0";
    const fetchAntes = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: "no credits" }), { status: 402 })) as typeof fetch;
    try {
      const r = await buscar.POST(peticion("POST", `/api/competencia/${comp}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion } }), params({ id: comp }));
      expect(r.status).toBe(202);
      const { trabajo_id } = await r.json();
      await colaDeLaApp(db).esperarVacia();
      const t = leerTrabajo(db, ids.marca_id, trabajo_id)!;
      expect((t.resultado as { codigo: string }).codigo).toBe("sin_creditos");
      expect((t.resultado as { mensaje_en?: string }).mensaje_en).toBeTruthy();
      const en = errorDeResultado(t.resultado, "en")!;
      expect(en).toBe((t.resultado as { mensaje_en: string }).mensaje_en);
      expect(en).not.toMatch(SIN_ACENTOS);
    } finally {
      globalThis.fetch = fetchAntes;
      process.env.MCLIPS_SIMULAR = "1";
    }
  });
});

describe("requisitos con detalle_en", () => {
  const NO_INSTALADO: ResultadoEjecucion = { codigo: null, salida: "", fallo: "no_instalado" };
  const ejecutor = (cambios: Record<string, ResultadoEjecucion> = {}, faltan = ""): Ejecutor => async (programa, args) => {
    const nombre = path.basename(programa);
    if (cambios[nombre]) return cambios[nombre];
    if (nombre === "ffmpeg") return { codigo: 0, salida: "ffmpeg version 7.1.1" };
    if (nombre === "ffprobe") return { codigo: 0, salida: "ffprobe version 7.1.1" };
    if (nombre.startsWith("python")) return args[0] === "--version" ? { codigo: 0, salida: "Python 3.12.8" } : { codigo: 0, salida: `faltan:${faltan}` };
    if (nombre === "whisper-cli") return { codigo: 0, salida: "usage" };
    if (nombre === "yt-dlp") return { codigo: 0, salida: "2025.10.22" };
    if (nombre === "claude") return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    return NO_INSTALADO;
  };
  const de = (l: Requisito[], id: string) => l.find((r) => r.id === id)!;

  it("cada requisito trae detalle_en en inglés, bien o mal", async () => {
    const bien = await comprobarRequisitos({ ejecutor: ejecutor(), existe: () => true, entorno: { MCLIPS_WHISPER_MODELO: "/m/ggml-small.bin" } });
    for (const r of bien) {
      expect(typeof r.detalle_en, r.id).toBe("string");
      expect(r.detalle_en, r.id).not.toMatch(SIN_ACENTOS);
    }
    expect(de(bien, "python").detalle_en).toMatch(/3\.12\.8.*with/);
    const mal = await comprobarRequisitos({
      ejecutor: ejecutor({ "yt-dlp": NO_INSTALADO, ffmpeg: { codigo: null, salida: "", fallo: "tiempo" } }, "cv2"),
      existe: () => false,
      entorno: {},
    });
    expect(de(mal, "yt_dlp").detalle_en).toMatch(/not installed/);
    expect(de(mal, "ffmpeg").detalle_en).toMatch(/did not respond in 10 s/);
    expect(de(mal, "python").detalle_en).toMatch(/missing these packages: cv2/);
    expect(de(mal, "whisper").detalle_en).toMatch(/ggml-small\.bin/);
    for (const r of mal) expect(r.detalle_en, r.id).not.toMatch(SIN_ACENTOS);
  });
});

describe("publicaciones fallidas con error_en", () => {
  it("error generado por la app (cierre inesperado) → error_en en inglés; error de Zernio → error_en null", async () => {
    const v = crearVersion();
    const ahora = hace(3);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES ('P1', ?, ?, ?, ?, 'trial', 'pendiente', ?, ?)").run(ids.marca_id, ids.persona_id, v, cuenta, ahora, ahora);
    recuperarTrasCierre(db);
    const e = registrarError(db, { ...ids, sitio: "metricas.estado", texto: "Zernio no pudo publicar Z1: instagram: Media expired" });
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, error_id, creado_en, actualizado_en) VALUES ('P2', ?, ?, ?, ?, 'trial', 'fallida', ?, ?, ?)").run(ids.marca_id, ids.persona_id, v, cuenta, e.id, ahora, ahora);
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, creado_en, actualizado_en) VALUES ('P3', ?, ?, ?, ?, 'trial', 'publicada', ?, ?)").run(ids.marca_id, ids.persona_id, v, cuenta, ahora, ahora);
    const { publicaciones } = await (await publicacionesRuta.GET(peticion("GET", "/api/publicaciones", { cookie }))).json();
    const p = (id: string) => publicaciones.find((x: { id: string }) => x.id === id);
    expect(p("P1").error).toMatch(/La app se cerró/);
    expect(p("P1").error_en).toMatch(/app closed/i);
    expect(p("P2").error).toMatch(/Media expired/);
    expect(p("P2").error_en).toBeNull();
    expect(p("P3").error).toBeNull();
    expect(p("P3").error_en).toBeNull();
  });

  it("el aviso del 409 de duplicado sin post también se traduce, con sus datos", () => {
    const en = errorEnDePublicacion("duplicado (409): Zernio dice que ya tenía este contenido en @ana, pero no encontré su publicación (sin_conexion: x).");
    expect(en).toMatch(/@ana/);
    expect(en).toMatch(/409/);
    expect(en).toMatch(/sin_conexion: x/);
    expect(errorEnDePublicacion("cualquier cosa de Zernio")).toBeNull();
    expect(errorEnDePublicacion(null)).toBeNull();
  });
});

describe("interfaz: un solo sitio elige el inglés", () => {
  it("traducirError usa mensaje_en con la interfaz en inglés, antes que el texto por código", () => {
    const e = { codigo: "datos_invalidos", mensaje: "El tipo debe ser «trial» o «normal».", mensaje_en: "The type must be trial or normal.", campo: "tipo" };
    expect(traducirError(e, "en").mensaje).toBe("The type must be trial or normal.");
    expect(traducirError(e, "en").campo).toBe("tipo");
    expect(traducirError(e, "es").mensaje).toBe(e.mensaje);
    // un código sin texto propio (regla_4_dias) también sale en inglés si trae mensaje_en
    expect(traducirError({ codigo: "regla_4_dias", mensaje: "es", mensaje_en: "en" }, "en").mensaje).toBe("en");
    // sin mensaje_en, sigue como antes
    expect(traducirError({ codigo: "regla_4_dias", mensaje: "es" }, "en").mensaje).toBe("es");
  });

  it("enIdioma: el texto inglés si la interfaz va en inglés y lo hay; si no, el español", () => {
    expect(enIdioma("hola", "hello", "en")).toBe("hello");
    expect(enIdioma("hola", "hello", "es")).toBe("hola");
    expect(enIdioma("hola", null, "en")).toBe("hola");
    expect(enIdioma("hola", undefined, "en")).toBe("hola");
  });
});

// P13 · catálogo: cada código de error que puede dar la API (los de `new ErrorApiLocal("…"` y `fallo("…"` en app/src, sin
// componentes) tiene inglés: o `mensaje_en` en TODOS sus sitios, o un texto por código en errores-ui (con es y en).
// Los códigos de los motores (ErrorMotorApp) van por la regla 45 (trab_err.*), en pruebas/lib/errores-trabajo.test.ts.
const SRC = path.resolve(__dirname, "../../src");
function codigosSinIngles(): string[] {
  const sitios = new Map<string, boolean[]>();
  const recorrer = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "componentes" && e.name !== "i18n") recorrer(abs);
        continue;
      }
      if (!/\.tsx?$/.test(e.name) || e.name.endsWith(".test.ts")) continue;
      const s = fs.readFileSync(abs, "utf8");
      for (const m of s.matchAll(/(?:new ErrorApiLocal|\bfallo)\(\s*"([a-z0-9_]+)"/g)) {
        // La llamada entera (hasta su paréntesis de cierre) para ver si lleva mensaje_en.
        let i = m.index! + m[0].length, nivel = 1;
        while (i < s.length && nivel > 0) {
          if (s[i] === "(") nivel++;
          else if (s[i] === ")") nivel--;
          i++;
        }
        const llamada = s.slice(m.index!, i);
        sitios.set(m[1], [...(sitios.get(m[1]) ?? []), llamada.includes("mensaje_en")]);
      }
    }
  };
  recorrer(SRC);
  // datos_invalidos sin mensaje_en lo completa fallo() con uno general (regla 41).
  return [...sitios].filter(([c, conEn]) => c !== "datos_invalidos" && conEn.some((x) => !x) && !CODIGOS_TRADUCIDOS.includes(c)).map(([c]) => c).sort();
}

// Lo que falta hoy, en archivos fuera de lib/brutos (avisado al orquestador). Si se arregla uno, quítalo de aquí.
// P13: los 8 que había ya tienen texto por código en errores-ui + textos.ts (A5).
const SIN_INGLES_CONOCIDOS: string[] = [];

describe("P13 · regla 41: catálogo de códigos de error con inglés", () => {
  it("cada texto por código de errores-ui existe en español y en inglés, y son distintos", () => {
    const es = TEXTOS.es as Record<string, string>, en = TEXTOS.en as Record<string, string>;
    const claves = CODIGOS_TRADUCIDOS.map((c) => traducirError({ codigo: c, mensaje: "§" }, "en").mensaje);
    for (const [i, c] of CODIGOS_TRADUCIDOS.entries()) {
      expect(claves[i], c).not.toBe("§");
      expect(claves[i], c).not.toMatch(SIN_ACENTOS);
    }
    expect(Object.keys(es).length).toBe(Object.keys(en).length);
  });

  it("ningún código nuevo de la API se queda sin inglés (fuera de los ya conocidos)", () => {
    expect(codigosSinIngles().filter((c) => !SIN_INGLES_CONOCIDOS.includes(c))).toEqual([]);
  });

  // P13 arreglado: texto por código en errores-ui + textos.ts.
  it("todos los códigos de la API tienen inglés", () => {
    expect(codigosSinIngles()).toEqual([]);
  });
});
