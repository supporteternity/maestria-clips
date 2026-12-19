// «Clonar edición» desde Competencia, rutas (diseño 2026-12-18 competencia §7.4 pasos 1–2, §8; plan T7c):
// POST /api/videos-competencia/:id/clonar/vista-previa y …/clonar. El trabajo `estilo_enlace` se cambia aquí por uno
// retenido (lo prueba competencia-clonar-analisis.test.ts): nunca red, ScrapeCreators ni `claude -p`.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import { DobleCentral, MATEO, ID_HUGO, activarModoCentral, desactivarModoCentral } from "../doble-central";
import { entrarComo } from "../central-fixtura";
import { reiniciarLimites } from "@/lib/limite";
import * as sesion from "@/app/api/sesion/route";
import * as previa from "@/app/api/videos-competencia/[id]/clonar/vista-previa/route";
import * as clonar from "@/app/api/videos-competencia/[id]/clonar/route";
import { olvidarTokens } from "@/lib/confirmacion";
import { guardarBranding } from "@/lib/branding";
import { colaDeLaApp } from "@/lib/trabajos";
import { nuevoId } from "@/lib/ulid";

const T = "2026-12-01T00:00:00Z";
const MARCA = { accent: "#FF0066", good: "#00AA55", bad: "#CC0000", ink: "#101010" };

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let soltar: () => void;
let entradas: unknown[];

/** El trabajo `estilo_enlace` queda retenido (en curso) hasta `soltar()`: así se ve el doble toque sin red. */
function retenerTrabajo() {
  entradas = [];
  const retenido = new Promise<void>((r) => (soltar = r));
  colaDeLaApp(db).registrar("estilo_enlace", { pesado: true }, async (entrada) => {
    entradas.push(entrada);
    await retenido;
    return { datos: {} };
  });
}

function reel(o: { red?: "instagram" | "tiktok"; marca_id?: string; usuario?: string } = {}): string {
  const cuenta = nuevoId();
  const id = nuevoId();
  const marca_id = o.marca_id ?? ids.marca_id;
  const url = o.red === "tiktok" ? `https://www.tiktok.com/@rival/video/${id}` : `https://www.instagram.com/reel/${id}/`;
  db.prepare("INSERT INTO cuenta_competencia (id, marca_id, persona_id, red, usuario, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)").run(cuenta, marca_id, ids.persona_id, o.red ?? "instagram", o.usuario ?? "rival", T, T);
  db.prepare("INSERT INTO video_competencia (id, marca_id, persona_id, cuenta_competencia_id, url, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, marca_id, ids.persona_id, cuenta, url, T, T);
  return id;
}

const pedirPrevia = async (id: string, c = cookie) => {
  const r = await previa.POST(peticion("POST", `/api/videos-competencia/${id}/clonar/vista-previa`, { cookie: c, cuerpo: {} }), params({ id }));
  return { status: r.status, cuerpo: await r.json() };
};
const confirmar = async (id: string, cuerpo: Record<string, unknown>, c = cookie) => {
  const r = await clonar.POST(peticion("POST", `/api/videos-competencia/${id}/clonar`, { cookie: c, cuerpo }), params({ id }));
  return { status: r.status, cuerpo: await r.json() };
};
const trabajos = () => (db.prepare("SELECT COUNT(*) n FROM trabajo WHERE tipo = 'estilo_enlace'").get() as { n: number }).n;
const estilo = (nombre: string, video_competencia_id: string | null = null) =>
  db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, video_competencia_id) VALUES (?, ?, ?, ?, 'x', 'reelkit', 'borrador', ?, ?, ?)").run(nuevoId(), ids.marca_id, ids.persona_id, nombre, T, T, video_competencia_id);

