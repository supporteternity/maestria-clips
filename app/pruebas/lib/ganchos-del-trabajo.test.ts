// Decisión 3.6 (diseño 2026-12-16-ganchos-que-aprenden §4 y §7): el trabajo «versiones» pide los 5 ganchos a Claude como
// primer paso, con los 6 mejores y los 4 peores medidos (de la marca en local; del cliente entero en modo central), y si
// algo falla sigue con las plantillas. Claude va con un ejecutor falso o en simulación: nunca de verdad.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { prepararApp } from "../ayuda";
import { fijarEjecutorIA, pedirJsonAClaude } from "@/lib/ia";
import type { Ejecutor } from "@/integraciones/comun/ejecutor";
import { elegirMedidos, validarGanchos, SITIO_GANCHOS_IA, promptGanchos, type Medidos } from "@/lib/ganchos-aprenden";
import { prepararGanchosDelTrabajo, fijarLectorCentralGanchos, ganchosParaRecortar } from "@/lib/ganchos-del-trabajo";

const AHORA = new Date("2026-12-16T12:00:00Z");
const hace = (h: number) => new Date(AHORA.getTime() - h * 3_600_000).toISOString();

describe("elegirMedidos (las medidas ya hechas, como las da el central)", () => {
  it("misma regla que ganchosMedidos: 90 días, un gancho una vez con su mejor, 6 y 4, mínimo 5", () => {
    const medidas = [
      ...Array.from({ length: 11 }, (_, i) => ({ gancho: `gancho ${i}`, tipo: null, publicada_en: hace(48), vistas_24h: (i + 1) * 100 })),
      { gancho: "GANCHO 0!", tipo: "dato", publicada_en: hace(48), vistas_24h: 5000 },
      { gancho: "viejo", tipo: null, publicada_en: hace(24 * 91), vistas_24h: 99999 },
    ];
    const r = elegirMedidos(medidas, AHORA);
    expect(r.medidos).toBe(11);
    expect(r.mejores[0]).toEqual({ gancho: "GANCHO 0!", vistas_24h: 5000, tipo: "dato" });
    expect(r.mejores.map((m) => m.vistas_24h)).toEqual([5000, 1100, 1000, 900, 800, 700]);
    expect(r.peores.map((m) => m.vistas_24h)).toEqual([200, 300, 400, 500]);
    expect(elegirMedidos(medidas.slice(0, 4), AHORA)).toEqual({ medidos: 4, mejores: [], peores: [] });
  });
});

