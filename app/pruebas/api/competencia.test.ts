import { describe, it, expect, beforeEach } from "vitest";
import { mesLocal } from "@/lib/fechas";
import { prepararApp, peticion, cookieDe, params } from "../ayuda";
import * as sesion from "@/app/api/sesion/route";
import * as competencia from "@/app/api/competencia/route";
import * as previa from "@/app/api/competencia/[id]/buscar/vista-previa/route";
import * as buscar from "@/app/api/competencia/[id]/buscar/route";
import * as videos from "@/app/api/videos-competencia/route";
import * as marcaRuta from "@/app/api/marca/route";
import { olvidarTokens } from "@/lib/confirmacion";
import { buscarReels, leerCompetencia } from "@/lib/competencia";
import { colaDeLaApp, leerTrabajo } from "@/lib/trabajos";
import { guardarClave } from "@/lib/conexiones";
import { fetchFalso } from "@/integraciones/comun/fetch-falso";
import type Database from "better-sqlite3";

let db: Database.Database;
let cookie: string;
let ids: { marca_id: string; persona_id: string };
let cuenta: string;

beforeEach(async () => {
  ({ db } = prepararApp());
  olvidarTokens();
  cookie = cookieDe(await sesion.POST(peticion("POST", "/api/sesion", { cuerpo: { email: "ana@ejemplo.com", contrasena: "contrasena-larga" } })));
  ids = { marca_id: (db.prepare("SELECT id FROM marca").get() as { id: string }).id, persona_id: (db.prepare("SELECT id FROM persona").get() as { id: string }).id };
  cuenta = (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "@Rival_Uno" } }))).json()).cuenta.id;
});

const pedirPrevia = () => previa.POST(peticion("POST", `/api/competencia/${cuenta}/buscar/vista-previa`, { cookie }), params({ id: cuenta }));
const confirmar = (cuerpo: object) => buscar.POST(peticion("POST", `/api/competencia/${cuenta}/buscar`, { cookie, cuerpo }), params({ id: cuenta }));
/** T5: buscar encola (202); se espera al trabajo y se devuelve su resultado. */
async function confirmarYEsperar(cuerpo: object) {
  const r = await confirmar(cuerpo);
  expect(r.status, await r.clone().text()).toBe(202);
  const { trabajo_id } = await r.json();
  await colaDeLaApp(db).esperarVacia();
  return leerTrabajo(db, ids.marca_id, trabajo_id)!;
}
const gastados = () => (db.prepare("SELECT COALESCE(SUM(creditos),0) n FROM credito_gasto").get() as { n: number }).n;
const ponerTope = (t: number | null) => db.prepare("UPDATE marca SET tope_creditos_mes = ?").run(t);

describe("/api/competencia", () => {
  it("crea la cuenta normalizada, la lista envuelta y no admite repetidas ni otras redes", async () => {
    const l = await (await competencia.GET(peticion("GET", "/api/competencia", { cookie }))).json();
    expect(l.competencia).toEqual([expect.objectContaining({ usuario: "rival_uno", red: "instagram", media_vistas: null })]);
    expect((await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "RIVAL_uno" } }))).status).toBe(409);
    expect((await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "tiktok", usuario: "x" } }))).status).toBe(400);
    expect((await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "con espacios" } }))).status).toBe(400);
  });
});

