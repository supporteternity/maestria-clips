// Pasar a contenido desde un reel de la competencia (diseño 2026-12-18 §7.1–7.3 y §7.5, plan T6):
// POST /api/videos-competencia/:id/contenido/vista-previa y …/contenido con accion "texto" | "gancho" | "guion".
// ScrapeCreators y Claude en simulación (MCLIPS_SIMULAR=1) o con un ejecutor falso: nunca red ni `claude -p`.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as previa from "@/app/api/videos-competencia/[id]/contenido/vista-previa/route";
import * as contenido from "@/app/api/videos-competencia/[id]/contenido/route";
import * as estructuras from "@/app/api/estructuras/route";
import { olvidarTokens } from "@/lib/confirmacion";
import { fijarEjecutorIA } from "@/lib/ia";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { motivoGanchoInvalido } from "@/lib/competencia-contenido";
import { nuevoId } from "@/lib/ulid";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuentaIg: string;
let cuentaTt: string;
const T = "2026-12-01T00:00:00Z";
const TRANSCRIPCION = "Pasé de 0 a 1000 clientes en 30 días. Te cuento cómo. Comenta GUIA y te lo mando.";

beforeEach(async () => {
  ({ db } = prepararApp());
  olvidarTokens();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuentaIg = nuevoId();
  cuentaTt = nuevoId();
  const cuenta = db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)");
  cuenta.run(cuentaIg, ids.marca_id, ids.persona_id, "instagram", "rival", T, T);
  cuenta.run(cuentaTt, ids.marca_id, ids.persona_id, "tiktok", "rival.tt", T, T);
});
afterEach(() => fijarEjecutorIA(null));

function reel(o: { transcripcion?: string | null; duracion_s?: number | null; texto?: string | null; tiktok?: boolean; marca_id?: string; gancho_tipo?: string } = {}): string {
  const id = nuevoId();
  const url = o.tiktok ? `https://www.tiktok.com/@rival.tt/video/${id}` : `https://www.instagram.com/reel/${id}/`;
  db.prepare(
    "INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, vistas, duracion_s, transcripcion, texto, gancho_tipo, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, 1000, ?, ?, ?, ?, ?, ?)",
  ).run(id, o.marca_id ?? ids.marca_id, ids.persona_id, o.tiktok ? cuentaTt : cuentaIg, url, o.duracion_s ?? 30, o.transcripcion ?? null, o.texto ?? null, o.gancho_tipo ?? null, T, T);
  return id;
}

const pedirPrevia = async (id: string, accion: string) => {
  const r = await previa.POST(peticion("POST", `/api/videos-competencia/${id}/contenido/vista-previa`, { cookie, cuerpo: { accion } }), params({ id }));
  return { status: r.status, cuerpo: await r.json() };
};
const pedir = async (id: string, cuerpo: Record<string, unknown>) => {
  const r = await contenido.POST(peticion("POST", `/api/videos-competencia/${id}/contenido`, { cookie, cuerpo }), params({ id }));
  return { status: r.status, cuerpo: await r.json() };
};
const fila = (id: string) => db.prepare("SELECT transcripcion, creditos_gastados, gancho_tipo FROM video_competencia WHERE id = ?").get(id) as { transcripcion: string | null; creditos_gastados: number; gancho_tipo: string | null };
const gastos = (servicio: string) => (db.prepare("SELECT COUNT(*) n FROM credito_gasto WHERE marca_id = ? AND servicio = ?").get(ids.marca_id, servicio) as { n: number }).n;
const brutos = () => (db.prepare("SELECT COUNT(*) n FROM bruto").get() as { n: number }).n;
const topeClaude = (n: number) => db.prepare("UPDATE marca SET claude_tope_dia = ? WHERE id = ?").run(n, ids.marca_id);

/** Claude falso que guarda los prompts; `responder` decide la respuesta y `esperar` la retiene. */
function claudeFalso(responder: (prompt: string) => unknown, esperar?: Promise<void>) {
  const prompts: string[] = [];
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    const prompt = args[args.indexOf("-p") + 1];
    prompts.push(prompt);
    if (esperar) await esperar;
    return { codigo: 0, salida: JSON.stringify(responder(prompt)) };
  };
  return { ejecutor, prompts };
}

