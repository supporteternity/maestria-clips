// Flujo completo por la API (cobertura, hueco de A2): cuenta de la competencia → buscar (vista previa + confirmar con token)
// → vídeos de la competencia → transcripción → estructura → guion → rehacer; y en latino el guion sale con «AI».
// ScrapeCreators va en simulación (MCLIPS_SIMULAR=1, sin red ni gasto real) y Claude con un ejecutor falso (nunca `claude -p`).
// La transcripción usa un motor falso: el gancho «transcribir» de pipeline.ts con un resultado escrito a mano
// (como pruebas/lib/pipeline.test.ts), sin Whisper ni ffmpeg.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as marcaRuta from "@/app/api/marca/route";
import * as competencia from "@/app/api/competencia/route";
import * as previa from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as buscar from "@/app/api/competencia/[id]/buscar/route";
import * as videos from "@/app/api/videos-competencia/route";
import * as estructuras from "@/app/api/estructuras/route";
import * as guiones from "@/app/api/guiones/route";
import * as rehacer from "@/app/api/guiones/[id]/rehacer/route";
import { olvidarTokens } from "@/lib/confirmacion";
import { fijarEjecutorIA } from "@/lib/ia";
import { gancho } from "@/lib/pipeline";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import type Database from "better-sqlite3";

let db: Database.Database;
let datos: string;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
const T = "2026-12-01T00:00:00Z";
const TRANSCRIPCION = "Nadie te cuenta esto de la IA. Yo pasé de cero a mil clientes. Comenta GUIA y te lo mando.";

/** Claude falso: contesta según lo que pide el prompt y guarda cada prompt. Siempre devuelve «IA» (para ver la normalización). */
function claudeFalso() {
  const prompts: string[] = [];
  const ejecutor: Ejecutor = async (_programa, args) => {
    if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
    if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
    const p = args[args.indexOf("-p") + 1];
    prompts.push(p);
    let r: unknown;
    if (p.includes("extrae su estructura narrativa")) {
      r = { nombre: "Secreto de la IA", pasos: [{ tipo: "gancho", resumen: "Promete un secreto sobre la IA." }, { tipo: "prueba", resumen: "Un logro con cifra." }, { tipo: "cta", resumen: "Pide comentar una palabra." }] };
    } else if (p.startsWith("Reescribe el guion")) {
      r = { texto: "La IA no es magia. Te enseño cómo usarla. Comenta AI ahora y te mando la guía hoy mismo." };
    } else {
      r = { texto: "La IA no es magia. Te enseño cómo usarla. Comenta AI." };
    }
    return { codigo: 0, salida: JSON.stringify(r) };
  };
  return { ejecutor, prompts };
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  olvidarTokens();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
});
afterEach(() => fijarEjecutorIA(null));

/** Motor «transcribir» falso para el bruto bajado con el enlace del reel: el gancho real copia el texto al vídeo de la competencia. */
async function transcribirConMotorFalso(url: string) {
  const bruto = nuevoId();
  fs.mkdirSync(path.join(datos, "brutos", bruto), { recursive: true });
  db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, url, creado_en, actualizado_en) VALUES (?, ?, ?, 'url', ?, ?, ?)").run(bruto, ids.marca_id, ids.persona_id, url, T, T);
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), "mclips-flujo-"));
  const origen = path.join(carpeta, "transcripcion.json");
  fs.writeFileSync(origen, JSON.stringify({ idioma: "es", texto: TRANSCRIPCION, palabras: [] }));
  const r = { estado: "ok" as const, archivos: [{ ruta: "transcripcion.json", ruta_absoluta: origen, tipo: "json" }], datos: {}, avisos: [], tiempos_s: {}, carpeta };
  await gancho("transcribir")!(db, { marca_id: ids.marca_id } as never, { bruto_id: bruto }, r as never, ids);
  fs.rmSync(carpeta, { recursive: true, force: true });
}

