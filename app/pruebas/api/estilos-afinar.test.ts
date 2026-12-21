// Fase 7 · R8 «Afinar»: vista previa con token (1 llamada a tu Claude · 0 créditos, sin llamar a Claude), confirmación que
// pide a Claude SOLO los aspectos afinables, cambia esos campos del spec, cuenta en el tope diario y vuelve a probar el
// estilo. Claude falso (nunca el de verdad) y motores falsos (la prueba nueva falla sin tocar nada). Regla 2: la ruta responde
// 202 con el trabajo `estilo_afinar`, que es el que espera a Claude.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";

vi.mock("@/lib/motores", async (original) => {
  const m = await original<typeof import("@/lib/motores")>();
  return { ...m, ejecutarMotor: async () => { throw new Error("sin motores en esta prueba"); } };
});

const sesion = await import("@/app/api/sesion/route");
const vista = await import("@/app/api/estilos/[id]/afinar/vista-previa/route");
const afinar = await import("@/app/api/estilos/[id]/afinar/route");
const { fijarEjecutorIA } = await import("@/lib/ia");
const { olvidarTokens } = await import("@/lib/confirmacion");
const { aplicarCambios, rutaPermitida } = await import("@/lib/afinar-estilo");
const { colaDeLaApp } = await import("@/lib/trabajos");
const { nuevoId } = await import("@/lib/ulid");

const SPEC = {
  brand: { accent: "#1F7AF5", good: "#16A34A", bad: "#E5322D", ink: "#111111" },
  captions: { max_words: 3 },
  scenes: [],
  cta: { keyword: "PALABRA", label: "Comenta:" },
  look: { caption: { size: 80, y: 1500 } },
  audio: { sfx_gain: 0.7 },
  modo: "identico",
};
const PARECIDO = {
  nota: 60,
  por_aspecto: { ritmo: 90, subtitulos: 35, color: 80, sonidos: null, zooms: 75 },
  afinable: ["subtitulos"],
  cuenta_color: true,
  medidas: { referencia: { duracion_s: 12, subtitulos: { y: 0.25, alto: 0.05 }, color: { brillo: 0.5 } }, render: { duracion_s: 10, subtitulos: { y: 0.78, alto: 0.04 } } },
  desde: "fotogramas",
  calculado_en: "2026-12-20T10:00:00Z",
};
const T = "2026-12-01T00:00:00Z";
let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let prompts: string[];
let respuesta: string;
let conSesionClaude: boolean;

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  prompts = [];
  conSesionClaude = true;
  respuesta = JSON.stringify({ cambios: { "look.caption.y": 480, "brand.accent": "#000000", "audio.whoosh": true, "look.caption.size": 9999 }, por_que: "más arriba" });
  const claude: Ejecutor = async (_programa, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: conSesionClaude }) };
    prompts.push(args[args.indexOf("-p") + 1]);
    return { codigo: 0, stdout: respuesta, stderr: "", salida: respuesta };
  };
  fijarEjecutorIA(claude);
});
afterEach(async () => {
  fijarEjecutorIA(null);
  await colaDeLaApp(db).esperarVacia();
});

function estilo(parecido: unknown = PARECIDO): string {
  const id = nuevoId();
  const rel = `estilos/${id}`;
  const dir = path.join(datos, rel);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "muestra.mp4"), "x");
  fs.writeFileSync(path.join(dir, "transcripcion.json"), JSON.stringify({ palabras: [] }));
  fs.writeFileSync(path.join(dir, "spec.json"), JSON.stringify(SPEC));
  fs.writeFileSync(path.join(dir, "analisis.json"), JSON.stringify({ version: 1, url: "https://www.instagram.com/reel/ABC/", ...(parecido ? { parecido } : {}) }));
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 'reelkit', 'validado', ?, ?)").run(id, ids.marca_id, ids.persona_id, `E${id.slice(-5)}`, rel, T, T);
  return id;
}

const pedirVista = (id: string, c: string | null = cookie) => vista.POST(peticion("POST", `/api/estilos/${id}/afinar/vista-previa`, c ? { cookie: c } : {}), params({ id }));
const confirmar = (id: string, cuerpo: unknown) => afinar.POST(peticion("POST", `/api/estilos/${id}/afinar`, { cookie, cuerpo }), params({ id }));
const gastos = () => db.prepare("SELECT servicio, referencia FROM credito_gasto").all() as { servicio: string; referencia: string }[];
async function trabajoDe(r: Response): Promise<{ tipo: string; estado: string; resultado: { datos?: Record<string, unknown>; error?: { codigo: string } } }> {
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  const f = db.prepare("SELECT tipo, estado, resultado_json FROM trabajo WHERE id = ?").get(trabajo_id) as { tipo: string; estado: string; resultado_json: string };
  return { tipo: f.tipo, estado: f.estado, resultado: JSON.parse(f.resultado_json) };
}
const specDe = (id: string) => JSON.parse(fs.readFileSync(path.join(datos, "estilos", id, "spec.json"), "utf8"));