describe("modo local", () => {
  beforeEach(async () => {
    ({ db } = prepararApp());
    olvidarTokens();
    cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
    ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
    retenerTrabajo();
  });
  afterEach(async () => {
    soltar();
    await colaDeLaApp(db).esperarVacia();
  });

  it("sin branding en Mi marca → 409 sin_branding, sin token ni trabajo", async () => {
    const id = reel();
    const v = await pedirPrevia(id);
    expect(v.status).toBe(409);
    expect(v.cuerpo.error).toMatchObject({ codigo: "sin_branding", mensaje_en: expect.any(String) });
    expect(trabajos()).toBe(0);
  });

  it("con branding: coste 1, nombre «Edición de @usuario», carpeta Viral y token; confirmar encola estilo_enlace → 202", async () => {
    guardarBranding(ids.marca_id, MARCA);
    const id = reel({ red: "tiktok" });
    const v = await pedirPrevia(id);
    expect(v.status, JSON.stringify(v.cuerpo)).toBe(200);
    expect(v.cuerpo).toMatchObject({ coste_creditos: 1, nombre: "Edición de @rival", carpeta: "Viral", token_confirmacion: expect.any(String), requiere_confirmacion_extra: false });
    expect(v.cuerpo.que_pasara).toEqual(expect.any(String));
    expect(v.cuerpo.que_pasara_en).toEqual(expect.any(String));

    expect((await confirmar(id, {})).cuerpo.error.codigo).toBe("sin_confirmacion");
    const r = await confirmar(id, { confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion });
    expect(r.status, JSON.stringify(r.cuerpo)).toBe(202);
    expect(r.cuerpo).toEqual({ trabajo_id: expect.any(String), estilo_id: expect.stringMatching(/^[0-9A-Z]{26}$/) });
    await new Promise((res) => setTimeout(res, 0));
    expect(entradas).toEqual([
      { estilo_id: r.cuerpo.estilo_id, url: expect.stringContaining("tiktok.com"), nombre: "Edición de @rival", carpeta_menu: "Viral", video_competencia_id: id, adaptar_marca: true, dominio: { estilo_id: r.cuerpo.estilo_id } },
    ]);
    // Sin gasto en la ruta: lo anota el trabajo al pedir el reel.
    expect((db.prepare("SELECT COUNT(*) n FROM credito_gasto").get() as { n: number }).n).toBe(0);
  });

  it("nombre ocupado → « 2»", async () => {
    guardarBranding(ids.marca_id, MARCA);
    estilo("edición de @RIVAL");
    expect((await pedirPrevia(reel())).cuerpo.nombre).toBe("Edición de @rival 2");
  });

  it("ya clonado → ya_clonado con su estilo, sin token", async () => {
    guardarBranding(ids.marca_id, MARCA);
    const id = reel();
    const estilo_id = nuevoId();
    db.prepare("INSERT INTO estilo (id, marca_id, persona_id, nombre, carpeta, motor, estado, creado_en, actualizado_en, video_competencia_id) VALUES (?, ?, ?, 'Clon', 'x', 'reelkit', 'validado', ?, ?, ?)").run(estilo_id, ids.marca_id, ids.persona_id, T, T, id);
    const v = await pedirPrevia(id);
    expect(v).toEqual({ status: 200, cuerpo: { ya_clonado: { estilo_id } } });
  });

  it("doble confirmar: con el clon en curso → 409 clon_en_curso y un solo trabajo", async () => {
    guardarBranding(ids.marca_id, MARCA);
    const id = reel();
    const a = await pedirPrevia(id);
    const b = await pedirPrevia(id);
    expect((await confirmar(id, { confirmar: true, token_confirmacion: a.cuerpo.token_confirmacion })).status).toBe(202);
    const segundo = await confirmar(id, { confirmar: true, token_confirmacion: b.cuerpo.token_confirmacion });
    expect(segundo.status).toBe(409);
    expect(segundo.cuerpo.error.codigo).toBe("clon_en_curso");
    expect((await pedirPrevia(id)).cuerpo.error.codigo).toBe("clon_en_curso");
    expect(trabajos()).toBe(1);
  });

  it("tope diario de Claude (necesita 2 y queda 1) → 429 tope_claude sin gasto ni trabajo", async () => {
    guardarBranding(ids.marca_id, MARCA);
    const id = reel();
    const v = await pedirPrevia(id);
    db.prepare("UPDATE marca SET claude_tope_dia = 1 WHERE id = ?").run(ids.marca_id);
    const p = await pedirPrevia(id);
    expect(p.status).toBe(429);
    expect(p.cuerpo.error.codigo).toBe("tope_claude");
    const r = await confirmar(id, { confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion });
    expect(r.status).toBe(429);
    expect(trabajos()).toBe(0);
    expect((db.prepare("SELECT COUNT(*) n FROM credito_gasto").get() as { n: number }).n).toBe(0);
  });

  it("vídeo de otra marca → 404", async () => {
    guardarBranding(ids.marca_id, MARCA);
    const otra = nuevoId();
    db.prepare("INSERT INTO marca (id, nombre, creado_en, actualizado_en) VALUES (?, 'Otra', ?, ?)").run(otra, T, T);
    const id = reel({ marca_id: otra });
    expect((await pedirPrevia(id)).status).toBe(404);
    expect((await confirmar(id, { confirmar: true, token_confirmacion: "x" })).status).toBe(404);
  });

  it("el token de otro vídeo no vale", async () => {
    guardarBranding(ids.marca_id, MARCA);
    const id = reel();
    const v = await pedirPrevia(reel({ usuario: "otro" }));
    expect((await confirmar(id, { confirmar: true, token_confirmacion: v.cuerpo.token_confirmacion })).cuerpo.error.codigo).toBe("token_invalido");
    expect(trabajos()).toBe(0);
  });
});

describe("modo central: rol sin permiso de crear estilos", () => {
  let doble: DobleCentral;
  const LUCIA = { id: "6b1d2a3c-0000-4000-8000-00000000000e", email: "lucia@prueba.local", contrasena: "prueba-1234" };
  beforeEach(() => {
    ({ db } = prepararApp());
    reiniciarLimites();
    activarModoCentral();
    doble = new DobleCentral().instalar();
    for (const u of [MATEO, LUCIA]) doble.usuario(u);
    doble.cliente(ID_HUGO, "Hugo · Digital Guidance");
    doble.membresia(LUCIA.id, ID_HUGO, "clipper");
  });
  afterEach(() => {
    doble.quitar();
    desactivarModoCentral();
  });

  it("el clipper recibe 403 sin_permiso en las dos rutas", async () => {
    const { cookie: c } = await entrarComo(LUCIA);
    for (const r of [await pedirPrevia("01NOEXISTE", c), await confirmar("01NOEXISTE", { confirmar: true, token_confirmacion: "x" }, c)]) {
      expect(r.status).toBe(403);
      expect(r.cuerpo.error.codigo).toBe("sin_permiso");
    }
  });
});