describe("accion: texto (Transcribir de Vídeos, sin Claude)", () => {
  it("dos confirmaciones a la vez del mismo vídeo pagan una sola transcripción (auditoría 20-dic)", async () => {
    const id = reel();
    const a = await pedirPrevia(id, "texto");
    const b = await pedirPrevia(id, "texto");
    const [ra, rb] = await Promise.all([
      pedir(id, { accion: "texto", confirmar: true, token_confirmacion: a.cuerpo.token_confirmacion }),
      pedir(id, { accion: "texto", confirmar: true, token_confirmacion: b.cuerpo.token_confirmacion }),
    ]);
    expect([ra.status, rb.status], JSON.stringify([ra.cuerpo, rb.cuerpo])).toEqual([200, 200]);
    expect(fila(id).creditos_gastados).toBe(1);
    expect(gastos("scrapecreators")).toBe(1);
  });

  it("sin transcripción: vista previa con coste 1 y 0 llamadas; sin token 409; con token guarda la transcripción", async () => {
    const id = reel();
    const v = await pedirPrevia(id, "texto");
    expect(v.status).toBe(200);
    expect(v.cuerpo).toMatchObject({ coste_creditos: 1, llamadas_claude: 0, token_confirmacion: expect.any(String), requiere_confirmacion_extra: false });
    expect(v.cuerpo.que_pasara_en).toEqual(expect.any(String));

    expect((await pedir(id, { accion: "texto" })).cuerpo.error.codigo).toBe("sin_confirmacion");
    expect(gastos("scrapecreators")).toBe(0);

    topeClaude(0); // «texto» no mira el tope de Claude
    const r = await pedir(id, { accion: "texto", confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion });
    expect(r.status, JSON.stringify(r.cuerpo)).toBe(200);
    expect(r.cuerpo).toEqual({ de: "transcripcion" });
    expect(fila(id)).toMatchObject({ transcripcion: "Texto transcrito de ejemplo.", creditos_gastados: 1 });
    expect(gastos("scrapecreators")).toBe(1);
    expect(gastos("claude_competencia")).toBe(0);
    expect(brutos()).toBe(0);
  });

  it("con transcripción: coste 0, sin token y sin gasto", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION });
    const v = await pedirPrevia(id, "texto");
    expect(v.cuerpo.coste_creditos).toBe(0);
    expect(v.cuerpo.token_confirmacion).toBeUndefined();
    expect(await pedir(id, { accion: "texto" })).toEqual({ status: 200, cuerpo: { de: "transcripcion" } });
    expect(gastos("scrapecreators")).toBe(0);
  });

  it("el token de otra acción u otro vídeo no vale", async () => {
    const id = reel();
    const otro = reel();
    const v = await pedirPrevia(id, "texto");
    expect((await pedir(otro, { accion: "texto", confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion })).cuerpo.error.codigo).toBe("token_invalido");
    const v2 = await pedirPrevia(id, "texto");
    expect((await pedir(id, { accion: "gancho", confirmar: true, token_confirmacion: v2.cuerpo.token_confirmacion })).cuerpo.error.codigo).toBe("token_invalido");
    expect(gastos("scrapecreators")).toBe(0);
  });

  it("TikTok sin transcripción usa /v2/tiktok/video y guarda el texto del VTT", async () => {
    const id = reel({ tiktok: true, duracion_s: 200 });
    const v = await pedirPrevia(id, "texto");
    expect(v.cuerpo.coste_creditos).toBe(1);
    const r = await pedir(id, { accion: "texto", confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion });
    expect(r.cuerpo).toEqual({ de: "transcripcion" });
    expect(fila(id).transcripcion).toBe("Texto transcrito de ejemplo.");
    expect((db.prepare("SELECT referencia FROM credito_gasto WHERE servicio = 'scrapecreators'").get() as { referencia: string }).referencia).toMatch(/^tiktok\/video /);
  });

  it("transcripción vacía ya pagada: se usa el pie y no se vuelve a pagar (coste 0 la segunda vez)", async () => {
    guardarClave(db, ids, "scrapecreators", "sc_clave_de_prueba_vacia_1234");
    const f = fetchFalso(() => ({ _origen: "prueba", status: 200, cuerpo: { transcripts: [] } }));
    const fetchAntes = globalThis.fetch;
    globalThis.fetch = f.fetch as typeof fetch;
    process.env.MCLIPS_SIMULAR = "0";
    try {
      const id = reel({ texto: "El pie del reel sin voz." });
      const v = await pedirPrevia(id, "texto");
      expect(v.cuerpo.coste_creditos).toBe(1);
      expect(await pedir(id, { accion: "texto", confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion })).toEqual({ status: 200, cuerpo: { de: "pie" } });
      expect((await pedirPrevia(id, "texto")).cuerpo.coste_creditos).toBe(0);
      expect(await pedir(id, { accion: "texto" })).toEqual({ status: 200, cuerpo: { de: "pie" } });
      expect(gastos("scrapecreators")).toBe(1);
      expect(f.llamadas).toHaveLength(1);
    } finally {
      process.env.MCLIPS_SIMULAR = "1";
      globalThis.fetch = fetchAntes;
    }
  });

  it("reel de Instagram de más de 120 s: coste 0, sale del pie y no escribe la transcripción", async () => {
    const id = reel({ duracion_s: 300, texto: "El pie del reel largo." });
    expect((await pedirPrevia(id, "texto")).cuerpo.coste_creditos).toBe(0);
    expect(await pedir(id, { accion: "texto" })).toEqual({ status: 200, cuerpo: { de: "pie" } });
    expect(fila(id).transcripcion).toBeNull();
    expect(gastos("scrapecreators")).toBe(0);
  });

  it("vídeo de otra marca → 404; acción desconocida → 400", async () => {
    const otraMarca = nuevoId();
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) SELECT ?, 'Otra', creado_en, actualizado_en FROM marca LIMIT 1").run(otraMarca);
    const ajeno = reel({ marca_id: otraMarca });
    expect((await pedirPrevia(ajeno, "texto")).status).toBe(404);
    expect((await pedir(ajeno, { accion: "texto" })).status).toBe(404);
    const id = reel();
    expect((await pedirPrevia(id, "borrar")).cuerpo.error.codigo).toBe("datos_invalidos");
    expect((await pedir(id, { accion: "borrar" })).status).toBe(400);
  });
});