describe("POST /api/estilos/:id/afinar/vista-previa", () => {
  it("dice 1 llamada a tu Claude · 0 créditos y los aspectos, da un token y no llama a Claude", async () => {
    const r = await pedirVista(estilo());
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j).toMatchObject({ aspectos: ["subtitulos"], llamadas_claude: 1, coste_creditos: 0, requiere_confirmacion_extra: false });
    expect(j.que_pasara).toContain("1 llamada a tu Claude · 0 créditos");
    expect(j.que_pasara).toContain("subtítulos");
    expect(j.que_pasara_en).toContain("1 call to your Claude · 0 credits");
    expect(j.token_confirmacion).toMatch(/^conf_/);
    expect(prompts).toEqual([]);
    expect(gastos()).toEqual([]);
  });

  it("tope de Claude lleno: 429 tope_claude", async () => {
    db.prepare("UPDATE marca SET claude_tope_dia = 0").run();
    const r = await pedirVista(estilo());
    expect(r.status).toBe(429);
    expect((await r.json()).error.codigo).toBe("tope_claude");
  });

  it("sin nota o sin nada afinable: 409 nada_que_afinar; 404 si no existe; 401 sin sesión", async () => {
    expect((await (await pedirVista(estilo(null))).json()).error.codigo).toBe("nada_que_afinar");
    expect((await pedirVista(estilo({ ...PARECIDO, afinable: [] }))).status).toBe(409);
    expect((await pedirVista(nuevoId())).status).toBe(404);
    expect((await pedirVista(estilo(), null)).status).toBe(401);
  });
});

describe("POST /api/estilos/:id/afinar", () => {
  it("sin token: 400 sin_confirmacion; con un token que no es suyo: token_invalido; sin llamar a Claude", async () => {
    const id = estilo();
    expect((await (await confirmar(id, {})).json()).error.codigo).toBe("sin_confirmacion");
    const otro = estilo();
    const { token_confirmacion } = await (await pedirVista(otro)).json();
    const r = await confirmar(id, { confirmar: true, token_confirmacion });
    expect((await r.json()).error.codigo).toBe("token_invalido");
    expect(prompts).toEqual([]);
  });

  it("con el token: 202 con un trabajo; 1 llamada con las medidas y solo las rutas de subtítulos; cambia solo lo permitido; cuenta en el tope y vuelve a probar", async () => {
    const id = estilo();
    const { token_confirmacion } = await (await pedirVista(id)).json();
    const r = await confirmar(id, { confirmar: true, token_confirmacion });
    // Se apunta al confirmar (antes de esperar a Claude): otra vista previa ya cuenta con ella.
    expect(gastos()).toEqual([{ servicio: "claude_afinar", referencia: `afinar ${id}` }]);
    const t = await trabajoDe(r);
    expect(t.tipo).toBe("estilo_afinar");
    expect(t.estado, JSON.stringify(t.resultado)).toBe("hecho");
    const d = t.resultado.datos!;
    expect(d.cambiados).toEqual(["look.caption.y"]);
    expect((d.descartados as string[]).sort()).toEqual(["audio.whoosh", "brand.accent", "look.caption.size"]);
    // El spec cambia solo ahí; lo demás sigue igual.
    expect(specDe(id)).toEqual({ ...SPEC, look: { caption: { size: 80, y: 480 } } });
    // Una sola llamada, con lo medido y solo las rutas del aspecto afinable.
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('"y":0.25');
    expect(prompts[0]).toContain('"y":0.78');
    expect(prompts[0]).toContain("look.caption, look.font, captions.max_words");
    expect(prompts[0]).not.toContain("brillo"); // el color no se afina: sus medidas no van
    expect(gastos()).toHaveLength(1);
    // La prueba nueva: un reelkit de validación de este estilo; la nota vieja se olvida.
    const p = db.prepare("SELECT tipo, entrada_json FROM trabajo WHERE id = ?").get(d.prueba_trabajo_id) as { tipo: string; entrada_json: string };
    expect(p.tipo).toBe("reelkit");
    expect(JSON.parse(p.entrada_json).dominio).toEqual({ validar_estilo_id: id });
    expect(JSON.parse(fs.readFileSync(path.join(datos, "estilos", id, "analisis.json"), "utf8")).parecido).toBeUndefined();
    // El token es de un solo uso.
    expect((await (await confirmar(id, { confirmar: true, token_confirmacion })).json()).error.codigo).toBe("token_invalido");
  });

  it("con un Afinar de ese estilo en marcha: 409 afinando", async () => {
    const id = estilo();
    db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, 'estilo_afinar', 0, 'en_curso', ?, ?, ?)").run(
      nuevoId(), ids.marca_id, ids.persona_id, JSON.stringify({ estilo_id: id }), T, T,
    );
    const { token_confirmacion } = await (await pedirVista(id)).json();
    expect((await (await confirmar(id, { confirmar: true, token_confirmacion })).json()).error.codigo).toBe("afinando");
    expect(gastos()).toEqual([]);
  });

  it("Claude sin sesión: el trabajo falla con claude_no_conectado y la llamada no cuenta; el spec no cambia", async () => {
    conSesionClaude = false;
    const id = estilo();
    const { token_confirmacion } = await (await pedirVista(id)).json();
    const t = await trabajoDe(await confirmar(id, { confirmar: true, token_confirmacion }));
    expect(t.estado).toBe("fallido");
    expect(JSON.stringify(t.resultado)).toContain("claude_no_conectado");
    expect(gastos()).toEqual([]);
    expect(specDe(id)).toEqual(SPEC);
  });

  it("si Claude no devuelve ningún cambio que valga: el trabajo falla y el spec no cambia (la llamada sí cuenta)", async () => {
    respuesta = JSON.stringify({ cambios: { "brand.accent": "#000000" } });
    const id = estilo();
    const { token_confirmacion } = await (await pedirVista(id)).json();
    const t = await trabajoDe(await confirmar(id, { confirmar: true, token_confirmacion }));
    expect(t.estado).toBe("fallido");
    expect(JSON.stringify(t.resultado)).toContain("respuesta_invalida");
    expect(specDe(id)).toEqual(SPEC);
    expect(gastos()).toHaveLength(1);
  });

  it("si el estilo se borra antes de que el trabajo empiece, la llamada no cuenta", async () => {
    const id = estilo();
    const { pedidoAfinar } = await import("@/lib/afinar-estilo");
    const { token_confirmacion } = await (await pedirVista(id)).json();
    const entrada = pedidoAfinar(db, ids, id, token_confirmacion);
    expect(gastos()).toHaveLength(1);
    db.prepare("UPDATE estilo SET eliminado_en = ? WHERE id = ?").run(T, id);
    const { ejecutarAfinar } = await import("@/lib/afinar-estilo");
    await expect(ejecutarAfinar(db, ids, entrada)).rejects.toMatchObject({ codigo: "no_encontrado" });
    expect(gastos()).toEqual([]);
    expect(prompts).toEqual([]);
  });

  it("el tope se mira también al confirmar", async () => {
    const id = estilo();
    const { token_confirmacion } = await (await pedirVista(id)).json();
    db.prepare("UPDATE marca SET claude_tope_dia = 0").run();
    expect((await (await confirmar(id, { confirmar: true, token_confirmacion })).json()).error.codigo).toBe("tope_claude");
    expect(prompts).toEqual([]);
  });
});

