// F4b (V2-FR-028): pantalla Trial Reels. «Trials activos» y «Ganadores», «Al feed» (lo marca una persona; Zernio no lo
// hace por API, así que se explica cómo hacerlo en Instagram) y «Resubir» un ganador en otra cuenta.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type Database from "better-sqlite3";
import { prepararApp, peticion, cookieDe } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import { crearVersion, type Ids } from "../central-fixtura";
import { nuevoId } from "@/lib/ulid";
import { traducir, type ClaveTexto } from "@/i18n/textos";
import { es as textosEs, en as textosEn } from "@/i18n/v2/f4b";
import { listarTrials, pasarAlFeed } from "@/lib/trials";
import { prepararPublicacion } from "@/lib/publicaciones";
import * as rutaTrials from "@/app/api/trials/route";
import * as rutaAlFeed from "@/app/api/trials/al-feed/route";

vi.mock("@/componentes/Idioma", async (original) => {
  const real = await original<typeof import("@/componentes/Idioma")>();
  return { ...real, useIdioma: () => ({ idioma: "es", cambiar: () => undefined, t: (k: ClaveTexto, v?: Record<string, string | number>) => traducir("es", k, v) }) };
});
import { TrLista, type DatosTrials } from "@/componentes/TrLista";
import { TrReglas } from "@/componentes/TrReglas";

let db: Database.Database;
let datos: string;
let ids: Ids;
let cookie: string;
let cuenta: string;

const hace = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

function pub(p: { tipo?: "trial" | "normal"; horas: number; vistas?: number[]; gancho?: string; cuenta?: string }): { id: string; version: string } {
  const { version } = crearVersion(db, datos, ids);
  if (p.gancho) db.prepare("UPDATE version SET gancho = ? WHERE id = ?").run(p.gancho, version);
  const id = nuevoId();
  const cuando = hace(p.horas);
  db.prepare(
    "INSERT INTO publicacion (id, marca_id, persona_id, version_id, cuenta_social_id, tipo, estado, zernio_post_id, publicada_en, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 'publicada', ?, ?, ?, ?)",
  ).run(id, ids.marca_id, ids.persona_id, version, p.cuenta ?? cuenta, p.tipo ?? "trial", `zp-${id}`, cuando, cuando, cuando);
  (p.vistas ?? []).forEach((v, i) => {
    const leida = hace(p.horas - i - 1);
    db.prepare(
      "INSERT INTO metrica (id, marca_id, persona_id, publicacion_id, leida_en, vistas, likes, comentarios, compartidos, guardados, retencion, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, 1, 6, 18, NULL, 0.42, ?, ?)",
    ).run(nuevoId(), ids.marca_id, ids.persona_id, id, leida, v, leida, leida);
  });
  return { id, version };
}

beforeEach(async () => {
  ({ db, datos } = prepararApp());
  process.env.MCLIPS_SIMULAR = "1";
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = {
    marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id,
    persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id,
  };
  const ahora = new Date().toISOString();
  cuenta = nuevoId();
  db.prepare("INSERT INTO cuenta_social (id, marca_id, persona_id, red, usuario, zernio_cuenta_id, creado_en, actualizado_en) VALUES (?, ?, ?, 'instagram', 'hugo.ai.clips1', 'zc1', ?, ?)").run(cuenta, ids.marca_id, ids.persona_id, ahora, ahora);
});

afterEach(() => {
  delete process.env.MCLIPS_CENTRAL_URL;
  delete process.env.MCLIPS_CENTRAL_ANON;
});