describe("accion: gancho", () => {
  it("con transcripción no pide token: gancho de 4–9 palabras sin las cifras del original, guarda el tipo y cuenta 1 llamada", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION });
    const v = await pedirPrevia(id, "gancho");
    expect(v.cuerpo).toMatchObject({ coste_creditos: 0, llamadas_claude: 1 });
    expect(v.cuerpo.token_confirmacion).toBeUndefined();
    const r = await pedir(id, { accion: "gancho" });
    expect(r.status, JSON.stringify(r.cuerpo)).toBe(200);
    expect(motivoGanchoInvalido(r.cuerpo.gancho, TRANSCRIPCION)).toBeNull();
    expect(r.cuerpo.gancho).not.toMatch(/1000|30/);
    expect(r.cuerpo.tipo).toEqual(expect.any(String));
    expect(fila(id).gancho_tipo).toBe(r.cuerpo.tipo);
    expect(gastos("claude_competencia")).toBe(1);
    expect(gastos("scrapecreators")).toBe(0);
  });

  it("no cambia un tipo que ya estaba", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION, gancho_tipo: "historia" });
    const r = await pedir(id, { accion: "gancho" });
    expect(r.cuerpo.tipo).toBe("historia");
    expect(fila(id).gancho_tipo).toBe("historia");
  });

  it("sin transcripción: vista previa dice 1 crédito y sin token → 409 sin_confirmacion", async () => {
    const id = reel();
    expect((await pedirPrevia(id, "gancho")).cuerpo).toMatchObject({ coste_creditos: 1, llamadas_claude: 1 });
    expect((await pedir(id, { accion: "gancho" })).cuerpo.error.codigo).toBe("sin_confirmacion");
    expect(gastos("claude_competencia")).toBe(0);
  });

  it("un gancho de Claude con una cifra del original → 502 respuesta_invalida", async () => {
    fijarEjecutorIA(claudeFalso(() => ({ gancho: "Así llegué a 1000 clientes", tipo: "dato" })).ejecutor);
    const id = reel({ transcripcion: TRANSCRIPCION });
    expect((await pedir(id, { accion: "gancho" })).cuerpo.error.codigo).toBe("respuesta_invalida");
    expect(gastos("claude_competencia")).toBe(1);
  });

  it("B4: Claude sin sesión o sin red no llegó al modelo y la llamada no cuenta", async () => {
    const sinSesion: Ejecutor = async (_p, args) => (args.includes("--version") ? { codigo: 0, salida: "2.1.337" } : { codigo: 0, salida: JSON.stringify({ loggedIn: false }) });
    const sinRed: Ejecutor = async (_p, args) =>
      args.includes("--version") ? { codigo: 0, salida: "2.1.337" } : args[0] === "auth" ? { codigo: 0, salida: JSON.stringify({ loggedIn: true }) } : { codigo: 1, salida: "API Error: Connection error. getaddrinfo ENOTFOUND api.anthropic.com" };
    for (const [ejecutor, codigo] of [[sinSesion, "claude_no_conectado"], [sinRed, "sin_conexion"]] as const) {
      fijarEjecutorIA(ejecutor);
      const r = await pedir(reel({ transcripcion: TRANSCRIPCION }), { accion: "gancho" });
      expect(r.cuerpo.error.codigo).toBe(codigo);
      expect(gastos("claude_competencia")).toBe(0);
    }
  });

  it("tope diario de Claude → 429 tope_claude en la vista previa y al pedirlo", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION });
    topeClaude(0);
    const v = await pedirPrevia(id, "gancho");
    expect(v.status).toBe(429);
    expect(v.cuerpo.error).toMatchObject({ codigo: "tope_claude", mensaje_en: expect.any(String) });
    expect((await pedir(id, { accion: "gancho" })).status).toBe(429);
    expect(gastos("claude_competencia")).toBe(0);
  });
});