describe("simulación (MCLIPS_SIMULAR=1): el sitio versiones.ganchos", () => {
  const antes = process.env.MCLIPS_SIMULAR;
  afterEach(() => {
    if (antes === undefined) delete process.env.MCLIPS_SIMULAR;
    else process.env.MCLIPS_SIMULAR = antes;
  });
  it("da 5 ganchos que pasan la validación, también con Classic y en inglés", async () => {
    const { db } = prepararApp();
    process.env.MCLIPS_SIMULAR = "1";
    const ids = { marca_id: "M", persona_id: "P" };
    const vacio: Medidos = { medidos: 0, mejores: [], peores: [] };
    for (const aspecto of ["maestria", "classic"] as const) {
      for (const idioma of ["neutro", "en"] as const) {
        const prompt = promptGanchos({ marca: [], idioma, transcripcion: "hola", usados: [], aspecto, medidos: vacio });
        const r = await pedirJsonAClaude(db, ids, SITIO_GANCHOS_IA, prompt);
        const v = validarGanchos(r, aspecto);
        expect(v, `${aspecto} ${idioma}`).toHaveProperty("ganchos");
        if (idioma === "en") expect((v as { ganchos: string[] }).ganchos[0]).toMatch(/^[A-Za-z ,.'!?]+$/);
      }
    }
  });
});

describe("prepararGanchosDelTrabajo", () => {
  let db: Database.Database;
  let datos: string;
  let prompts: string[];
  let respuesta: string;
  const ids = { marca_id: "M", persona_id: "P" };
  const T = "2026-12-01T00:00:00.000Z";
  const BUENOS = '{"ganchos":["Esto cambia cómo grabas","Nadie te cuenta este truco","El error que te cuesta","Prueba esto antes de grabar","Así dupliqué mis ventas"]}';

  beforeEach(() => {
    ({ db, datos } = prepararApp());
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'Maestria', ?, ?)").run(T, T);
    fs.mkdirSync(path.join(datos, "brutos", "B"), { recursive: true });
    fs.writeFileSync(
      path.join(datos, "brutos", "B", "transcripcion.json"),
      JSON.stringify({ palabras: [{ texto: "Hoy", inicio: 1, fin: 1.2 }, { texto: "aprendes", inicio: 1.2, fin: 1.6 }, { texto: "a", inicio: 1.6, fin: 1.7 }, { texto: "vender.", inicio: 1.7, fin: 2 }, { texto: "fuera", inicio: 50, fin: 51 }] }),
    );
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, transcripcion_ruta, creado_en, actualizado_en) VALUES ('B', 'M', 'P', 'archivo', 'brutos/B/transcripcion.json', ?, ?)").run(T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C', 'M', 'P', 'B', 0, 30, ?, ?)").run(T, T);
    db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho_pantalla, creado_en, actualizado_en) VALUES ('V0', 'M', 'P', 'C', 'base', 'Gancho de la pasada anterior', ?, ?)").run(T, T);
    prompts = [];
    respuesta = BUENOS;
    const falso: Ejecutor = async (_p, args) => {
      if (args.includes("--version")) return { codigo: 0, salida: "2.1.337 (Claude Code)" };
      if (args[0] === "auth") return { codigo: 0, salida: JSON.stringify({ loggedIn: true }) };
      prompts.push(args.join(" "));
      return { codigo: 0, salida: respuesta, stdout: respuesta };
    };
    fijarEjecutorIA(falso);
  });
  afterEach(() => {
    fijarEjecutorIA(null);
    fijarLectorCentralGanchos(null);
  });

  /** 6 publicaciones medidas a 24 h en la base local, con vistas 100…600. */
  function medidasLocales(): void {
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('CS', 'M', 'P', 'instagram', 'yo', ?, ?)").run(T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C2', 'M', 'P', 'B', 30, 60, ?, ?)").run(T, T);
    for (let i = 1; i <= 6; i++) {
      const publicada = new Date(Date.now() - 72 * 3_600_000).toISOString();
      db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho_pantalla, creado_en, actualizado_en) VALUES (?, 'M', 'P', 'C2', 'base', ?, ?, ?)").run(`VM${i}`, `Medido ${i}`, T, T);
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, 'M', 'P', ?, 'CS', 'trial', 'publicada', ?, ?, ?)").run(`PM${i}`, `VM${i}`, publicada, T, T);
      const leida = new Date(Date.parse(publicada) + 24 * 3_600_000).toISOString();
      db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, 'M', 'P', ?, ?, ?, ?, ?)").run(`MM${i}`, `PM${i}`, leida, i * 100, T, T);
    }
  }

  const entrada = (opciones: Record<string, unknown> = { titulo_texto: "Hoy aprendes a vender." }) => ({ opciones, dominio: { clip_id: "C", gancho_origen: "primera_frase" } });

  it("apagado: no llama a Claude y no cambia nada", async () => {
    const e = entrada();
    expect(await prepararGanchosDelTrabajo(db, ids, e)).toEqual({ ...e, aviso: null });
    expect(prompts).toEqual([]);
  });

  it("encendido: 1 llamada con la transcripción del clip, los ganchos ya usados y los medidos; los ganchos van al motor y el origen es «ia»", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    medidasLocales();
    const r = await prepararGanchosDelTrabajo(db, ids, entrada());
    expect(r.aviso).toBeNull();
    expect(r.opciones.ganchos).toEqual(JSON.parse(BUENOS).ganchos);
    expect(r.opciones.titulo_texto).toBe("Hoy aprendes a vender.");
    expect(r.dominio).toEqual({ clip_id: "C", gancho_origen: "ia" });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Hoy aprendes a vender.");
    expect(prompts[0]).not.toContain("fuera");
    expect(prompts[0]).toContain("Gancho de la pasada anterior");
    expect(prompts[0]).toContain("Medido 6 (600 vistas a 24 h)");
    expect(prompts[0]).toContain("Marca: Maestria");
  });

  it("con ganchos a mano no llama", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    const e = { opciones: { ganchos: ["a", "b", "c", "d", "e"] }, dominio: { clip_id: "C", gancho_origen: "manual" } };
    expect(await prepararGanchosDelTrabajo(db, ids, e)).toEqual({ ...e, aviso: null });
    expect(prompts).toEqual([]);
  });

  it("respuesta mala dos veces: sigue con las plantillas, el origen no cambia y hay aviso", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    respuesta = '{"ganchos":["uno"]}';
    const e = entrada();
    const r = await prepararGanchosDelTrabajo(db, ids, e);
    expect(r.opciones).toEqual(e.opciones);
    expect(r.dominio).toEqual(e.dominio);
    expect(r.aviso).toMatch(/plantillas/);
  });

  it("modo central: los medidos salen del lector del central (el cliente entero); si falla, de la base local", async () => {
    db.prepare("UPDATE marca SET ganchos_ia = 1").run();
    medidasLocales();
    const pedidos: string[] = [];
    fijarLectorCentralGanchos(async (cliente) => {
      pedidos.push(cliente);
      return Array.from({ length: 5 }, (_, i) => ({ gancho: `Del cliente ${i}`, tipo: null, publicada_en: new Date(Date.now() - 72 * 3_600_000).toISOString(), vistas_24h: 1000 + i }));
    });
    await prepararGanchosDelTrabajo(db, ids, entrada());
    expect(pedidos).toEqual(["M"]);
    expect(prompts[0]).toContain("Del cliente 4 (1004 vistas a 24 h)");
    expect(prompts[0]).not.toContain("Medido 6");
    fijarLectorCentralGanchos(async () => {
      throw new Error("sin red");
    });
    await prepararGanchosDelTrabajo(db, ids, entrada());
    expect(prompts[1]).toContain("Medido 6 (600 vistas a 24 h)");
  });
});