describe("listarTrials", () => {
  it("activos: los Trial publicados que no se han pasado al feed, con su última lectura; los normales no", () => {
    const a = pub({ horas: 50, vistas: [100, 48200], gancho: "Así facturé 10K en 30 días" });
    pub({ tipo: "normal", horas: 30, vistas: [10] });
    const l = listarTrials(db, ids.marca_id);
    expect(l.activos).toHaveLength(1);
    expect(l.activos[0]).toMatchObject({ publicacion_id: a.id, version_id: a.version, titulo: "Así facturé 10K en 30 días", usuario: "hugo.ai.clips1", red: "instagram", vistas: 48200, retencion: 0.42, compartidos: 18, comentarios: 6, al_feed_en: null });
    expect(l.activos[0].pegando).toBe(true); // 48.200 vistas leídas en sus primeras 24 h
  });

  it("ganadores: el 20 % mejor (P80) o los marcados a mano, con sus vistas", () => {
    const vistas = [100, 200, 300, 400, 186000];
    const pubs = vistas.map((v, i) => pub({ horas: 60 + i, vistas: [v] }));
    const l = listarTrials(db, ids.marca_id);
    // P80 de [100, 200, 300, 400, 186000] = 400: ganan las dos de arriba, de más a menos vistas.
    expect(l.ganadores.map((g) => g.publicacion_id)).toEqual([pubs[4].id, pubs[3].id]);
    expect(l.ganadores[0].vistas).toBe(186000);
  });

  it("«pegando»: más vistas que el umbral en sus primeras 24 h", () => {
    const p = pub({ horas: 30, vistas: [12_000] });
    expect(listarTrials(db, ids.marca_id).activos.find((x) => x.publicacion_id === p.id)!.pegando).toBe(true);
  });
});

describe("pasarAlFeed", () => {
  it("lo marca una persona: deja de estar en activos, explica cómo hacerlo en Instagram y no llama a Zernio", () => {
    const a = pub({ horas: 50, vistas: [5000] });
    const r = pasarAlFeed(db, ids, a.id);
    expect(r.al_feed_en).toBeTruthy();
    expect(r.como).toMatch(/Instagram/);
    expect(r.como_en).toMatch(/Instagram/);
    expect(listarTrials(db, ids.marca_id).activos).toHaveLength(0);
    // Dos veces: se queda la primera hora.
    expect(pasarAlFeed(db, ids, a.id).al_feed_en).toBe(r.al_feed_en);
  });

  it("solo Trial Reels publicados", () => {
    const n = pub({ tipo: "normal", horas: 5 });
    expect(() => pasarAlFeed(db, ids, n.id)).toThrow(expect.objectContaining({ codigo: "no_es_trial" }));
    expect(() => pasarAlFeed(db, ids, "NOEXISTE")).toThrow(expect.objectContaining({ codigo: "no_encontrado" }));
  });

  it("un Trial pasado al feed cuenta como feed en el aviso 6:1", () => {
    for (let i = 0; i < 6; i++) pub({ horas: 24 * (i + 1) + 1 });
    const { version } = crearVersion(db, datos, ids);
    const antes = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    expect(antes.avisos.join(" ")).toMatch(/Trial Reels por 0 reeles de feed/);
    const primero = (db.prepare("SELECT id FROM publicacion ORDER BY publicada_en LIMIT 1").get() as { id: string }).id;
    pasarAlFeed(db, ids, primero);
    const despues = prepararPublicacion(db, ids.marca_id, { version_id: version, cuenta_social_id: cuenta, tipo: "trial" });
    expect(despues.avisos.join(" ")).not.toMatch(/Trial Reels por/); // 6 trials (con el nuevo) : 1 feed
  });
});

describe("/api/trials", () => {
  it("GET da activos, ganadores y si esta persona puede pasar al feed (modo local: sí)", async () => {
    pub({ horas: 50, vistas: [10] });
    const r = await rutaTrials.GET(peticion("GET", "/api/trials", { cookie }));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.activos).toHaveLength(1);
    expect(j.puede_pasar_feed).toBe(true);
    expect(j.umbral_pegando).toBe(10_000);
  });

  it("POST /api/trials/al-feed lo marca", async () => {
    const a = pub({ horas: 50 });
    const r = await rutaAlFeed.POST(peticion("POST", "/api/trials/al-feed", { cookie, cuerpo: { publicacion_id: a.id } }));
    expect(r.status).toBe(200);
    expect((await r.json()).al_feed_en).toBeTruthy();
  });
});