describe("buscar reels: vista previa y confirmación", () => {
  it("la vista previa dice el coste y NO gasta; sin token o con token falso no se gasta nada", async () => {
    const v = await (await pedirPrevia()).json();
    expect(v).toMatchObject({ coste_creditos: 3, coste_max: 39, requiere_confirmacion_extra: false });
    expect(v.que_pasara).toContain("@rival_uno");
    expect(gastados()).toBe(0);
    // Diseño §8: sin confirmar o sin token, 409 sin_confirmacion; con un token falso, 400 token_invalido.
    for (const cuerpo of [{}, { confirmar: true }, { token_confirmacion: v.token_confirmacion }]) {
      const r = await confirmar(cuerpo);
      expect(r.status, JSON.stringify(cuerpo)).toBe(409);
      expect((await r.json()).error.codigo).toBe("sin_confirmacion");
    }
    expect((await confirmar({ confirmar: true, token_confirmacion: "conf_falso" })).status).toBe(400);
    expect(gastados()).toBe(0);
  });

  it("con el token encola la búsqueda: gasta lo anotado, guarda los reels y marca los que superan la media", async () => {
    const { token_confirmacion } = await (await pedirPrevia()).json();
    const t = await confirmarYEsperar({ confirmar: true, token_confirmacion });
    expect(t.estado).toBe("hecho");
    const j = t.resultado as { creditos: number; paginas: number; fotos_pagadas: number; superan_media: number; cuenta: { media_vistas: number } };
    // Simulación: la grabada se repite, así que la página 2 ya no trae nada nuevo; su reel sin vídeo paga 1 foto.
    expect(j).toMatchObject({ paginas: 2, fotos_pagadas: 1, creditos: 3 });
    expect(gastados()).toBe(3);
    const l = (await (await videos.GET(peticion("GET", `/api/videos-competencia?cuenta=${cuenta}`, { cookie }))).json()).videos;
    expect(l).toHaveLength(2);
    // reels grabados: 1.685.367 y 52.000 vistas → mediana 868.683,5; solo el primero la supera
    expect(j.cuenta.media_vistas).toBeCloseTo(868683.5, 1);
    expect(j.superan_media).toBe(1);
    expect(l[0]).toMatchObject({ vistas: 1685367, veces_sobre_media: 1.94 });
    expect(l[1].veces_sobre_media).toBeLessThan(1);
    // el token ya se gastó
    expect((await confirmar({ confirmar: true, token_confirmacion })).status).toBe(400);
    expect(gastados()).toBe(3);
  });

  it("buscar otra vez actualiza los reels sin duplicarlos", async () => {
    for (let i = 0; i < 2; i++) {
      const { token_confirmacion } = await (await pedirPrevia()).json();
      await confirmarYEsperar({ confirmar: true, token_confirmacion });
    }
    const l = await (await videos.GET(peticion("GET", `/api/videos-competencia?cuenta=${cuenta}`, { cookie }))).json();
    expect(l.videos).toHaveLength(2);
    expect(gastados()).toBe(5); // 3 + 2: la foto ya pagada no se paga otra vez
  });

  it("GET /api/videos-competencia trae transcripcion, con texto o null (chip «Transcrito» de N4)", async () => {
    const { token_confirmacion } = await (await pedirPrevia()).json();
    await confirmarYEsperar({ confirmar: true, token_confirmacion });
    const id = (db.prepare("SELECT id FROM video_competencia ORDER BY id LIMIT 1").get() as { id: string }).id;
    db.prepare("UPDATE video_competencia SET transcripcion = 'hola mundo' WHERE id = ?").run(id);
    const l = await (await videos.GET(peticion("GET", `/api/videos-competencia?cuenta=${cuenta}`, { cookie }))).json();
    const con = l.videos.find((v: { id: string }) => v.id === id);
    const sin = l.videos.find((v: { id: string }) => v.id !== id);
    expect(con.transcripcion).toBe("hola mundo");
    expect(sin).toHaveProperty("transcripcion", null);
  });

  it("regla 32: la vista previa trae que_pasara_en, en inglés y con la misma cuenta", async () => {
    const v = await (await pedirPrevia()).json();
    expect(typeof v.que_pasara_en).toBe("string");
    expect(v.que_pasara_en).toContain("@rival_uno");
    expect(v.que_pasara_en).toMatch(/pages of videos/i);
    expect(v.que_pasara_en).not.toMatch(/reels de|Se traerán/);
    expect(v.que_pasara_en).not.toBe(v.que_pasara);
  });

  it("un token de otra cuenta no vale", async () => {
    const otra = (await (await competencia.POST(peticion("POST", "/api/competencia", { cookie, cuerpo: { red: "instagram", usuario: "rival_dos" } }))).json()).cuenta.id;
    const { token_confirmacion } = await (await previa.POST(peticion("POST", `/api/competencia/${otra}/buscar/vista-previa`, { cookie }), params({ id: otra }))).json();
    expect((await confirmar({ confirmar: true, token_confirmacion })).status).toBe(400);
    expect(gastados()).toBe(0);
  });

  it("cuenta inexistente: 404", async () => {
    const a = await previa.POST(peticion("POST", "/api/competencia/NO/buscar/vista-previa", { cookie }), params({ id: "NO" }));
    expect(a.status).toBe(404);
    expect((await a.json()).error.codigo).toBe("no_encontrado"); // regla 13 (H13)
    const b = await buscar.POST(peticion("POST", "/api/competencia/NO/buscar", { cookie, cuerpo: { confirmar: true, token_confirmacion: "x" } }), params({ id: "NO" }));
    expect(b.status).toBe(404);
    expect((await b.json()).error.codigo).toBe("no_encontrado");
  });
});