describe("ganchosParaRecortar (tanda 3 §15; revisión R1–R3)", () => {
  afterEach(() => fijarLectorCentralGanchos(null));
  const medida = (i: number, origen: string | null) => ({ gancho: `Gancho ${origen} ${i}`, tipo: null, origen, publicada_en: new Date(Date.now() - 72 * 3_600_000).toISOString(), vistas_24h: (i + 1) * 100 });

  it("R1/R-N1: solo aprende de lo que se dice (primera_frase); fuera ia, manual, plantilla y sin origen", async () => {
    const { db } = prepararApp();
    const fuera = ["ia", "manual", "plantilla"].flatMap((o) => Array.from({ length: 10 }, (_, i) => medida(100 + i, o)));
    fijarLectorCentralGanchos(async () => [...fuera, medida(200, null)]);
    expect(await ganchosParaRecortar(db, "M")).toBeUndefined();
    fijarLectorCentralGanchos(async () => [...fuera, ...Array.from({ length: 10 }, (_, i) => medida(i, "primera_frase"))]);
    const r = await ganchosParaRecortar(db, "M");
    expect(r?.mejores).toHaveLength(6);
    expect(r?.peores).toHaveLength(4);
    expect([...(r?.mejores ?? []), ...(r?.peores ?? [])].every((g) => g.startsWith("Gancho primera_frase"))).toBe(true);
  });

  it("R2: con 9 medidas no manda nada; con 10, 6 mejores y 4 peores", async () => {
    const { db } = prepararApp();
    fijarLectorCentralGanchos(async () => Array.from({ length: 9 }, (_, i) => medida(i, "primera_frase")));
    expect(await ganchosParaRecortar(db, "M")).toBeUndefined();
    fijarLectorCentralGanchos(async () => Array.from({ length: 10 }, (_, i) => medida(i, "primera_frase")));
    const r = await ganchosParaRecortar(db, "M");
    expect(r?.mejores).toEqual([9, 8, 7, 6, 5, 4].map((i) => `Gancho primera_frase ${i}`));
    expect(r?.peores).toEqual([0, 1, 2, 3].map((i) => `Gancho primera_frase ${i}`));
  });

  it("R3: si el central no responde a tiempo, sigue sin ganchos medidos", async () => {
    const { db } = prepararApp();
    fijarLectorCentralGanchos(() => new Promise(() => {}));
    const antes = Date.now();
    expect(await ganchosParaRecortar(db, "M", 50)).toBeUndefined();
    expect(Date.now() - antes).toBeLessThan(2000);
  });

  it("R-N3: si el central se agota, corta la petición y aprende de la base local", async () => {
    const { db } = prepararApp();
    const T = "2026-12-01T00:00:00.000Z";
    db.prepare("INSERT INTO persona (id, email, hash_contrasena, hash_recuperacion, creado_en, actualizado_en) VALUES ('P', 'a@b.c', 'x', 'y', ?, ?)").run(T, T);
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES ('M', 'Maestria', ?, ?)").run(T, T);
    db.prepare("INSERT INTO bruto (id, marca_id, persona_id, origen, creado_en, actualizado_en) VALUES ('B', 'M', 'P', 'archivo', ?, ?)").run(T, T);
    db.prepare("INSERT INTO clip (id, marca_id, persona_id, bruto_id, inicio_s, fin_s, creado_en, actualizado_en) VALUES ('C', 'M', 'P', 'B', 0, 30, ?, ?)").run(T, T);
    db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES ('CS', 'M', 'P', 'instagram', 'yo', ?, ?)").run(T, T);
    const publicada = new Date(Date.now() - 72 * 3_600_000).toISOString();
    const leida = new Date(Date.parse(publicada) + 24 * 3_600_000).toISOString();
    for (let i = 0; i < 10; i++) {
      db.prepare("INSERT INTO version (id, marca_id, persona_id, clip_id, formato, gancho_pantalla, gancho_origen, creado_en, actualizado_en) VALUES (?, 'M', 'P', 'C', 'base', ?, 'primera_frase', ?, ?)").run(`V${i}`, `Local ${i}`, T, T);
      db.prepare("INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, publicada_en, creado_en, actualizado_en) VALUES (?, 'M', 'P', ?, 'CS', 'trial', 'publicada', ?, ?, ?)").run(`P${i}`, `V${i}`, publicada, T, T);
      db.prepare("INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, creado_en, actualizado_en) VALUES (?, 'M', 'P', ?, ?, ?, ?, ?)").run(`M${i}`, `P${i}`, leida, (i + 1) * 100, T, T);
    }
    let senal: AbortSignal | undefined;
    fijarLectorCentralGanchos((_c, s) => ((senal = s), new Promise(() => {})));
    const r = await ganchosParaRecortar(db, "M", 50);
    expect(senal?.aborted).toBe(true);
    expect(r?.mejores).toEqual([9, 8, 7, 6, 5, 4].map((i) => `Local ${i}`));
    expect(r?.peores).toEqual([0, 1, 2, 3].map((i) => `Local ${i}`));
  });
});
