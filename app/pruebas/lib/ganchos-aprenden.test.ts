// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden): ganchos medidos a 24 h, validación de lo que escribe Claude y
// la llamada (opt-in, tope diario, 1 reintento y caída a plantillas). Claude va con un ejecutor falso: nunca de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { fijarEjecutorIA } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import {
  ganchosMedidos,
  vistas24h,
  validarGanchos,
  partirGancho,
  promptGanchos,
  pedirGanchos,
  llamadasClaudeHoy,
  publicacionesMedibles,
  type PublicacionMedible,
} from "@/lib/ganchos-aprenden";

const AHORA = new Date("2026-12-16T12:00:00Z");
const hace = (h: number) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();
const mas = (iso: string, h: number) => new Date(Date.parse(iso) + h * 3_600_000).toISOString();

function pub(gancho: string, vistas: number | null, horasAtras = 48, extra: Partial<PublicacionMedible> = {}): PublicacionMedible {
  const publicada_en = hace(horasAtras);
  return { gancho, tipo: null, publicada_en, lecturas: vistas === null ? [] : [{ leida_en: mas(publicada_en, 24), vistas }], ...extra };
}

describe("vistas24h", () => {
  const p = "2026-12-10T10:00:00Z";
  it("la última lectura entre 20 y 30 h", () => {
    expect(vistas24h(p, [{ leida_en: mas(p, 19), vistas: 5 }, { leida_en: mas(p, 21), vistas: 10 }, { leida_en: mas(p, 29), vistas: 30 }, { leida_en: mas(p, 31), vistas: 99 }])).toBe(30);
  });
  it("sin lectura en la ventana, null", () => {
    expect(vistas24h(p, [{ leida_en: mas(p, 2), vistas: 5 }, { leida_en: mas(p, 48), vistas: 50 }])).toBeNull();
  });
});

describe("ganchosMedidos", () => {
  it("con menos de 5 medidos no da ejemplos", () => {
    const r = ganchosMedidos([pub("a uno", 1), pub("b dos", 2), pub("c tres", 3), pub("d cuatro", 4), pub("e cinco", null)], AHORA);
    expect(r).toEqual({ medidos: 4, mejores: [], peores: [] });
  });

  it("6 mejores y 4 peores sin solaparse", () => {
    const pubs = Array.from({ length: 12 }, (_, i) => pub(`gancho ${i}`, (i + 1) * 100));
    const r = ganchosMedidos(pubs, AHORA);
    expect(r.medidos).toBe(12);
    expect(r.mejores.map((m) => m.vistas_24h)).toEqual([1200, 1100, 1000, 900, 800, 700]);
    expect(r.peores.map((m) => m.vistas_24h)).toEqual([100, 200, 300, 400]);
  });

  it("con 7 medidos, los peores solo son lo que no está en mejores", () => {
    const r = ganchosMedidos(Array.from({ length: 7 }, (_, i) => pub(`g ${i}`, i + 1)), AHORA);
    expect(r.mejores).toHaveLength(6);
    expect(r.peores.map((m) => m.vistas_24h)).toEqual([1]);
  });

  it("el mismo gancho (mayúsculas y signos aparte) cuenta una vez, con su mejor", () => {
    const pubs = [pub("¡Mira ESTO!", 50), pub("mira esto", 900), pub("b", 2), pub("c", 3), pub("d", 4), pub("e", 5)];
    const r = ganchosMedidos(pubs, AHORA);
    expect(r.medidos).toBe(5);
    expect(r.mejores[0]).toEqual({ gancho: "mira esto", vistas_24h: 900, tipo: null });
  });

  it("solo los últimos 90 días y nada del futuro", () => {
    const pubs = [pub("viejo", 999, 24 * 91), pub("a", 1), pub("b", 2), pub("c", 3), pub("d", 4), pub("e", 5)];
    expect(ganchosMedidos(pubs, AHORA).mejores.map((m) => m.gancho)).not.toContain("viejo");
  });

  it("lleva el tipo de gancho como pista", () => {
    const pubs = Array.from({ length: 5 }, (_, i) => pub(`g ${i}`, i + 1, 48, { tipo: "polemica" }));
    expect(ganchosMedidos(pubs, AHORA).mejores[0].tipo).toBe("polemica");
  });
});

describe("partirGancho (igual que motores/comun/titulo.py)", () => {
  it("equilibra y no pasa de 2 líneas de 22", () => {
    expect(partirGancho("Esto cambia cómo grabas tus vídeos")).toEqual(["Esto cambia cómo", "grabas tus vídeos"]);
    expect(partirGancho("Mira esto")).toEqual(["Mira", "esto"]);
    expect(partirGancho("Este gancho es demasiado largo para caber en dos líneas de veintidós")).toBeNull();
  });
});