describe("tope mensual de créditos", () => {
  const dar = (n: number) => db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, creado_en, actualizado_en) VALUES (?, ?, ?, 'scrapecreators', ?, ?, 'x', 'x')").run(`G${n}${Math.random()}`, ids.marca_id, ids.persona_id, n, mesLocal(new Date()));

  it("sin tope no avisa; al pasar del 80 % avisa; al alcanzarlo pide una confirmación extra (FR-012), con el máximo de 39", async () => {
    expect((await (await pedirPrevia()).json())).toMatchObject({ avisos: [], quedan: null }); // sin tope no se dice cuántos quedan
    ponerTope(100);
    dar(40);
    expect((await (await pedirPrevia()).json())).toMatchObject({ avisos: [], quedan: 60 }); // 40 + 39 = 79 de 100: aún por debajo del 80 %
    dar(1);
    const aviso = await (await pedirPrevia()).json(); // 41 + 39 = 80 de 100: llega al 80 %
    expect(aviso.avisos.join(" ")).toMatch(/80 %/);
    expect(aviso.requiere_confirmacion_extra).toBe(false);
    dar(19);
    const antes = await (await pedirPrevia()).json(); // 60 + 39 = 99 de 100: aún no lo alcanza
    expect(antes.requiere_confirmacion_extra).toBe(false);
    dar(1);
    const justo = await (await pedirPrevia()).json(); // 61 + 39 = 100 de 100: lo alcanza (FR-012: «al alcanzarlo»)
    expect(justo.requiere_confirmacion_extra).toBe(true);
    dar(50);
    expect((await (await pedirPrevia()).json()).quedan).toBe(0); // pasado el tope, 0 (nunca negativo)
    expect(justo.avisos.join(" ")).toMatch(/alcanzarías o superarías tu tope/);
  });

  it("al superar el tope, sin confirmar_tope no gasta (y el token sigue valiendo); con él, gasta", async () => {
    ponerTope(2);
    dar(2);
    const { token_confirmacion } = await (await pedirPrevia()).json();
    const sin = await confirmar({ confirmar: true, token_confirmacion });
    expect(sin.status).toBe(409);
    const error = (await sin.json()).error;
    expect(error.codigo).toBe("tope_alcanzado");
    expect(error.mensaje).toMatch(/alcanzarías o superarías tu tope/); // N12: salta al alcanzarlo (FR-012)
    expect(gastados()).toBe(2);
    await confirmarYEsperar({ confirmar: true, token_confirmacion, confirmar_tope: true });
    expect(gastados()).toBe(5);
  });

  it("los créditos de otros meses no cuentan", async () => {
    ponerTope(50);
    db.prepare("INSERT INTO credito_gasto (id, marca_id, persona_id, servicio, creditos, mes, creado_en, actualizado_en) VALUES ('G1', ?, ?, 'scrapecreators', 50, '2020-01', 'x', 'x')").run(ids.marca_id, ids.persona_id);
    expect((await (await pedirPrevia()).json()).requiere_confirmacion_extra).toBe(false);
  });
});

describe("ScrapeCreators sin simulación (falso)", () => {
  const CLAVE = "sc_clave_secreta_de_prueba_5678";
  it("sin clave no pide ni apunta nada", async () => {
    const f = fetchFalso(() => ({ _origen: "p", status: 200, cuerpo: {} }));
    const e = await buscarReels(db, ids, leerCompetencia(db, ids.marca_id, cuenta)!, { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBe("sin_clave");
    expect(f.llamadas).toHaveLength(0);
    expect(gastados()).toBe(0);
  });

  it("con clave la manda por cabecera; si el servicio falla el crédito ya quedó anotado y el error en Logs no lleva la clave", async () => {
    guardarClave(db, ids, "scrapecreators", CLAVE);
    const f = fetchFalso(() => ({ _origen: "p", status: 500, cuerpo: { error: `caído ${CLAVE}` } }));
    const e = await buscarReels(db, ids, leerCompetencia(db, ids.marca_id, cuenta)!, { fetch: f.fetch, simular: false }).catch((x) => x);
    expect(e.codigo).toBeTruthy();
    expect(f.llamadas[0].cabeceras["x-api-key"]).toBe(CLAVE);
    expect(f.llamadas[0].url.searchParams.get("handle")).toBe("rival_uno");
    expect(gastados()).toBe(1);
    expect(JSON.stringify(db.prepare("SELECT * FROM error_app").all())).not.toContain(CLAVE);
    expect((db.prepare("SELECT COUNT(*) n FROM video_competencia").get() as { n: number }).n).toBe(0);
  });

  it("el tope se puede cambiar por la API de marca", async () => {
    const r = await marcaRuta.PUT(peticion("PUT", "/api/marca", { cookie, cuerpo: { tope_creditos_mes: 5 } }));
    expect(r.status).toBe(200);
    expect((db.prepare("SELECT tope_creditos_mes t FROM marca").get() as { t: number }).t).toBe(5);
  });
});