describe("Pantalla Trial Reels (V.trials de la maqueta)", () => {
  const datosPantalla: DatosTrials = {
    activos: [{ publicacion_id: "P1", version_id: "V1", titulo: "Así facturé 10K en 30 días", usuario: "hugo.ai.clips1", red: "instagram", publicada_en: hace(48), vistas: 48200, retencion: 0.71, compartidos: 820, comentarios: 210, pegando: true, al_feed_en: null }],
    ganadores: [{ publicacion_id: "P2", version_id: "V2", titulo: "¿Sigues haciéndolo a mano?", usuario: "fernandoews.ai", red: "instagram", publicada_en: hace(72), vistas: 92000, retencion: null, compartidos: 1800, comentarios: 410, pegando: false, al_feed_en: null }],
    puede_pasar_feed: true,
    umbral_pegando: 10_000,
  };

  it("Trials activos: tabla con sus columnas y «Al feed»; el pie dice que lo decide una persona", () => {
    const h = renderToStaticMarkup(createElement(TrLista, { datos: datosPantalla, pestana: "activos", soloPegan: false, onPestana: () => {}, onSoloPegan: () => {}, onAlFeed: () => {} }));
    for (const t of ["Trials activos", "Ganadores", "Solo los que pegan", "Clip", "Cuenta", "Publicado", "Vistas", "Retención 3 s", "Compartidos", "Coment.", "Al feed", "@hugo.ai.clips1", "48.200", "71 %", "Lo decide una persona"]) expect(h).toContain(t);
    expect(h).not.toContain("Resubir");
  });

  it("Ganadores: «Resubir» lleva a Publicar con esa versión (para otra cuenta)", () => {
    const h = renderToStaticMarkup(createElement(TrLista, { datos: datosPantalla, pestana: "ganadores", soloPegan: false, onPestana: () => {}, onSoloPegan: () => {}, onAlFeed: () => {} }));
    expect(h).toContain("Resubir");
    expect(h).toContain('href="/publicar?version=V2"');
    expect(h).toContain("92.000");
  });

  it("«Solo los que pegan» deja solo los que pegan; sin permiso no hay botones", () => {
    const h = renderToStaticMarkup(createElement(TrLista, { datos: { ...datosPantalla, puede_pasar_feed: false, activos: [...datosPantalla.activos, { ...datosPantalla.activos[0], publicacion_id: "P3", titulo: "No pega", pegando: false }] }, pestana: "activos", soloPegan: true, onPestana: () => {}, onSoloPegan: () => {}, onAlFeed: () => {} }));
    expect(h).toContain("Así facturé");
    expect(h).not.toContain("No pega");
    expect(h).not.toContain("Al feed</button>");
  });

  it("Reglas de publicación: las 4 de la maqueta", () => {
    const h = renderToStaticMarkup(createElement(TrReglas));
    for (const t of ["Reglas de publicación", "aprendidas en MaesTrials", "Mismo vídeo", "4 días", "Máx. 10", "30-45 min", "Top 20 %"]) expect(h).toContain(t);
  });

  it("todas las claves v2.f4b.* están en español y en inglés", () => {
    expect(Object.keys(textosEn).sort()).toEqual(Object.keys(textosEs).sort());
    expect(Object.keys(textosEs).every((k) => k.startsWith("v2.f4b."))).toBe(true);
    expect(Object.keys(textosEs).length).toBeGreaterThan(10);
  });

  it("§6.5: mientras se pide «Al feed», el botón de esa fila sale desactivado; el de las demás, no", () => {
    const datos = { ...datosPantalla, activos: [...datosPantalla.activos, { ...datosPantalla.activos[0], publicacion_id: "P3", titulo: "Otro" }] };
    const h = renderToStaticMarkup(createElement(TrLista, { datos, pestana: "activos", soloPegan: false, onPestana: () => {}, onSoloPegan: () => {}, onAlFeed: () => {}, enviando: "P1" }));
    const alFeed = [...h.matchAll(/<button[^>]*btn-primario[^>]*>/g)].map((m) => m[0]);
    expect(alFeed).toHaveLength(2);
    expect(alFeed[0]).toContain("disabled");
    expect(alFeed[1]).not.toContain("disabled");
  });
});