describe("validarGanchos", () => {
  const cinco = ["Esto cambia cómo grabas", "Nadie te cuenta este truco", "El error que te cuesta", "Prueba esto antes de grabar", "Así dupliqué mis ventas"];
  it("5 distintos valen", () => {
    expect(validarGanchos({ ganchos: cinco }, "maestria")).toEqual({ ganchos: cinco });
  });
  it.each([
    ["no son 5", { ganchos: cinco.slice(0, 4) }],
    ["repetidos", { ganchos: [...cinco.slice(0, 4), "esto cambia cómo grabas!"] }],
    ["con emoji", { ganchos: [...cinco.slice(0, 4), "Mira esto 🔥"] }],
    ["con comillas", { ganchos: [...cinco.slice(0, 4), "El «truco» que nadie usa"] }],
    ["con hashtag", { ganchos: [...cinco.slice(0, 4), "Mira esto #reels"] }],
    ["largo", { ganchos: [...cinco.slice(0, 4), "x".repeat(121)] }],
    ["no es lista", { ganchos: "hola" }],
  ])("%s no vale", (_que, valor) => {
    expect("motivo" in validarGanchos(valor, "maestria")).toBe(true);
  });
  it("con Classic, como mucho 44 y en 2 líneas de 22", () => {
    const largo = [...cinco.slice(0, 4), "Este gancho tiene más de cuarenta y cuatro letras"];
    expect("motivo" in validarGanchos({ ganchos: largo }, "classic")).toBe(true);
    expect(validarGanchos({ ganchos: cinco }, "classic")).toEqual({ ganchos: cinco });
  });
});

describe("promptGanchos", () => {
  it("lleva transcripción, ejemplos con vistas y tipo, y nunca quién publicó", () => {
    const p = promptGanchos({
      marca: ["Marca: Maestria"],
      idioma: "neutro",
      transcripcion: "x".repeat(3000),
      usados: ["Gancho viejo"],
      aspecto: "classic",
      medidos: { medidos: 6, mejores: [{ gancho: "El mejor", vistas_24h: 5000, tipo: "polemica" }], peores: [{ gancho: "El peor", vistas_24h: 10, tipo: null }] },
    });
    expect(p).toContain("El mejor (5000 vistas a 24 h; tipo: polemica)");
    expect(p).toContain("El peor (10 vistas a 24 h)");
    expect(p).toContain("Gancho viejo");
    expect(p).toContain("44 caracteres");
    expect(p).not.toContain("x".repeat(2001));
  });
  it("sin ejemplos lo dice", () => {
    const p = promptGanchos({ marca: [], idioma: "en", transcripcion: "hola", usados: [], aspecto: "maestria", medidos: { medidos: 2, mejores: [], peores: [] } });
    expect(p).toMatch(/Escribe .*en inglés\./);
    expect(p).not.toContain("MÁS VISTAS");
  });
});