describe("accion: guion (trabajo competencia_guion)", () => {
  const terminar = async (trabajo_id: string) => {
    await colaDeLaApp(db).esperarVacia();
    return leerTrabajo(db, ids.marca_id, trabajo_id)!;
  };

  it("crea la estructura del reel y el guion con el tema sugerido; 2 llamadas contadas; ningún bruto", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION });
    const v = await pedirPrevia(id, "guion");
    expect(v.cuerpo).toMatchObject({ coste_creditos: 0, llamadas_claude: 2 });
    const r = await pedir(id, { accion: "guion" });
    expect(r.status, JSON.stringify(r.cuerpo)).toBe(202);
    const t = await terminar(r.cuerpo.trabajo_id);
    expect(t.tipo).toBe("competencia_guion");
    expect(t.estado, JSON.stringify(t.resultado)).toBe("hecho");
    const { guion_id, estructura_id } = t.resultado as { guion_id: string; estructura_id: string };
    expect((db.prepare("SELECT video_competencia_id FROM estructura WHERE id = ?").get(estructura_id) as { video_competencia_id: string }).video_competencia_id).toBe(id);
    const g = db.prepare("SELECT tema, estructura_id FROM guion WHERE id = ?").get(guion_id) as { tema: string; estructura_id: string };
    expect(g.estructura_id).toBe(estructura_id);
    expect(g.tema).toMatch(/simulad/);
    expect(gastos("claude_competencia")).toBe(2);
    expect(brutos()).toBe(0);
  });

  it("sin tema sugerido usa la oferta de la marca; y si tampoco hay, «Mi versión del vídeo de @usuario»", async () => {
    const claude = claudeFalso((p) =>
      p.includes("estructura narrativa") ? { nombre: "Molde", pasos: [{ tipo: "gancho", resumen: "Abre fuerte." }] } : { texto: "Mi guion. Comenta YA." },
    );
    fijarEjecutorIA(claude.ejecutor);
    db.prepare("UPDATE marca SET oferta = 'Mentoría de vídeo' WHERE id = ?").run(ids.marca_id);
    const a = await pedir(reel({ transcripcion: TRANSCRIPCION }), { accion: "guion" });
    const ta = await terminar(a.cuerpo.trabajo_id);
    expect((db.prepare("SELECT tema FROM guion WHERE id = ?").get((ta.resultado as { guion_id: string }).guion_id) as { tema: string }).tema).toBe("Mentoría de vídeo");

    db.prepare("UPDATE marca SET oferta = NULL WHERE id = ?").run(ids.marca_id);
    const b = await pedir(reel({ transcripcion: TRANSCRIPCION }), { accion: "guion" });
    const tb = await terminar(b.cuerpo.trabajo_id);
    expect((db.prepare("SELECT tema FROM guion WHERE id = ?").get((tb.resultado as { guion_id: string }).guion_id) as { tema: string }).tema).toBe("Mi versión del vídeo de @rival");
  });

  it("con gancho: el prompt lo lleva y el guion simulado empieza por él; 201 caracteres → 400", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION });
    const gancho = "Nadie te cuenta este truco";
    const r = await pedir(id, { accion: "guion", gancho });
    const t = await terminar(r.cuerpo.trabajo_id);
    const texto = (db.prepare("SELECT texto FROM guion WHERE id = ?").get((t.resultado as { guion_id: string }).guion_id) as { texto: string }).texto;
    expect(texto.startsWith(gancho)).toBe(true);

    const mal = await pedir(id, { accion: "guion", gancho: "x".repeat(201) });
    expect(mal.status).toBe(400);
    expect(mal.cuerpo.error).toMatchObject({ codigo: "datos_invalidos", campo: "gancho" });
  });

  it("reel de Instagram de más de 120 s sin transcripción: la estructura sale del pie y la transcripción sigue vacía", async () => {
    const claude = claudeFalso((p) => (p.includes("estructura narrativa") ? { nombre: "Molde", pasos: [{ tipo: "gancho", resumen: "Abre fuerte." }] } : { texto: "Mi guion." }));
    fijarEjecutorIA(claude.ejecutor);
    const id = reel({ duracion_s: 300, texto: "El pie del reel largo con su gancho." });
    expect((await pedirPrevia(id, "guion")).cuerpo.coste_creditos).toBe(0);
    const t = await terminar((await pedir(id, { accion: "guion" })).cuerpo.trabajo_id);
    expect(t.estado, JSON.stringify(t.resultado)).toBe("hecho");
    expect(t.resultado).toMatchObject({ de: "pie" });
    expect(claude.prompts[0]).toContain("El pie del reel largo con su gancho.");
    expect(fila(id).transcripcion).toBeNull();
    expect(gastos("scrapecreators")).toBe(0);
  });

  it("sin transcripción gasta 1 crédito en el trabajo con el token de la vista previa", async () => {
    const id = reel();
    const v = await pedirPrevia(id, "guion");
    expect(v.cuerpo.coste_creditos).toBe(1);
    expect((await pedir(id, { accion: "guion" })).cuerpo.error.codigo).toBe("sin_confirmacion");
    const r = await pedir(id, { accion: "guion", confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion });
    expect(r.status).toBe(202);
    expect((await terminar(r.cuerpo.trabajo_id)).estado).toBe("hecho");
    expect(fila(id)).toMatchObject({ transcripcion: "Texto transcrito de ejemplo.", creditos_gastados: 1 });
    expect(gastos("scrapecreators")).toBe(1);
  });

  it("tope diario con 1 llamada libre y el guion necesita 2 → 429", async () => {
    const id = reel({ transcripcion: TRANSCRIPCION });
    topeClaude(1);
    expect((await pedirPrevia(id, "guion")).status).toBe(429);
    expect((await pedir(id, { accion: "guion" })).cuerpo.error.codigo).toBe("tope_claude");
  });

  it("tope: las llamadas de los guiones y clones aún en cola cuentan (no se pasa del tope encolando seguido)", async () => {
    topeClaude(4);
    const meter = db.prepare("INSERT INTO trabajo (id, marca_id, persona_id, tipo, pesado, estado, entrada_json, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 0, 'en_cola', ?, ?, ?)");
    meter.run(nuevoId(), ids.marca_id, ids.persona_id, "competencia_guion", JSON.stringify({ video_competencia_id: reel({ transcripcion: TRANSCRIPCION }) }), T, T);
    const b = reel({ transcripcion: TRANSCRIPCION });
    expect((await pedirPrevia(b, "guion")).status).toBe(200); // 2 en cola + 2 = 4: aún cabe
    meter.run(nuevoId(), ids.marca_id, ids.persona_id, "estilo_enlace", JSON.stringify({ estilo_id: nuevoId(), url: "u", nombre: "n", video_competencia_id: reel() }), T, T);
    expect((await pedirPrevia(b, "guion")).status).toBe(429); // + el clon en cola (2): no cabe
    expect((await pedir(b, { accion: "guion" })).cuerpo.error.codigo).toBe("tope_claude");
  });

  it("doble toque: con un guion de ese reel en marcha → 409 guion_en_curso", async () => {
    let soltar!: () => void;
    const retenido = new Promise<void>((r) => (soltar = r));
    fijarEjecutorIA(claudeFalso((p) => (p.includes("estructura narrativa") ? { nombre: "Molde", pasos: [{ tipo: "gancho", resumen: "Abre." }] } : { texto: "Guion." }), retenido).ejecutor);
    const id = reel({ transcripcion: TRANSCRIPCION });
    expect((await pedir(id, { accion: "guion" })).status).toBe(202);
    const segundo = await pedir(id, { accion: "guion" });
    expect(segundo.status).toBe(409);
    expect(segundo.cuerpo.error.codigo).toBe("guion_en_curso");
    soltar();
    await colaDeLaApp(db).esperarVacia();
  });
});

describe("crearEstructura sin texto, como siempre", () => {
  it("POST /api/estructuras con un reel sin transcripción → 409 sin_transcripcion", async () => {
    const id = reel({ texto: "Hay pie pero no transcripción." });
    const r = await estructuras.POST(peticion("POST", "/api/estructuras", { cookie, cuerpo: { video_competencia_id: id } }));
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_transcripcion");
  });
});
