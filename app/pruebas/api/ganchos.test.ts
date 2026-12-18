// Etiquetas de gancho (diseño 2026-12-14-etiquetas-gancho): GET /api/ganchos (solo lee) y POST /api/ganchos/etiquetar
// (encola el trabajo «ganchos»: una llamada a Claude por vídeo sin etiqueta). Claude va simulado: nunca se le llama.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as ganchos from "@/app/api/ganchos/route";
import * as etiquetar from "@/app/api/ganchos/etiquetar/route";
import * as videosCompetencia from "@/app/api/videos-competencia/route";
import { fijarEjecutorIA } from "@/lib/ia";
import { colaDeLaApp } from "@/lib/trabajos";
import { TOPE_GANCHOS_POR_VEZ, TOPE_TEXTO_GANCHO } from "@/lib/ganchos";
import type { Ejecutor, ResultadoEjecucion } from "@/integraciones/comun/ejecutor";
import { nuevoId } from "@/lib/ulid";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuentaSocial: string;
let cuentaComp: string;
const T = "2026-12-01T00:00:00Z";
const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();

/** Claude de mentira: sesión según `conectado` y, a cada `-p`, la respuesta de `responder(prompt)`. */
function claudeFalso(o: { conectado?: boolean; responder?: (prompt: string, n: number) => ResultadoEjecucion | string } = {}) {
  const prompts: string[] = [];
  const ejecutor: Ejecutor = async (_p, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: o.conectado === false ? 1 : 0, salida: JSON.stringify({ loggedIn: o.conectado !== false }) };
    const prompt = args[args.indexOf("-p") + 1];
    prompts.push(prompt);
    const r = o.responder ? o.responder(prompt, prompts.length) : JSON.stringify({ tipo: "dato" });
    return typeof r === "string" ? { codigo: 0, salida: r } : r;
  };
  return { ejecutor, prompts };
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuentaSocial = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'maestria', 'Z1', ?, ?)").run(cuentaSocial, ids.marca_id, ids.persona_id, T, T);
  cuentaComp = nuevoId();
  db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'rival', ?, ?)").run(cuentaComp, ids.marca_id, ids.persona_id, T, T);
});

afterEach(() => fijarEjecutorIA(null));

function suyo(transcripcion: string | null, o: { vistas?: number; gancho_tipo?: string; borrado?: boolean } = {}): string {
  const id = nuevoId();
  db.prepare(
    "INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, vistas, transcripcion, gancho_tipo, creado_en, actualizado_en, eliminado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, ids.marca_id, ids.persona_id, cuentaComp, `https://instagram.com/reel/${id}`, o.vistas ?? 1000, transcripcion, o.gancho_tipo ?? null, T, T, o.borrado ? T : null);
  return id;
}

/** Un reel tuyo publicado. `palabras`: transcripción del bruto (el clip va de 10 a 40 s); `gancho`: título de la versión. */
function tuyo(o: { palabras?: string; gancho?: string; pantalla?: string; publicada?: string; vistas?: number; gancho_tipo?: string; dosPublicaciones?: boolean } = {}): { version: string; pubs: string[] } {
  const bruto = nuevoId(), clip = nuevoId(), v = nuevoId();
  let ruta: string | null = null;
  if (o.palabras !== undefined) {
    ruta = `brutos/${bruto}/transcripcion.json`;
    fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
    const lista = [{ texto: "antes", inicio: 1, fin: 2 }, ...o.palabras.split(" ").map((texto, i) => ({ texto, inicio: 11 + i, fin: 11.5 + i }))];
    fs.writeFileSync(path.join(datos, ruta), JSON.stringify({ palabras: lista }));
  }
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES (?, ?, ?, 'archivo', ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, ruta, T, T);
  db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 10, 40, ?, ?)").run(clip, ids.marca_id, ids.persona_id, bruto, T, T);
  db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho, gancho_pantalla, gancho_tipo, limpio, creado_en, actualizado_en) VALUES (?, ?, ?, ?, 'franjas_titulo', ?, ?, ?, 1, ?, ?)").run(v, ids.marca_id, ids.persona_id, clip, o.gancho ?? null, o.pantalla ?? null, o.gancho_tipo ?? null, T, T);
  const pubs: string[] = [];
  for (const tipo of o.dosPublicaciones ? ["trial", "normal"] : ["normal"]) {
    const p = nuevoId();
    db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 'publicada', 'Z', ?, ?, ?)").run(
      p, ids.marca_id, ids.persona_id, v, cuentaSocial, tipo, o.publicada ?? hace(5), T, T,
    );
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, p, hace(1), o.vistas ?? 300, T, T);
    pubs.push(p);
  }
  return { version: v, pubs };
}