describe("pedirGanchos (local, con Claude falso)", () => {
  let db: Database.Database;
  let ids: { marca_id: string; persona_id: string };
  let respuestas: string[];
  let llamadas: number;
  const BUENOS = '{"ganchos":["Esto cambia cómo grabas","Nadie te cuenta este truco","El error que te cuesta","Prueba esto antes de grabar","Así dupliqué mis ventas"]}';

  beforeEach(() => {
    ({ db } = prepararApp());
    const t = new Date().toISOString();
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(t, t);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'Maestria', ?, ?)").run(t, t);
    ids = { marca_id: "M", persona_id: "P" };
    respuestas = [];
    llamadas = 0;
    const falso: Ejecutor = async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      llamadas++;
      const r = respuestas.shift() ?? BUENOS;
      return { codigo: 0, salida: r, stdout: r };
    };
    fijarEjecutorIA(falso);
  });
  afterEach(() => fijarEjecutorIA(null));

  const pedir = () => pedirGanchos(db, ids, { clip_id: "C", transcripcion: "Hola a todos", medidos: { medidos: 0, mejores: [], peores: [] } });

  it("apagado: 0 llamadas y sin ganchos", async () => {
    expect(await pedir()).toEqual({ ganchos: null, aviso: null, llamadas: 0 });
    expect(llamadas).toBe(0);
  });

  it("encendido: 1 llamada, 5 ganchos y se cuenta en credito_gasto", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    const r = await pedir();
    expect(r.ganchos).toHaveLength(5);
    expect(r.llamadas).toBe(1);
    expect(llamadas).toBe(1);
    expect(llamadasClaudeHoy(db, "M")).toBe(1);
    expect(db.prepare("SELECT servicio, creditos FROM credito_gasto").all()).toEqual([{ servicio: "claude_ganchos", creditos: 1 }]);
  });

  it("respuesta mala: 1 reintento y, si sigue mal, plantillas con aviso", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    respuestas = ['{"ganchos":["uno"]}', '{"ganchos":["dos"]}'];
    const r = await pedir();
    expect(r.ganchos).toBeNull();
    expect(llamadas).toBe(2);
    expect(r.llamadas).toBe(2);
    expect(r.aviso).toMatch(/plantillas/);
  });

  it("respuesta mala y luego buena: vale la segunda", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    respuestas = ['{"ganchos":[]}'];
    const r = await pedir();
    expect(r.ganchos).toHaveLength(5);
    expect(llamadas).toBe(2);
  });

  it("tope alcanzado: no llama y avisa", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1, claude_tope_dia = 1").run();
    await pedir();
    const r = await pedir();
    expect(r).toMatchObject({ ganchos: null, llamadas: 0 });
    expect(r.aviso).toMatch(/Tope de Claude de hoy alcanzado/);
    expect(llamadas).toBe(1);
  });

  it("revisión J1·3: dos peticiones a la vez con el contador en tope−1: solo una llama (se apunta antes de esperar a Claude)", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1, claude_tope_dia = 2").run();
    await pedir(); // contador en 1 = tope − 1
    const r = await Promise.all([pedir(), pedir()]);
    expect(llamadas).toBe(2);
    expect(llamadasClaudeHoy(db, "M")).toBe(2);
    expect(r.map((x) => x.llamadas).sort()).toEqual([0, 1]);
  });

  it("tope 0: nunca llama", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1, claude_tope_dia = 0").run();
    expect((await pedir()).llamadas).toBe(0);
    expect(llamadas).toBe(0);
  });

  it("Claude sin conectar: plantillas y aviso con el código, sin contar llamada", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    fijarEjecutorIA(async (_p, args) => (args.includes("--version") ? { codigo: 0, salida: "2.1.337" } : { codigo: 0, salida: JSON.stringify({ loggedIn: false }) }));
    const r = await pedir();
    expect(r.ganchos).toBeNull();
    expect(r.aviso).toContain("claude_no_conectado");
    expect(llamadasClaudeHoy(db, "M")).toBe(0);
  });

  it("sin red: plantillas y aviso con el código, sin contar llamada (igual que el jugo)", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    fijarEjecutorIA(async (_p, args) =>
      args.includes("--version") ? { codigo: 0, salida: "2.1.337" } : args.includes("status") ? { codigo: 0, salida: JSON.stringify({ loggedIn: true }) } : { codigo: 1, salida: "API Error: Connection error. getaddrinfo ENOTFOUND api.anthropic.com" },
    );
    const r = await pedir();
    expect(r).toMatchObject({ ganchos: null, llamadas: 0 });
    expect(r.aviso).toContain("sin_conexion");
    expect(llamadasClaudeHoy(db, "M")).toBe(0);
  });
});

describe("publicacionesMedibles (base local)", () => {
  it("solo reels publicados, no borrados, con gancho quemado; con sus lecturas y el tipo", () => {
    const { db } = prepararApp();
    const t = "2026-12-10T10:00:00.000Z";
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(t, t);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'Maestria', ?, ?)").run(t, t);
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', 'M', 'P', 'archivo', ?, ?)").run(t, t);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C', 'M', 'P', 'B', 0, 30, ?, ?)").run(t, t);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('CS', 'M', 'P', 'instagram', 'yo', ?, ?)").run(t, t);
    const version = (id: string, gancho: string | null) =>
      db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho_pantalla, gancho_tipo, creado_en, actualizado_en) VALUES (?, 'M', 'P', 'C', 'base', ?, 'dato', ?, ?)").run(id, gancho, t, t);
    const publicacion = (id: string, v: string, estado: string, borrada = false) =>
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en, eliminado_en) VALUES (?, 'M', 'P', ?, 'CS', 'trial', ?, ?, ?, ?, ?)").run(id, v, estado, t, t, t, borrada ? t : null);
    version("V1", "Gancho bueno");
    version("V2", null);
    publicacion("P1", "V1", "publicada");
    publicacion("P2", "V2", "publicada");
    publicacion("P3", "V1", "fallida");
    publicacion("P4", "V1", "publicada", true);
    db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES ('X', 'M', 'P', 'P1', '2026-12-11T10:00:00.000Z', 700, ?, ?)").run(t, t);
    expect(publicacionesMedibles(db, "M")).toEqual([{ gancho: "Gancho bueno", tipo: "dato", origen: null, publicada_en: t, lecturas: [{ leida_en: "2026-12-11T10:00:00.000Z", vistas: 700 }] }]);
  });
});