describe("aplicarCambios y rutaPermitida", () => {
  it("solo rutas del aspecto, sin claves raras", () => {
    expect(rutaPermitida("look.caption.y", ["subtitulos"])).toBe(true);
    expect(rutaPermitida("look.caption", ["subtitulos"])).toBe(true);
    expect(rutaPermitida("look.captionx", ["subtitulos"])).toBe(false);
    expect(rutaPermitida("look.video.contrast", ["subtitulos"])).toBe(false);
    expect(rutaPermitida("look.__proto__.x", ["subtitulos", "color"])).toBe(false);
    expect(rutaPermitida("look.caption.__proto__.x", ["subtitulos"])).toBe(false);
    expect(rutaPermitida("look.caption.constructor", ["subtitulos"])).toBe(false);
    expect(rutaPermitida("transitions.kinds", ["ritmo"])).toBe(true);
  });

  it("de ritmo, lo que el render lee: cortes_al_ritmo, plano_medio_s, zoom_cada_s y tipos_corte (no el objeto entero)", () => {
    for (const r of ["ritmo.cortes_al_ritmo", "ritmo.plano_medio_s", "ritmo.zoom_cada_s", "ritmo.tipos_corte", "ritmo.tipos_corte.duro"]) expect(rutaPermitida(r, ["ritmo"]), r).toBe(true);
    expect(rutaPermitida("ritmo", ["ritmo"])).toBe(false);
    for (const r of ["ritmo.plano_medio_s", "ritmo.zoom_cada_s", "ritmo.tipos_corte"]) expect(rutaPermitida(r, ["zooms", "subtitulos"]), r).toBe(false);
  });

  it("los errores que ya tenía el spec no impiden cambiar; los nuevos sí", () => {
    const roto = { ...SPEC, inventada: 1 };
    const r = aplicarCambios(roto, { "look.video.contrast": 1.2, "look.video.saturation": 9 }, ["color"]);
    expect(r.cambiados).toEqual(["look.video.contrast"]);
    expect(r.descartados).toEqual(["look.video.saturation"]);
    expect((r.spec.look as { video: unknown }).video).toEqual({ contrast: 1.2 });
    expect(roto.look).toEqual(SPEC.look); // el original no se toca
  });
});