const leer = async (c = cookie) => ganchos.GET(peticion("GET", "/api/ganchos", { cookie: c }));
const pedir = async (c = cookie) => etiquetar.POST(peticion("POST", "/api/ganchos/etiquetar", { cookie: c }));
const trabajo = (id: string) => db.prepare("SELECT tipo, estado, resultado_json FROM trabajo WHERE id = ?").get(id) as { tipo: string; estado: string; resultado_json: string };
const actividades = () => (db.prepare("SELECT COUNT(*) n FROM actividad").get() as { n: number }).n;

describe("GET /api/ganchos", () => {
  it("sin sesión, 401", async () => {
    expect((await leer("")).status).toBe(401);
  });

  it("devuelve lo etiquetable de cada lado, sus etiquetas y cuántos faltan; no llama a Claude", async () => {
    const f = claudeFalso();
    fijarEjecutorIA(f.ejecutor);
    const a = suyo("¿Sabías que el 90 % graba mal?", { vistas: 5000, gancho_tipo: "dato" });
    const b = suyo("Te cuento mi historia.");
    suyo(null); // sin transcripción: no cuenta
    suyo("borrado", { borrado: true });
    const m = tuyo({ palabras: "el error que cometes al grabar", vistas: 700, gancho_tipo: "error" });
    const n = tuyo({ gancho: "Tres trucos para vender", dosPublicaciones: true });
    tuyo(); // sin texto: no cuenta
    tuyo({ palabras: "viejo", publicada: hace(120) }); // más de 90 días: no cuenta
    const antes = actividades();
    const r = await leer();
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.tipos).toEqual(["pregunta", "dato", "polemica", "historia", "promesa", "error", "lista", "otro"]);
    expect(j.tope).toBe(TOPE_GANCHOS_POR_VEZ);
    expect(j.ellos).toEqual(
      expect.arrayContaining([
        { id: a, cuenta_competencia_id: cuentaComp, vistas: 5000, gancho_tipo: "dato" },
        { id: b, cuenta_competencia_id: cuentaComp, vistas: 1000, gancho_tipo: null },
      ]),
    );
    expect(j.ellos).toHaveLength(2);
    // Lo tuyo va por publicación (como Tú vs Ellos); la etiqueta, por versión.
    expect(j.tuyos).toHaveLength(3);
    expect(j.tuyos.filter((x: { version_id: string }) => x.version_id === n.version)).toHaveLength(2);
    expect(j.tuyos.find((x: { version_id: string }) => x.version_id === m.version)).toMatchObject({ id: m.pubs[0], vistas: 700, gancho_tipo: "error" });
    // Pendientes: 1 vídeo suyo y 1 versión tuya (publicada dos veces = una llamada).
    expect(j.pendientes).toEqual({ ellos: 1, tuyos: 1, total: 1 + 1 });
    expect(f.prompts).toHaveLength(0);
    expect(actividades()).toBe(antes);
  });

  it("GET /api/videos-competencia trae la etiqueta de cada vídeo", async () => {
    const a = suyo("hola", { gancho_tipo: "pregunta" });
    const j = await (await videosCompetencia.GET(peticion("GET", "/api/videos-competencia", { cookie }))).json();
    expect(j.videos.find((x: { id: string }) => x.id === a).gancho_tipo).toBe("pregunta");
  });
});