describe("flujo competencia → guion por la API (simulado)", () => {
  it("de la cuenta de la competencia al guion rehecho; en latino, «AI» en estructura, guion y rehacer", async () => {
    await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { idioma_textos: "latino" } }));

    // 1. Cuenta de la competencia.
    const rc = await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "@Rival_Uno" } }));
    expect(rc.status).toBe(201);
    const cuenta = (await rc.json()).cuenta.id as string;

    // 2. Buscar: vista previa (no gasta) y confirmar con el token (ScrapeCreators simulado).
    const v = await (await previa.POST(peticion("POST", `/api/competencia/${cuenta}/buscar/vista-previa`, { cookie }), params({ id: cuenta }))).json();
    expect(v.token_confirmacion).toEqual(expect.any(String));
    const rb = await buscar.POST(peticion("POST", `/api/competencia/${cuenta}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id: cuenta }));
    expect(rb.status, await rb.clone().text()).toBe(202); // T5: la búsqueda va en la cola
    await colaDeLaApp(db).esperarVacia();

    // 3. Vídeos de la competencia: el primero (el que más supera la media) aún sin transcribir.
    const lista = (await (await videos.GET(peticion("GET", `/api/videos-competencia?cuenta=${cuenta}`, { cookie }))).json()).videos as { id: string; url: string; transcripcion: string | null }[];
    expect(lista.length).toBeGreaterThan(0);
    const reel = lista[0];
    expect(reel.transcripcion).toBeNull();

    // 4. Transcripción (motor falso): el texto llega al vídeo de la competencia por su enlace.
    await transcribirConMotorFalso(reel.url);
    const trasTranscribir = (await (await videos.GET(peticion("GET", `/api/videos-competencia?cuenta=${cuenta}`, { cookie }))).json()).videos as { id: string; transcripcion: string | null }[];
    expect(trasTranscribir.find((x) => x.id === reel.id)?.transcripcion).toBe(TRANSCRIPCION);

    const claude = claudeFalso();
    fijarEjecutorIA(claude.ejecutor);

    // 5. Estructura: el prompt lleva la transcripción y pide «AI»; la respuesta se guarda con «AI».
    const re = await estructuras.POST(peticion("POST", "/api/estructuras", { cookie, cuerpo: { video_competencia_id: reel.id } }));
    expect(re.status, await re.clone().text()).toBe(201);
    const estructura = (await re.json()).estructura;
    expect(claude.prompts[0]).toContain(TRANSCRIPCION);
    expect(claude.prompts[0]).toContain("escribe «AI» y nunca «IA»");
    expect(estructura.nombre).toBe("Secreto de la AI");
    expect(estructura.pasos.map((p: { tipo: string }) => p.tipo)).toEqual(["gancho", "prueba", "cta"]);
    expect(estructura.pasos[0].resumen).toBe("Promete un secreto sobre la AI.");

    // 6. Guion con esa estructura (idioma de la marca: latino).
    const rg = await guiones.POST(peticion("POST", "/api/guiones", { cookie, cuerpo: { estructura_id: estructura.id, tema: "Ventas con AI" } }));
    expect(rg.status, await rg.clone().text()).toBe(201);
    const guion = (await rg.json()).guion;
    expect(claude.prompts[1]).toContain("Secreto de la AI");
    expect(claude.prompts[1]).toContain("Promete un secreto sobre la AI.");
    expect(guion).toMatchObject({ estructura_id: estructura.id, idioma: "latino", version: 1 });
    expect(guion.texto).toBe("La AI no es magia. Te enseño cómo usarla. Comenta AI.");
    expect(guion.texto).not.toMatch(/\bIA\b/);

    // 7. Rehacer (reforzar CTA): versión 2 del mismo tema, también con «AI».
    const rr = await rehacer.POST(peticion("POST", `/api/guiones/${guion.id}/rehacer`, { cookie, cuerpo: { accion: "reforzar_cta" } }), params({ id: guion.id }));
    expect(rr.status, await rr.clone().text()).toBe(201);
    const nuevo = (await rr.json()).guion;
    expect(claude.prompts[2]).toContain(guion.texto);
    expect(nuevo).toMatchObject({ estructura_id: estructura.id, tema: "Ventas con AI", version: 2, idioma: "latino" });
    expect(nuevo.texto).toBe("La AI no es magia. Te enseño cómo usarla. Comenta AI ahora y te mando la guía hoy mismo.");

    // Lo guardado en la base es lo mismo que se devolvió.
    const filas = db.prepare("SELECT version, texto FROM guion WHERE marca_id = ? ORDER BY version").all(ids.marca_id) as { version: number; texto: string }[];
    expect(filas).toEqual([{ version: 1, texto: guion.texto }, { version: 2, texto: nuevo.texto }]);
    expect(filas.every((f) => !/\bIA\b/.test(f.texto))).toBe(true);
  });

  it("en España el mismo flujo deja «IA» tal cual", async () => {
    await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { idioma_textos: "es-ES" } }));
    const cuenta = (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "rival_dos" } }))).json()).cuenta.id as string;
    const v = await (await previa.POST(peticion("POST", `/api/competencia/${cuenta}/buscar/vista-previa`, { cookie }), params({ id: cuenta }))).json();
    expect((await buscar.POST(peticion("POST", `/api/competencia/${cuenta}/buscar`, { cookie, cuerpo: { confirmar: true, token_confirmacion: v.token_confirmacion } }), params({ id: cuenta }))).status).toBe(202);
    await colaDeLaApp(db).esperarVacia();
    const reel = (await (await videos.GET(peticion("GET", `/api/videos-competencia?cuenta=${cuenta}`, { cookie }))).json()).videos[0] as { id: string; url: string };
    await transcribirConMotorFalso(reel.url);
    const claude = claudeFalso();
    fijarEjecutorIA(claude.ejecutor);
    const estructura = (await (await estructuras.POST(peticion("POST", "/api/estructuras", { cookie, cuerpo: { video_competencia_id: reel.id } }))).json()).estructura;
    expect(estructura.nombre).toBe("Secreto de la IA");
    const guion = (await (await guiones.POST(peticion("POST", "/api/guiones", { cookie, cuerpo: { estructura_id: estructura.id, tema: "Ventas" } }))).json()).guion;
    expect(claude.prompts[1]).not.toContain("escribe «AI» y nunca «IA»");
    expect(guion.texto).toBe("La IA no es magia. Te enseño cómo usarla. Comenta AI.");
  });
});