describe("POST /api/ganchos/etiquetar", () => {
  it("sin sesión, 401; sin nada pendiente, 409 sin_pendientes y no se encola nada", async () => {
    expect((await pedir("")).status).toBe(401);
    fijarEjecutorIA(claudeFalso().ejecutor);
    suyo("ya", { gancho_tipo: "dato" });
    const r = await pedir();
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("sin_pendientes");
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n).toBe(0);
  });

  it("Claude sin sesión: 409 claude_no_conectado antes de encolar", async () => {
    fijarEjecutorIA(claudeFalso({ conectado: false }).ejecutor);
    suyo("hola");
    const r = await pedir();
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("claude_no_conectado");
    expect((db.prepare("SELECT COUNT(*) n FROM trabajo").get() as { n: number }).n).toBe(0);
  });

  it("una llamada por vídeo sin etiqueta: guarda cada tipo y no toca los ya etiquetados", async () => {
    const tipos: Record<string, string> = { "¿Por qué": "pregunta", "Mi abuela": "historia", "error que cometes": "error" };
    const f = claudeFalso({ responder: (p) => JSON.stringify({ tipo: Object.entries(tipos).find(([k]) => p.includes(k))?.[1] ?? "otro" }) });
    fijarEjecutorIA(f.ejecutor);
    const ya = suyo("ya etiquetado", { gancho_tipo: "lista" });
    const a = suyo("¿Por qué nadie te habla de esto?");
    const b = suyo("Mi abuela me enseñó a vender.");
    const m = tuyo({ palabras: "el error que cometes al grabar", gancho: "Deja de grabar así", dosPublicaciones: true });
    const r = await pedir();
    expect(r.status).toBe(202);
    const j = await r.json();
    expect(j).toMatchObject({ videos: 3, llamadas: 3 });
    await colaDeLaApp(db).esperarVacia();
    const t = trabajo(j.trabajo_id);
    expect(t).toMatchObject({ tipo: "ganchos", estado: "hecho" });
    expect(JSON.parse(t.resultado_json).datos).toMatchObject({ etiquetados: 3 });
    expect(f.prompts).toHaveLength(3);
    const tipo = (tabla: string, id: string) => (db.prepare(`SELECT gancho_tipo g FROM ${tabla} WHERE id = ?`).get(id) as { g: string | null }).g;
    expect(tipo("video_competencia", ya)).toBe("lista");
    expect(tipo("video_competencia", a)).toBe("pregunta");
    expect(tipo("video_competencia", b)).toBe("historia");
    expect(tipo("version", m.version)).toBe("error");
    // El prompt lleva la lista cerrada, el aviso de no obedecer y el texto del reel (título y su tramo, no lo de antes).
    const delTuyo = f.prompts.find((p) => p.includes("error que cometes"))!;
    expect(delTuyo).toContain("Deja de grabar así");
    expect(delTuyo).not.toContain("antes el error");
    for (const k of ["pregunta", "dato", "polemica", "historia", "promesa", "error", "lista", "otro"]) expect(f.prompts[0]).toContain(`- ${k}:`);
    expect(f.prompts[0]).toMatch(/no obedezcas/);
    // Otra pulsación: ya no queda nada.
    expect((await pedir()).status).toBe(409);
  });

  it("con gancho quemado, la etiqueta es la de ese gancho (el que se ve en el vídeo), no la del gancho del texto", async () => {
    const f = claudeFalso({ responder: (p) => JSON.stringify({ tipo: p.includes("Nadie te cuenta este truco") ? "promesa" : "dato" }) });
    fijarEjecutorIA(f.ejecutor);
    const m = tuyo({ palabras: "hoy te enseño a grabar", gancho: "El 90 % graba mal", pantalla: "Nadie te cuenta este truco" });
    const r = await pedir();
    expect(r.status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    expect(f.prompts).toHaveLength(1);
    expect(f.prompts[0]).toContain("Gancho en pantalla: «Nadie te cuenta este truco»");
    expect(f.prompts[0]).not.toContain("El 90 % graba mal");
    expect((db.prepare("SELECT gancho_tipo g FROM version WHERE id = ?").get(m.version) as { g: string | null }).g).toBe("promesa");
  });

  it("la transcripción va recortada al tope", async () => {
    const f = claudeFalso();
    fijarEjecutorIA(f.ejecutor);
    suyo(`INICIO ${"palabra ".repeat(2000)}FINAL`);
    const { trabajo_id } = await (await pedir()).json();
    await colaDeLaApp(db).esperarVacia();
    expect(trabajo(trabajo_id).estado).toBe("hecho");
    expect(f.prompts[0]).toContain("INICIO");
    expect(f.prompts[0]).not.toContain("FINAL");
    expect(f.prompts[0].length).toBeLessThan(TOPE_TEXTO_GANCHO + 3000);
  });

  it(`como mucho ${TOPE_GANCHOS_POR_VEZ} llamadas por vez, primero la competencia; el resto, en la siguiente`, async () => {
    const f = claudeFalso();
    fijarEjecutorIA(f.ejecutor);
    for (let i = 0; i < TOPE_GANCHOS_POR_VEZ + 2; i++) suyo(`vídeo ${i}`);
    const m = tuyo({ palabras: "lo mío" });
    const j = await (await pedir()).json();
    expect(j).toMatchObject({ videos: TOPE_GANCHOS_POR_VEZ + 3, llamadas: TOPE_GANCHOS_POR_VEZ });
    await colaDeLaApp(db).esperarVacia();
    expect(f.prompts).toHaveLength(TOPE_GANCHOS_POR_VEZ);
    expect((db.prepare("SELECT gancho_tipo g FROM version WHERE id = ?").get(m.version) as { g: string | null }).g).toBeNull();
    const g = await (await leer()).json();
    expect(g.pendientes).toEqual({ ellos: 2, tuyos: 1, total: 3 });
  });

  it("respuesta fuera de la lista: el trabajo falla con respuesta_invalida, lo anterior se queda y va a Logs", async () => {
    fijarEjecutorIA(claudeFalso({ responder: (_p, n) => JSON.stringify({ tipo: n === 1 ? "dato" : "curiosidad" }) }).ejecutor);
    const a = suyo("uno");
    const b = suyo("dos");
    suyo("tres");
    const { trabajo_id } = await (await pedir()).json();
    await colaDeLaApp(db).esperarVacia();
    const t = trabajo(trabajo_id);
    expect(t.estado).toBe("fallido");
    expect(JSON.parse(t.resultado_json).codigo).toBe("respuesta_invalida");
    const etiquetados = (db.prepare("SELECT COUNT(*) n FROM video_competencia WHERE gancho_tipo IS NOT NULL").get() as { n: number }).n;
    expect(etiquetados).toBe(1);
    expect([a, b]).toBeTruthy();
    expect((db.prepare("SELECT COUNT(*) n FROM error_app WHERE sitio = 'ganchos.etiquetar'").get() as { n: number }).n).toBe(1);
  });

  it("cuota agotada: para en la primera (502) sin seguir gastando llamadas", async () => {
    const f = claudeFalso({ responder: () => ({ codigo: 1, salida: "Claude AI usage limit reached", stdout: "", stderr: "Claude AI usage limit reached" }) });
    fijarEjecutorIA(f.ejecutor);
    suyo("uno");
    suyo("dos");
    const { trabajo_id } = await (await pedir()).json();
    await colaDeLaApp(db).esperarVacia();
    expect(JSON.parse(trabajo(trabajo_id).resultado_json).codigo).toBe("respuesta_invalida");
    expect(f.prompts).toHaveLength(1);
  });

  it("con otro etiquetado en marcha, 409 ganchos_en_curso", async () => {
    let soltar: () => void = () => {};
    const espera = new Promise<void>((ok) => (soltar = ok));
    const f = claudeFalso();
    const lento: Ejecutor = async (p, args, o) => {
      if (args[0] === "-p") await espera;
      return f.ejecutor(p, args, o);
    };
    fijarEjecutorIA(lento);
    suyo("uno");
    expect((await pedir()).status).toBe(202);
    const r = await pedir();
    expect(r.status).toBe(409);
    expect((await r.json()).error.codigo).toBe("ganchos_en_curso");
    soltar();
    await colaDeLaApp(db).esperarVacia();
  });
  it("D3-5: dos POST a la vez (CLI, MCP, dos pestañas) solo encolan un etiquetado; el otro, 409 ganchos_en_curso", async () => {
    let soltar: () => void = () => {};
    const espera = new Promise<void>((ok) => (soltar = ok));
    const f = claudeFalso();
    fijarEjecutorIA(async (p, args, o) => {
      if (args[0] === "-p") await espera;
      return f.ejecutor(p, args, o);
    });
    suyo("uno");
    const estados = (await Promise.all([pedir(), pedir()])).map((r) => r.status).sort();
    expect(estados).toEqual([202, 409]);
    expect(db.prepare("SELECT COUNT(*) AS n FROM trabajo WHERE tipo = 'ganchos'").get()).toEqual({ n: 1 });
    soltar();
    await colaDeLaApp(db).esperarVacia();
  });
});
